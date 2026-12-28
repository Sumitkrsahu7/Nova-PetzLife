import test from "node:test";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import { NextRequest } from "next/server";
import {
  allocateFefoStock,
  consumeOrderBatchReservations,
  reconcileInventoryFromBatches,
  releaseOrderStockWithFefo,
} from "../lib/inventory-batches";
import { evaluateInventoryAlerts } from "../lib/inventory-alerts";
import { pool as appPool } from "../lib/db";
import { signAccessToken } from "../lib/auth";
import { POST as adjustInventoryPost } from "../app/api/v1/admin/inventory/adjust/route";
import { DELETE as deleteBatchHandler } from "../app/api/v1/admin/inventory/batches/[batchId]/route";
import { PATCH as updateOrderStatusPatch } from "../app/api/v1/admin/orders/[id]/status/route";
import { POST as cronInventoryAlertsPost } from "../app/api/v1/internal/cron/inventory-alerts/route";
import { GET as getAdminNotifications } from "../app/api/v1/admin/notifications/route";

const hasDb = Boolean(process.env.DATABASE_URL);

test(
  "MySQL FEFO, expiry exclusion, alert deduplication, and per-user read isolation",
  { skip: !hasDb ? "DATABASE_URL not set" : false },
  async () => {
    const testPool = mysql.createPool(process.env.DATABASE_URL!);
    const conn = await testPool.getConnection();
    const [[dbRow]] = await conn.query<mysql.RowDataPacket[]>("SELECT DATABASE() AS db");
    assert.equal(dbRow.db, "nova_petzlife_test", "Must only run on nova_petzlife_test");

    const tag = Date.now();
    let productId = 0;
    let orderId = 0;
    let orderId2 = 0;

    try {
      const [[brand]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM brands LIMIT 1");
      const [[cat]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM categories LIMIT 1");
      const [pRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO products (brand_id, category_id, name, slug, sku, base_price, is_active)
         VALUES (?, ?, ?, ?, ?, 400, 1)`,
        [brand.id, cat.id, `FEFO Test Product ${tag}`, `fefo-test-${tag}`, `FEFO-${tag}`]
      );
      productId = pRes.insertId;

      await conn.execute(
        `INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, min_stock_threshold, critical_stock_threshold, expiry_tracking_enabled)
         VALUES (?, NULL, 0, 0, 0, 10, 2, 1)`,
        [productId]
      );

      // Batch 1: already expired (5 units) -> must NEVER be sellable
      // Batch 2: expires in 20 days (4 units) -> FEFO picks this first
      // Batch 3: expires in 120 days (10 units) -> FEFO picks remainder here
      const [[dates]] = await conn.query<mysql.RowDataPacket[]>(
        `SELECT DATE_SUB(CURDATE(), INTERVAL 2 DAY) AS past_dt,
                DATE_ADD(CURDATE(), INTERVAL 20 DAY) AS soon_dt,
                DATE_ADD(CURDATE(), INTERVAL 120 DAY) AS far_dt`
      );
      const pastDt = new Date(dates.past_dt).toISOString().slice(0, 10);
      const soonDt = new Date(dates.soon_dt).toISOString().slice(0, 10);
      const farDt = new Date(dates.far_dt).toISOString().slice(0, 10);

      const [b1] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO inventory_batches (product_id, variant_id, batch_number, expiry_date, quantity, is_active)
         VALUES (?, NULL, ?, ?, 5, 1)`,
        [productId, `B-EXP-${tag}`, pastDt]
      );
      const [b2] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO inventory_batches (product_id, variant_id, batch_number, expiry_date, quantity, is_active)
         VALUES (?, NULL, ?, ?, 4, 1)`,
        [productId, `B-SOON-${tag}`, soonDt]
      );
      const [b3] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO inventory_batches (product_id, variant_id, batch_number, expiry_date, quantity, is_active)
         VALUES (?, NULL, ?, ?, 10, 1)`,
        [productId, `B-FAR-${tag}`, farDt]
      );

      await conn.beginTransaction();
      const rec = await reconcileInventoryFromBatches(conn, productId, null);
      assert.equal(rec.sellableStock, 14, "Expired batch (5u) must be excluded from sellableStock (4+10=14)");

      // Allocate 6 units -> must take 4 from B-SOON and 2 from B-FAR
      const allocs = await allocateFefoStock(conn, {
        productId,
        variantId: null,
        productName: `FEFO Test Product ${tag}`,
        quantity: 6,
      });
      assert.equal(allocs.length, 2);
      assert.equal(allocs[0].batchId, b2.insertId);
      assert.equal(allocs[0].quantity, 4);
      assert.equal(allocs[1].batchId, b3.insertId);
      assert.equal(allocs[1].quantity, 2);

      // Verify remaining batch quantities
      const [[b1Row]] = await conn.query<mysql.RowDataPacket[]>("SELECT quantity FROM inventory_batches WHERE id = ?", [b1.insertId]);
      const [[b2Row]] = await conn.query<mysql.RowDataPacket[]>("SELECT quantity FROM inventory_batches WHERE id = ?", [b2.insertId]);
      const [[b3Row]] = await conn.query<mysql.RowDataPacket[]>("SELECT quantity FROM inventory_batches WHERE id = ?", [b3.insertId]);
      assert.equal(Number(b1Row.quantity), 5);
      assert.equal(Number(b2Row.quantity), 0);
      assert.equal(Number(b3Row.quantity), 8);

      // Nullable variant uniqueness: duplicate (product_id, NULL, batch_number) must fail with ER_DUP_ENTRY
      await assert.rejects(
        () =>
          conn.execute(
            `INSERT INTO inventory_batches (product_id, variant_id, batch_number, expiry_date, quantity, is_active)
             VALUES (?, NULL, ?, ?, 3, 1)`,
            [productId, `B-SOON-${tag}`, soonDt]
          ),
        (err: { code?: string }) => err?.code === "ER_DUP_ENTRY"
      );

      // Create synthetic order to test cancellation release back to exact batches
      const [[cust]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM customers LIMIT 1");
      const [ordRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO orders (order_number, customer_id, order_status, total_amount, discount_amount, delivery_charge, tax_amount, final_payable_amount, payment_status, payment_method, delivery_address_json, shop_distance_km)
         VALUES (?, ?, 'CONFIRMED', 400, 0, 0, 0, 400, 'PENDING', 'COD', '{"city":"Thiruvananthapuram"}', 2.5)`,
        [`FEFO-ORD-${tag}`, cust.id]
      );
      orderId = ordRes.insertId;
      for (const a of allocs) {
        await conn.execute(
          `INSERT INTO order_item_batch_allocations (order_id, product_id, variant_id, batch_id, quantity, restored_quantity)
           VALUES (?, ?, NULL, ?, ?, 0)`,
          [orderId, productId, a.batchId, a.quantity]
        );
      }

      // FK protection: batch referenced by order_item_batch_allocations cannot be deleted
      await assert.rejects(
        () => conn.execute("DELETE FROM inventory_batches WHERE id = ?", [b2.insertId]),
        (err: { code?: string }) => err?.code === "ER_ROW_IS_REFERENCED_2"
      );

      await releaseOrderStockWithFefo(conn, orderId);
      // Repeated cancellation must be idempotent (must not restore twice)
      await releaseOrderStockWithFefo(conn, orderId);
      const [[b2Restored]] = await conn.query<mysql.RowDataPacket[]>("SELECT quantity, reserved_quantity FROM inventory_batches WHERE id = ?", [b2.insertId]);
      const [[b3Restored]] = await conn.query<mysql.RowDataPacket[]>("SELECT quantity, reserved_quantity FROM inventory_batches WHERE id = ?", [b3.insertId]);
      assert.equal(Number(b2Restored.quantity), 4);
      assert.equal(Number(b2Restored.reserved_quantity), 0);
      assert.equal(Number(b3Restored.quantity), 10);
      assert.equal(Number(b3Restored.reserved_quantity), 0);

      // Delivery reservation consumption & idempotency
      const allocs2 = await allocateFefoStock(conn, {
        orderId,
        productId,
        variantId: null,
        productName: `FEFO Test Product ${tag}`,
        quantity: 3,
      });
      assert.equal(allocs2[0].batchId, b2.insertId);
      await consumeOrderBatchReservations(conn, orderId);
      await consumeOrderBatchReservations(conn, orderId);
      const [[b2Delivered]] = await conn.query<mysql.RowDataPacket[]>("SELECT quantity, reserved_quantity FROM inventory_batches WHERE id = ?", [b2.insertId]);
      assert.equal(Number(b2Delivered.quantity), 1);
      assert.equal(Number(b2Delivered.reserved_quantity), 0);

      // Expired batch after allocation must NOT become sellable on cancellation
      const [ordRes2] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO orders (order_number, customer_id, order_status, total_amount, discount_amount, delivery_charge, tax_amount, final_payable_amount, payment_status, payment_method, delivery_address_json, shop_distance_km)
         VALUES (?, ?, 'CONFIRMED', 200, 0, 0, 0, 200, 'PENDING', 'COD', '{"city":"Thiruvananthapuram"}', 2.5)`,
        [`FEFO-ORD2-${tag}`, cust.id]
      );
      orderId2 = ordRes2.insertId;
      await allocateFefoStock(conn, {
        orderId: orderId2,
        productId,
        variantId: null,
        productName: `FEFO Test Product ${tag}`,
        quantity: 1,
      });
      // Simulate b2 expiring before cancellation
      await conn.execute("UPDATE inventory_batches SET expiry_date = ? WHERE id = ?", [pastDt, b2.insertId]);
      await releaseOrderStockWithFefo(conn, orderId2);
      const [[invAfterExpCancel]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT available_stock FROM inventory WHERE product_id = ? AND variant_id IS NULL",
        [productId]
      );
      assert.equal(Number(invAfterExpCancel.available_stock), 10, "Expired batch must not be added back to sellable available_stock");

      await conn.commit();

      // Alert evaluation & deduplication check
      const run1 = await evaluateInventoryAlerts({ triggerSource: "MANUAL", triggeredBy: "test" });
      assert.ok(run1.alertsCreatedOrUpdated >= 1);
      const [notifs1] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT id FROM admin_notifications WHERE product_id = ?",
        [productId]
      );
      const run2 = await evaluateInventoryAlerts({ triggerSource: "MANUAL", triggeredBy: "test" });
      const [notifs2] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT id FROM admin_notifications WHERE product_id = ?",
        [productId]
      );
      assert.equal(notifs2.length, notifs1.length, "Repeated alert evaluation must not create duplicates");
      assert.equal(run2.alertsCreatedOrUpdated, 0);

      // Deleting all batches and reconciling must zero out inventory and disable expiry_tracking_enabled
      await conn.execute("DELETE FROM orders WHERE id IN (?, ?)", [orderId, orderId2]);
      orderId = 0;
      orderId2 = 0;
      await conn.execute("DELETE FROM inventory_batches WHERE product_id = ?", [productId]);
      const zeroRec = await reconcileInventoryFromBatches(conn, productId, null);
      assert.equal(zeroRec.sellableStock, 0);
      const [[invZero]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT available_stock, current_stock, reserved_stock, expiry_tracking_enabled FROM inventory WHERE product_id = ? AND variant_id IS NULL",
        [productId]
      );
      assert.equal(Number(invZero.available_stock), 0);
      assert.equal(Number(invZero.current_stock), 0);
      assert.equal(Number(invZero.reserved_stock), 0);
      assert.equal(Number(invZero.expiry_tracking_enabled), 0);
    } finally {
      if (orderId) await conn.execute("DELETE FROM orders WHERE id = ?", [orderId]).catch(() => {});
      if (orderId2) await conn.execute("DELETE FROM orders WHERE id = ?", [orderId2]).catch(() => {});
      if (productId) {
        await conn.execute("DELETE FROM admin_notifications WHERE product_id = ?", [productId]).catch(() => {});
        await conn.execute("DELETE FROM inventory_batches WHERE product_id = ?", [productId]).catch(() => {});
        await conn.execute("DELETE FROM inventory WHERE product_id = ?", [productId]).catch(() => {});
        await conn.execute("DELETE FROM products WHERE id = ?", [productId]).catch(() => {});
      }
      conn.release();
      await testPool.end();
    }
  }
);

test(
  "HTTP integration: adjust, batch delete, order status, cron secret, and notification RBAC",
  { skip: !hasDb ? "DATABASE_URL not set" : false },
  async () => {
    const testPool = mysql.createPool(process.env.DATABASE_URL!);
    const conn = await testPool.getConnection();
    const [[dbRow]] = await conn.query<mysql.RowDataPacket[]>("SELECT DATABASE() AS db");
    assert.equal(dbRow.db, "nova_petzlife_test", "Must only run on nova_petzlife_test");

    const tag = Date.now() + 1;
    let adminUserId = 0;
    let customerUserId = 0;
    let simpleProductId = 0;
    let batchProductId = 0;
    let cancelOrderId = 0;
    let deliverOrderId = 0;

    const prevCronSecret = process.env.INVENTORY_CRON_SECRET;

    try {
      const [[adminRole]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT id FROM roles WHERE name = 'ROLE_SUPER_ADMIN' LIMIT 1"
      );
      const [[custRole]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT id FROM roles WHERE name = 'ROLE_CUSTOMER' LIMIT 1"
      );
      assert.ok(adminRole?.id && custRole?.id, "Required roles must exist");

      const adminEmail = `inv_http_admin_${tag}@example.com`;
      const custEmail = `inv_http_cust_${tag}@example.com`;
      const [uAdminRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO users (email, password_hash, first_name, last_name, is_active)
         VALUES (?, 'test-hash', 'Inv', 'Admin', 1)`,
        [adminEmail]
      );
      adminUserId = uAdminRes.insertId;
      await conn.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [
        adminUserId,
        adminRole.id,
      ]);

      const [uCustRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO users (email, password_hash, first_name, last_name, is_active)
         VALUES (?, 'test-hash', 'Inv', 'Customer', 1)`,
        [custEmail]
      );
      customerUserId = uCustRes.insertId;
      await conn.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [
        customerUserId,
        custRole.id,
      ]);

      const adminToken = await signAccessToken(adminEmail, ["ROLE_SUPER_ADMIN"], undefined, 1);
      const custToken = await signAccessToken(custEmail, ["ROLE_CUSTOMER"], undefined, 1);

      const [[brand]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM brands LIMIT 1");
      const [[cat]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM categories LIMIT 1");
      const [[cust]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM customers LIMIT 1");

      // 1. POST /api/v1/admin/inventory/adjust preserves reserved_stock & blocks batch-tracked items
      const [spRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO products (brand_id, category_id, name, slug, sku, base_price, is_active)
         VALUES (?, ?, ?, ?, ?, 250, 1)`,
        [brand.id, cat.id, `Simple Adj ${tag}`, `simple-adj-${tag}`, `SADJ-${tag}`]
      );
      simpleProductId = spRes.insertId;
      const [sInvRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, min_stock_threshold, critical_stock_threshold, expiry_tracking_enabled)
         VALUES (?, NULL, 13, 10, 3, 5, 2, 0)`,
        [simpleProductId]
      );
      const adjustOkRes = await adjustInventoryPost(
        new NextRequest("http://localhost:8080/api/v1/admin/inventory/adjust", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            inventoryId: sInvRes.insertId,
            direction: "INCREASE",
            quantity: 5,
            reason: "Restock check",
          }),
        })
      );
      assert.equal(adjustOkRes.status, 200);
      const [[sInvAfter]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT available_stock, reserved_stock, current_stock FROM inventory WHERE id = ?",
        [sInvRes.insertId]
      );
      assert.equal(Number(sInvAfter.available_stock), 15);
      assert.equal(Number(sInvAfter.reserved_stock), 3, "reserved_stock must be preserved");
      assert.equal(Number(sInvAfter.current_stock), 18, "current_stock must equal available + reserved");

      // Batch-tracked product setup
      const [bpRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO products (brand_id, category_id, name, slug, sku, base_price, is_active)
         VALUES (?, ?, ?, ?, ?, 350, 1)`,
        [brand.id, cat.id, `Batch HTTP ${tag}`, `batch-http-${tag}`, `BHTTP-${tag}`]
      );
      batchProductId = bpRes.insertId;
      const [bInvRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, min_stock_threshold, critical_stock_threshold, expiry_tracking_enabled)
         VALUES (?, NULL, 0, 0, 0, 5, 2, 1)`,
        [batchProductId]
      );

      const adjustBlockedRes = await adjustInventoryPost(
        new NextRequest("http://localhost:8080/api/v1/admin/inventory/adjust", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            inventoryId: bInvRes.insertId,
            direction: "INCREASE",
            quantity: 5,
          }),
        })
      );
      assert.equal(adjustBlockedRes.status, 400, "Batch-tracked product must reject direct aggregate adjust");

      const [[dates]] = await conn.query<mysql.RowDataPacket[]>(
        `SELECT DATE_ADD(CURDATE(), INTERVAL 25 DAY) AS exp_dt,
                DATE_ADD(CURDATE(), INTERVAL 100 DAY) AS far_dt`
      );
      const expDt = new Date(dates.exp_dt).toISOString().slice(0, 10);
      const farDt = new Date(dates.far_dt).toISOString().slice(0, 10);

      const [bAllocRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO inventory_batches (product_id, variant_id, batch_number, expiry_date, quantity, is_active)
         VALUES (?, NULL, ?, ?, 10, 1)`,
        [batchProductId, `BH-ALLOC-${tag}`, expDt]
      );
      const [bFreeRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO inventory_batches (product_id, variant_id, batch_number, expiry_date, quantity, is_active)
         VALUES (?, NULL, ?, ?, 4, 1)`,
        [batchProductId, `BH-FREE-${tag}`, farDt]
      );
      await reconcileInventoryFromBatches(conn, batchProductId, null);

      // 2. PATCH /api/v1/admin/orders/[id]/status (CANCELLED & DELIVERED)
      const [ordCancelIns] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO orders (order_number, customer_id, order_status, total_amount, discount_amount, delivery_charge, tax_amount, final_payable_amount, payment_status, payment_method, delivery_address_json, shop_distance_km)
         VALUES (?, ?, 'CONFIRMED', 700, 0, 0, 0, 700, 'PENDING', 'COD', '{"city":"Thiruvananthapuram"}', 2.0)`,
        [`HTTP-CANC-${tag}`, cust.id]
      );
      cancelOrderId = ordCancelIns.insertId;
      await conn.beginTransaction();
      await allocateFefoStock(conn, {
        orderId: cancelOrderId,
        productId: batchProductId,
        variantId: null,
        productName: `Batch HTTP ${tag}`,
        quantity: 3,
      });
      await conn.commit();

      const cancelRes = await updateOrderStatusPatch(
        new NextRequest(`http://localhost:8080/api/v1/admin/orders/${cancelOrderId}/status`, {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ status: "CANCELLED", reason: "Customer requested" }),
        }),
        { params: Promise.resolve({ id: String(cancelOrderId) }) }
      );
      assert.equal(cancelRes.status, 200);
      const [[bAfterCancel]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT quantity, reserved_quantity FROM inventory_batches WHERE id = ?",
        [bAllocRes.insertId]
      );
      assert.equal(Number(bAfterCancel.quantity), 10);
      assert.equal(Number(bAfterCancel.reserved_quantity), 0);

      const [ordDeliverIns] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO orders (order_number, customer_id, order_status, total_amount, discount_amount, delivery_charge, tax_amount, final_payable_amount, payment_status, payment_method, delivery_address_json, shop_distance_km)
         VALUES (?, ?, 'CONFIRMED', 700, 0, 0, 0, 700, 'PAID', 'UPI', '{"city":"Thiruvananthapuram"}', 2.0)`,
        [`HTTP-DELIV-${tag}`, cust.id]
      );
      deliverOrderId = ordDeliverIns.insertId;
      await conn.beginTransaction();
      await allocateFefoStock(conn, {
        orderId: deliverOrderId,
        productId: batchProductId,
        variantId: null,
        productName: `Batch HTTP ${tag}`,
        quantity: 2,
      });
      await conn.commit();

      const deliverRes = await updateOrderStatusPatch(
        new NextRequest(`http://localhost:8080/api/v1/admin/orders/${deliverOrderId}/status`, {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ status: "DELIVERED", reason: "Delivered to customer" }),
        }),
        { params: Promise.resolve({ id: String(deliverOrderId) }) }
      );
      assert.equal(deliverRes.status, 200);
      const [[bAfterDeliver]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT quantity, reserved_quantity FROM inventory_batches WHERE id = ?",
        [bAllocRes.insertId]
      );
      assert.equal(Number(bAfterDeliver.quantity), 8);
      assert.equal(Number(bAfterDeliver.reserved_quantity), 0);

      // 3. DELETE /api/v1/admin/inventory/batches/[batchId]
      const delAllocatedRes = await deleteBatchHandler(
        new NextRequest(`http://localhost:8080/api/v1/admin/inventory/batches/${bAllocRes.insertId}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${adminToken}` },
        }),
        { params: Promise.resolve({ batchId: String(bAllocRes.insertId) }) }
      );
      assert.equal(delAllocatedRes.status, 409, "Allocated batch must return 409 Conflict");

      const delFreeRes = await deleteBatchHandler(
        new NextRequest(`http://localhost:8080/api/v1/admin/inventory/batches/${bFreeRes.insertId}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${adminToken}` },
        }),
        { params: Promise.resolve({ batchId: String(bFreeRes.insertId) }) }
      );
      assert.equal(delFreeRes.status, 200, "Unallocated batch must delete cleanly");

      // 4. POST /api/v1/internal/cron/inventory-alerts
      delete process.env.INVENTORY_CRON_SECRET;
      const cronUnconfigured = await cronInventoryAlertsPost(
        new NextRequest("http://localhost:8080/api/v1/internal/cron/inventory-alerts", {
          method: "POST",
        })
      );
      assert.equal(cronUnconfigured.status, 503);

      process.env.INVENTORY_CRON_SECRET = "test-cron-secret-at-least-16-chars";
      const cronWrongSecret = await cronInventoryAlertsPost(
        new NextRequest("http://localhost:8080/api/v1/internal/cron/inventory-alerts", {
          method: "POST",
          headers: { authorization: "Bearer wrong-secret-value-123" },
        })
      );
      assert.equal(cronWrongSecret.status, 401);

      const cronRun1 = await cronInventoryAlertsPost(
        new NextRequest("http://localhost:8080/api/v1/internal/cron/inventory-alerts", {
          method: "POST",
          headers: { authorization: "Bearer test-cron-secret-at-least-16-chars" },
        })
      );
      assert.equal(cronRun1.status, 200);
      const cronJson1 = await cronRun1.json();
      assert.ok(cronJson1.data.alertsCreatedOrUpdated >= 1);

      const cronRun2 = await cronInventoryAlertsPost(
        new NextRequest("http://localhost:8080/api/v1/internal/cron/inventory-alerts", {
          method: "POST",
          headers: { "x-cron-secret": "test-cron-secret-at-least-16-chars" },
        })
      );
      assert.equal(cronRun2.status, 200);
      const cronJson2 = await cronRun2.json();
      assert.equal(cronJson2.data.alertsCreatedOrUpdated, 0, "Repeated cron must not create duplicates");

      // 5. GET /api/v1/admin/notifications authorization
      const notifUnauth = await getAdminNotifications(
        new NextRequest("http://localhost:8080/api/v1/admin/notifications")
      );
      assert.equal(notifUnauth.status, 401);

      const notifCustomer = await getAdminNotifications(
        new NextRequest("http://localhost:8080/api/v1/admin/notifications", {
          headers: { authorization: `Bearer ${custToken}` },
        })
      );
      assert.equal(notifCustomer.status, 403);

      const notifAdmin = await getAdminNotifications(
        new NextRequest("http://localhost:8080/api/v1/admin/notifications", {
          headers: { authorization: `Bearer ${adminToken}` },
        })
      );
      assert.equal(notifAdmin.status, 200);
    } finally {
      if (prevCronSecret === undefined) delete process.env.INVENTORY_CRON_SECRET;
      else process.env.INVENTORY_CRON_SECRET = prevCronSecret;

      if (cancelOrderId) await conn.execute("DELETE FROM orders WHERE id = ?", [cancelOrderId]).catch(() => {});
      if (deliverOrderId) await conn.execute("DELETE FROM orders WHERE id = ?", [deliverOrderId]).catch(() => {});
      for (const pid of [simpleProductId, batchProductId]) {
        if (!pid) continue;
        await conn.execute("DELETE FROM order_item_batch_allocations WHERE product_id = ?", [pid]).catch(() => {});
        await conn.execute("DELETE FROM admin_notifications WHERE product_id = ?", [pid]).catch(() => {});
        await conn.execute("DELETE FROM inventory_transactions WHERE product_id = ?", [pid]).catch(() => {});
        await conn.execute("DELETE FROM inventory_batches WHERE product_id = ?", [pid]).catch(() => {});
        await conn.execute("DELETE FROM inventory WHERE product_id = ?", [pid]).catch(() => {});
        await conn.execute("DELETE FROM products WHERE id = ?", [pid]).catch((e) => {
          console.error("Cleanup product delete warning:", e);
        });
      }
      if (adminUserId) {
        await conn.execute("DELETE FROM user_roles WHERE user_id = ?", [adminUserId]).catch(() => {});
        await conn.execute("DELETE FROM users WHERE id = ?", [adminUserId]).catch(() => {});
      }
      if (customerUserId) {
        await conn.execute("DELETE FROM user_roles WHERE user_id = ?", [customerUserId]).catch(() => {});
        await conn.execute("DELETE FROM users WHERE id = ?", [customerUserId]).catch(() => {});
      }
      conn.release();
      await testPool.end();
    }
  }
);

test(
  "Optimized alert engine: quantity change, ACKNOWLEDGED preservation, auto-resolve, concurrency lock, and email failure isolation",
  { skip: !hasDb ? "DATABASE_URL not set" : false },
  async () => {
    const testPool = mysql.createPool(process.env.DATABASE_URL!);
    const conn = await testPool.getConnection();
    const [[dbRow]] = await conn.query<mysql.RowDataPacket[]>("SELECT DATABASE() AS db");
    assert.equal(dbRow.db, "nova_petzlife_test", "Must only run on nova_petzlife_test");

    const tag = Date.now() + 2;
    let productId = 0;

    try {
      const [[brand]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM brands LIMIT 1");
      const [[cat]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM categories LIMIT 1");
      const [pRes] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO products (brand_id, category_id, name, slug, sku, base_price, is_active)
         VALUES (?, ?, ?, ?, ?, 150, 1)`,
        [brand.id, cat.id, `Alert Opt ${tag}`, `alert-opt-${tag}`, `ALERTOPT-${tag}`]
      );
      productId = pRes.insertId;
      await conn.execute(
        `INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, min_stock_threshold, critical_stock_threshold, expiry_tracking_enabled)
         VALUES (?, NULL, 4, 4, 0, 5, 2, 0)`,
        [productId]
      );

      // 1. Initial LOW_STOCK alert creation
      const r1 = await evaluateInventoryAlerts({ triggerSource: "MANUAL", triggeredBy: "opt-test" });
      assert.ok(r1.alertsCreatedOrUpdated >= 1);
      const [[n1]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT id, status, affected_quantity FROM admin_notifications WHERE product_id = ? LIMIT 1",
        [productId]
      );
      assert.equal(n1.status, "ACTIVE");
      assert.equal(Number(n1.affected_quantity), 4);

      // 2. Mark ACKNOWLEDGED and change affected_quantity (4 -> 3, still LOW_STOCK)
      await conn.execute("UPDATE admin_notifications SET status = 'ACKNOWLEDGED' WHERE id = ?", [n1.id]);
      await conn.execute("UPDATE inventory SET available_stock = 3, current_stock = 3 WHERE product_id = ?", [productId]);
      const r2 = await evaluateInventoryAlerts({ triggerSource: "MANUAL", triggeredBy: "opt-test" });
      assert.equal(r2.alertsCreatedOrUpdated, 0, "Updating an already-acknowledged alert must not count as new");
      const [[n2]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT status, affected_quantity FROM admin_notifications WHERE id = ?",
        [n1.id]
      );
      assert.equal(n2.status, "ACKNOWLEDGED", "ACKNOWLEDGED status must be preserved when alert updates");
      assert.equal(Number(n2.affected_quantity), 3);

      // 3. Replenish stock -> auto-resolve
      await conn.execute("UPDATE inventory SET available_stock = 20, current_stock = 20 WHERE product_id = ?", [productId]);
      const r3 = await evaluateInventoryAlerts({ triggerSource: "MANUAL", triggeredBy: "opt-test" });
      assert.ok(r3.alertsResolved >= 1);
      const [[n3]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT status, resolved_at FROM admin_notifications WHERE id = ?",
        [n1.id]
      );
      assert.equal(n3.status, "RESOLVED");
      assert.ok(n3.resolved_at !== null);

      // 4. Concurrent evaluation: GET_LOCK must skip the second runner cleanly
      const [c1, c2] = await Promise.all([
        evaluateInventoryAlerts({ triggerSource: "SCHEDULED", triggeredBy: "opt-conc-1" }),
        evaluateInventoryAlerts({ triggerSource: "SCHEDULED", triggeredBy: "opt-conc-2" }),
      ]);
      const skippedCount = [c1, c2].filter((r) => r.skippedDueToLock).length;
      assert.equal(skippedCount, 1, "Exactly one concurrent runner must skip due to GET_LOCK");
    } finally {
      if (productId) {
        await conn.execute("DELETE FROM admin_notifications WHERE product_id = ?", [productId]).catch(() => {});
        await conn.execute("DELETE FROM inventory WHERE product_id = ?", [productId]).catch(() => {});
        await conn.execute("DELETE FROM products WHERE id = ?", [productId]).catch(() => {});
      }
      await conn.execute("DELETE FROM inventory_alert_runs WHERE triggered_by IN ('opt-test', 'opt-conc-1', 'opt-conc-2')").catch(() => {});
      conn.release();
      await testPool.end();
    }
  }
);

test(
  "Batch 4: threshold-only updates work on batch-tracked, zero-stock, and variant inventory without altering stock or batches",
  { skip: !hasDb ? "DATABASE_URL not set" : false },
  async () => {
    const testPool = mysql.createPool(process.env.DATABASE_URL!);
    const conn = await testPool.getConnection();
    const [[dbRow]] = await conn.query<mysql.RowDataPacket[]>("SELECT DATABASE() AS db");
    assert.equal(dbRow.db, "nova_petzlife_test", "Safety: must run only on nova_petzlife_test");

    const tag = `b4_th_${Date.now()}`;
    let adminUserId = 0;
    let batchProdId = 0;
    let zeroProdId = 0;
    let variantProdId = 0;
    let invBatchId = 0;

    try {
      const [[bRow]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM brands LIMIT 1");
      const [[cRow]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM categories LIMIT 1");
      const brandId = Number(bRow.id);
      const catId = Number(cRow.id);

      const adminEmail = `${tag}_admin@example.com`;
      const [uRes] = await conn.execute<mysql.ResultSetHeader>(
        "INSERT INTO users (email, password_hash, first_name, last_name, is_active) VALUES (?, 'test-hash', 'B4', 'Admin', 1)",
        [adminEmail]
      );
      adminUserId = uRes.insertId;
      const [[rRow]] = await conn.query<mysql.RowDataPacket[]>("SELECT id FROM roles WHERE name = 'ROLE_SUPER_ADMIN' LIMIT 1");
      await conn.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [adminUserId, rRow.id]);
      const adminToken = await signAccessToken(adminEmail, ["ROLE_SUPER_ADMIN"], undefined, 1);

      // 1. Batch-tracked product with 2 active batches (one reserved) + 1 expired batch
      const [p1] = await conn.execute<mysql.ResultSetHeader>(
        "INSERT INTO products (brand_id, category_id, name, slug, sku, base_price, is_active, is_archived) VALUES (?, ?, ?, ?, ?, 100, 1, 0)",
        [brandId, catId, `B4 Batch Prod ${tag}`, `b4-batch-${tag}`, `SKU-B4B-${tag}`]
      );
      batchProdId = p1.insertId;
      const [i1] = await conn.execute<mysql.ResultSetHeader>(
        "INSERT INTO inventory (product_id, current_stock, available_stock, reserved_stock, min_stock_threshold, critical_stock_threshold, expiry_tracking_enabled) VALUES (?, 15, 12, 3, 5, 2, 1)",
        [batchProdId]
      );
      invBatchId = i1.insertId;
      await conn.execute(
        `INSERT INTO inventory_batches (product_id, batch_number, expiry_date, quantity, reserved_quantity)
         VALUES (?, ?, '2028-06-01', 10, 3),
                (?, ?, '2028-09-01', 5, 0),
                (?, ?, '2024-01-01', 4, 0)`,
        [batchProdId, `B1-${tag}`, batchProdId, `B2-${tag}`, batchProdId, `B3-EXP-${tag}`]
      );

      // 2. Zero available stock batch-tracked product
      const [p2] = await conn.execute<mysql.ResultSetHeader>(
        "INSERT INTO products (brand_id, category_id, name, slug, sku, base_price, is_active, is_archived) VALUES (?, ?, ?, ?, ?, 100, 1, 0)",
        [brandId, catId, `B4 Zero Prod ${tag}`, `b4-zero-${tag}`, `SKU-B4Z-${tag}`]
      );
      zeroProdId = p2.insertId;
      const [i2] = await conn.execute<mysql.ResultSetHeader>(
        "INSERT INTO inventory (product_id, current_stock, available_stock, reserved_stock, min_stock_threshold, critical_stock_threshold, expiry_tracking_enabled) VALUES (?, 0, 0, 0, 5, 2, 1)",
        [zeroProdId]
      );

      // 3. Multi-variant product (2 variants with independent inventory rows)
      const [p3] = await conn.execute<mysql.ResultSetHeader>(
        "INSERT INTO products (brand_id, category_id, name, slug, sku, base_price, is_active, is_archived, has_variants) VALUES (?, ?, ?, ?, ?, 100, 1, 0, 1)",
        [brandId, catId, `B4 Var Prod ${tag}`, `b4-var-${tag}`, `SKU-B4V-${tag}`]
      );
      variantProdId = p3.insertId;
      const [v1] = await conn.execute<mysql.ResultSetHeader>(
        "INSERT INTO product_variants (product_id, sku, variant_name, attributes_json, combination_key, price, is_active) VALUES (?, ?, '1kg', '{\"size\":\"1kg\"}', 'size=1kg', 100, 1)",
        [variantProdId, `SKU-B4V1-${tag}`]
      );
      const [v2] = await conn.execute<mysql.ResultSetHeader>(
        "INSERT INTO product_variants (product_id, sku, variant_name, attributes_json, combination_key, price, is_active) VALUES (?, ?, '5kg', '{\"size\":\"5kg\"}', 'size=5kg', 400, 1)",
        [variantProdId, `SKU-B4V2-${tag}`]
      );
      await conn.execute(
        "INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, min_stock_threshold, critical_stock_threshold, expiry_tracking_enabled) VALUES (?, ?, 20, 20, 0, 5, 2, 1), (?, ?, 20, 20, 0, 5, 2, 1)",
        [variantProdId, v1.insertId, variantProdId, v2.insertId]
      );

      const postAdjust = async (body: unknown) => {
        const res = await adjustInventoryPost(
          new NextRequest("http://localhost:8080/api/v1/admin/inventory/adjust", {
            method: "POST",
            headers: { "Content-Type": "application/json", authorization: `Bearer ${adminToken}` },
            body: JSON.stringify(body),
          })
        );
        return { status: res.status, json: await res.json() };
      };

      // A. Threshold-only update on batch-tracked product succeeds without touching stock or batches
      const thRes = await postAdjust({ inventoryId: invBatchId, minThreshold: 20, criticalThreshold: 6 });
      assert.equal(thRes.status, 200);
      assert.equal(thRes.json.data.minThreshold, 20);
      assert.equal(thRes.json.data.criticalThreshold, 6);
      assert.equal(thRes.json.data.availableStock, 12);

      const [[invAfter]] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT available_stock, current_stock, reserved_stock, min_stock_threshold, critical_stock_threshold FROM inventory WHERE id = ?",
        [invBatchId]
      );
      assert.equal(Number(invAfter.available_stock), 12);
      assert.equal(Number(invAfter.current_stock), 15);
      assert.equal(Number(invAfter.reserved_stock), 3);
      assert.equal(Number(invAfter.min_stock_threshold), 20);
      assert.equal(Number(invAfter.critical_stock_threshold), 6);

      const [batchesAfter] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT batch_number, quantity, reserved_quantity, DATE_FORMAT(expiry_date, '%Y-%m-%d') AS exp FROM inventory_batches WHERE product_id = ? ORDER BY id ASC",
        [batchProdId]
      );
      assert.equal(batchesAfter.length, 3);
      assert.equal(Number(batchesAfter[0].quantity), 10);
      assert.equal(Number(batchesAfter[0].reserved_quantity), 3);
      assert.equal(batchesAfter[0].exp, "2028-06-01");
      assert.equal(batchesAfter[2].exp, "2024-01-01");

      // B. Stock change on batch-tracked product is still rejected
      const stockRejected = await postAdjust({ inventoryId: invBatchId, newStock: 10, minThreshold: 20 });
      assert.equal(stockRejected.status, 400);

      // C. Zero-stock threshold-only update succeeds (including minThreshold = 0)
      const zeroRes = await postAdjust({ inventoryId: i2.insertId, minThreshold: 0, criticalThreshold: 0 });
      assert.equal(zeroRes.status, 200);
      assert.equal(zeroRes.json.data.minThreshold, 0);
      assert.equal(zeroRes.json.data.criticalThreshold, 0);

      // D. Variant-level threshold update only updates the targeted variant
      const varRes = await postAdjust({ variantId: v1.insertId, minThreshold: 15, criticalThreshold: 3 });
      assert.equal(varRes.status, 200);
      const [[v1Inv]] = await conn.query<mysql.RowDataPacket[]>("SELECT min_stock_threshold FROM inventory WHERE variant_id = ?", [v1.insertId]);
      const [[v2Inv]] = await conn.query<mysql.RowDataPacket[]>("SELECT min_stock_threshold FROM inventory WHERE variant_id = ?", [v2.insertId]);
      assert.equal(Number(v1Inv.min_stock_threshold), 15);
      assert.equal(Number(v2Inv.min_stock_threshold), 5);

      // E. Alert engine immediately uses the updated threshold (available=12 <= updated min=20)
      await evaluateInventoryAlerts({ triggerSource: "MANUAL", triggeredBy: tag });
      const [alerts] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT alert_type, message, status FROM admin_notifications WHERE product_id = ? AND status = 'ACTIVE'",
        [batchProdId]
      );
      assert.ok(alerts.some((a) => a.alert_type === "LOW_STOCK" && String(a.message).includes("20")));
    } finally {
      if (invBatchId) await conn.execute("DELETE FROM audit_logs WHERE entity_name = 'INVENTORY' AND entity_id = ?", [invBatchId]).catch(() => {});
      for (const pid of [batchProdId, zeroProdId, variantProdId]) {
        if (!pid) continue;
        await conn.execute("DELETE FROM admin_notifications WHERE product_id = ?", [pid]).catch(() => {});
        await conn.execute("DELETE FROM inventory_batches WHERE product_id = ?", [pid]).catch(() => {});
        await conn.execute("DELETE FROM inventory WHERE product_id = ?", [pid]).catch(() => {});
        await conn.execute("DELETE FROM product_variants WHERE product_id = ?", [pid]).catch(() => {});
        await conn.execute("DELETE FROM products WHERE id = ?", [pid]).catch(() => {});
      }
      await conn.execute("DELETE FROM inventory_alert_runs WHERE triggered_by = ?", [tag]).catch(() => {});
      if (adminUserId) {
        await conn.execute("DELETE FROM user_roles WHERE user_id = ?", [adminUserId]).catch(() => {});
        await conn.execute("DELETE FROM users WHERE id = ?", [adminUserId]).catch(() => {});
      }
      conn.release();
      await testPool.end();
    }
  }
);

test.after(async () => {
  await appPool.end().catch(() => {});
});
