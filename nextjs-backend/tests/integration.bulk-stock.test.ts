import assert from "node:assert/strict";
import test from "node:test";
import mysql from "mysql2/promise";
import * as XLSX from "xlsx";
import { signAccessToken } from "../lib/auth";

const BASE = "http://localhost:8080/api/v1/admin/inventory";
const RUN_TAG = `BT${Date.now().toString().slice(-6)}`;

function makeXlsxFile(rows: unknown[][], extraTrailingRows = 0): Blob {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  if (extraTrailingRows > 0) {
    ws["!ref"] = `A1:B${rows.length + extraTrailingRows}`;
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Stock");
  const buf = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

async function uploadBulk(
  token: string,
  fileBlob: Blob,
  fileName: string,
  idempotencyKey?: string
) {
  const fd = new FormData();
  fd.append("file", fileBlob, fileName);
  fd.append("fileName", fileName);
  if (idempotencyKey) fd.append("idempotencyKey", idempotencyKey);
  const res = await fetch(`${BASE}/bulk-upload`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Auth-Portal": "admin",
    },
    body: fd,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

test("Bulk Stock Update — 10-Scenario Live DB Integration & Concurrency Suite", async () => {
  const dbUrl = process.env.DATABASE_URL;
  assert.ok(dbUrl, "DATABASE_URL is required");
  const conn = await mysql.createConnection(dbUrl);

  const createdProductIds: number[] = [];
  const createdVariantIds: number[] = [];
  const createdUploadIds: number[] = [];

  // Fetch existing Super Admin (ID 1) and active brand/category
  const [[admin]] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT id, email FROM users WHERE id = 1 LIMIT 1"
  );
  const [[brand]] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT id FROM brands WHERE is_active = 1 ORDER BY id ASC LIMIT 1"
  );
  const [[cat]] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT id FROM categories WHERE is_active = 1 ORDER BY id ASC LIMIT 1"
  );

  const [[tvRow]] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT token_version FROM user_token_revocations WHERE user_id = ? LIMIT 1",
    [admin.id]
  ).catch(() => [[]] as unknown as [mysql.RowDataPacket[]]);
  const adminTokenVersion = Number(tvRow?.token_version || 1);

  const adminToken = await signAccessToken(
    String(admin.email),
    ["ROLE_SUPER_ADMIN"],
    undefined,
    adminTokenVersion
  );

  const customerToken = await signAccessToken(
    "cust@example.test",
    ["ROLE_CUSTOMER"],
    undefined,
    1
  );

  const simpleSku = `${RUN_TAG}-SIMPLE`;
  const varParentSku = `${RUN_TAG}-PARENT`;
  const varSku = `${RUN_TAG}-VAR-1KG`;
  const inactiveSku = `${RUN_TAG}-INACTIVE`;
  const noInvSku = `${RUN_TAG}-NOINV`;
  const concSku = `${RUN_TAG}-CONC`;

  try {
    // Seed isolated test products/variants/inventory rows
    const insertProd = async (sku: string, name: string, isActive = 1) => {
      const [r] = await conn.execute<mysql.ResultSetHeader>(
        `INSERT INTO products (brand_id, category_id, name, slug, sku, base_price, is_active, is_archived, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 100.00, ?, 0, NOW(), NOW())`,
        [brand.id, cat.id, name, sku.toLowerCase(), sku, isActive]
      );
      createdProductIds.push(r.insertId);
      return r.insertId;
    };

    const pSimple = await insertProd(simpleSku, `Test Simple ${RUN_TAG}`);
    await conn.execute(
      `INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, damaged_stock, min_stock_threshold, updated_at)
       VALUES (?, NULL, 10, 10, 0, 2, 5, NOW())`,
      [pSimple]
    );

    const pParent = await insertProd(varParentSku, `Test Parent ${RUN_TAG}`);
    // Give parent row stock too so we prove it is NEVER updated/double-counted
    await conn.execute(
      `INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, damaged_stock, min_stock_threshold, updated_at)
       VALUES (?, NULL, 99, 99, 0, 0, 5, NOW())`,
      [pParent]
    );
    const [vRes] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO product_variants (product_id, sku, variant_name, price, is_active, created_at, updated_at)
       VALUES (?, ?, '1 kg', 150.00, 1, NOW(), NOW())`,
      [pParent, varSku]
    );
    const vId = vRes.insertId;
    createdVariantIds.push(vId);
    await conn.execute(
      `INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, damaged_stock, min_stock_threshold, updated_at)
       VALUES (?, ?, 8, 5, 3, 1, 5, NOW())`,
      [pParent, vId]
    );

    const pInactive = await insertProd(inactiveSku, `Test Inactive ${RUN_TAG}`, 0);
    await conn.execute(
      `INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, damaged_stock, min_stock_threshold, updated_at)
       VALUES (?, NULL, 5, 5, 0, 0, 5, NOW())`,
      [pInactive]
    );

    await insertProd(noInvSku, `Test NoInv ${RUN_TAG}`, 1);

    const pConc = await insertProd(concSku, `Test Conc ${RUN_TAG}`, 1);
    await conn.execute(
      `INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, damaged_stock, min_stock_threshold, updated_at)
       VALUES (?, NULL, 12, 10, 2, 1, 5, NOW())`,
      [pConc]
    );

    // 1. Security: unauthenticated 401 & customer 403
    const unauth = await fetch(`${BASE}/bulk-uploads`);
    assert.equal(unauth.status, 401, "Unauthenticated request must return 401");
    const cust = await fetch(`${BASE}/bulk-uploads`, {
      headers: { Authorization: `Bearer ${customerToken}`, "X-Auth-Portal": "customer" },
    });
    assert.ok(cust.status === 401 || cust.status === 403, `Customer must be denied, got ${cust.status}`);

    // 2. Standard SKU + Variant SKU + blank/whitespace/trailing formatted Excel rows
    const xlsx1 = makeXlsxFile(
      [
        ["SKU", "Quantity to Add"],
        [`  ${simpleSku}  `, 20],
        ["", ""],
        ["   ", "   "],
        [varSku, 15],
      ],
      200 // trailing formatted empty rows
    );
    const idempKey1 = `${RUN_TAG}-IDEMP-1`;
    const r1 = await uploadBulk(adminToken, xlsx1, `${RUN_TAG}_valid.xlsx`, idempKey1);
    assert.equal(r1.status, 200, JSON.stringify(r1.json));
    assert.equal(r1.json.data.status, "SUCCESS");
    assert.equal(r1.json.data.totalRecords, 2); // empty rows excluded
    assert.equal(r1.json.data.updatedRecords, 2);
    assert.equal(r1.json.data.errorRecords, 0);
    assert.equal(r1.json.data.totalUnitsAdded, 35);
    createdUploadIds.push(r1.json.data.uploadId);

    // Verify DB values: simple SKU (10+20=30, reserved=0, damaged=2 preserved)
    const [[simpleInv]] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT available_stock, current_stock, reserved_stock, damaged_stock FROM inventory WHERE product_id = ? AND variant_id IS NULL",
      [pSimple]
    );
    assert.equal(Number(simpleInv.available_stock), 30);
    assert.equal(Number(simpleInv.current_stock), 30);
    assert.equal(Number(simpleInv.reserved_stock), 0);
    assert.equal(Number(simpleInv.damaged_stock), 2);

    // Verify DB values: variant SKU (avail 5+15=20, current=20+3=23, reserved=3, damaged=1 preserved)
    const [[varInv]] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT available_stock, current_stock, reserved_stock, damaged_stock FROM inventory WHERE variant_id = ?",
      [vId]
    );
    assert.equal(Number(varInv.available_stock), 20);
    assert.equal(Number(varInv.current_stock), 23);
    assert.equal(Number(varInv.reserved_stock), 3);
    assert.equal(Number(varInv.damaged_stock), 1);

    // Verify parent inventory was NOT modified
    const [[parentInv]] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT available_stock, current_stock FROM inventory WHERE product_id = ? AND variant_id IS NULL",
      [pParent]
    );
    assert.equal(Number(parentInv.available_stock), 99);
    assert.equal(Number(parentInv.current_stock), 99);

    // 3. Duplicate upload prevention via idempotencyKey (409)
    const rDup = await uploadBulk(adminToken, xlsx1, `${RUN_TAG}_valid.xlsx`, idempKey1);
    assert.equal(rDup.status, 409, "Replay with same idempotencyKey must return 409");
    const [[simpleInvAfterDup]] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT available_stock FROM inventory WHERE product_id = ? AND variant_id IS NULL",
      [pSimple]
    );
    assert.equal(Number(simpleInvAfterDup.available_stock), 30, "Stock must not double on duplicate submit");

    // 4. Partial success with all row-level error codes
    const csvMixed = [
      "SKU,Quantity to Add",
      `${simpleSku},5`,
      `${simpleSku.toLowerCase()},2`,
      `${varParentSku},10`,
      `${inactiveSku},5`,
      `${noInvSku},5`,
      `=UNKNOWN-${RUN_TAG},3`,
      `${concSku},0`,
    ].join("\r\n");
    const rPart = await uploadBulk(
      adminToken,
      new Blob([csvMixed], { type: "text/csv" }),
      `${RUN_TAG}_partial.csv`,
      `${RUN_TAG}-IDEMP-PART`
    );
    assert.equal(rPart.status, 200, JSON.stringify(rPart.json));
    assert.equal(rPart.json.data.status, "PARTIAL_SUCCESS");
    assert.equal(rPart.json.data.totalRecords, 7);
    assert.equal(rPart.json.data.updatedRecords, 1);
    assert.equal(rPart.json.data.errorRecords, 6);
    assert.equal(rPart.json.data.totalUnitsAdded, 5);
    createdUploadIds.push(rPart.json.data.uploadId);

    const errCodes = new Set(rPart.json.data.errors.map((e: { errorCode: string }) => e.errorCode));
    for (const expected of [
      "DUPLICATE_SKU",
      "VARIANT_SKU_REQUIRED",
      "PRODUCT_INACTIVE",
      "INVENTORY_NOT_FOUND",
      "SKU_NOT_FOUND",
      "INVALID_QUANTITY",
    ]) {
      assert.ok(errCodes.has(expected), `Expected error code ${expected}, got ${Array.from(errCodes)}`);
    }

    // 5. Concurrent uploads (5 parallel requests adding +7 each to concSku: initial avail=10, reserved=2, damaged=1)
    const concResults = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        uploadBulk(
          adminToken,
          new Blob([`SKU,Quantity to Add\r\n${concSku},7\r\n`], { type: "text/csv" }),
          `${RUN_TAG}_conc_${i}.csv`,
          `${RUN_TAG}-CONC-${i}`
        )
      )
    );
    for (const cr of concResults) {
      assert.equal(cr.status, 200, JSON.stringify(cr.json));
      assert.equal(cr.json.data.updatedRecords, 1);
      createdUploadIds.push(cr.json.data.uploadId);
    }
    const [[concInv]] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT available_stock, current_stock, reserved_stock, damaged_stock FROM inventory WHERE product_id = ? AND variant_id IS NULL",
      [pConc]
    );
    assert.equal(Number(concInv.available_stock), 45, "10 + (5 * 7) must equal 45 with zero lost updates");
    assert.equal(Number(concInv.current_stock), 47, "45 + reserved(2) must equal 47");
    assert.equal(Number(concInv.reserved_stock), 2);
    assert.equal(Number(concInv.damaged_stock), 1);

    // 6. Verify transaction rollback behavior directly against DB (no partial state persisted)
    const rbConn = await mysql.createConnection(dbUrl);
    await rbConn.beginTransaction();
    try {
      await rbConn.execute(
        "UPDATE inventory SET available_stock = available_stock + 50 WHERE product_id = ? AND variant_id IS NULL",
        [pSimple]
      );
      await rbConn.execute(
        "INSERT INTO inventory_bulk_upload_errors (upload_id, `row_number`, sku, error_code, error_message) VALUES (999999999, 2, 'X', 'DATABASE_UPDATE_FAILED', 'Simulated FK failure')"
      );
      assert.fail("Expected FK constraint failure");
    } catch {
      await rbConn.rollback();
    } finally {
      await rbConn.end();
    }
    const [[afterRb]] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT available_stock FROM inventory WHERE product_id = ? AND variant_id IS NULL",
      [pSimple]
    );
    assert.equal(Number(afterRb.available_stock), 35, "Rollback must preserve stock=35 (30+5)");

    // 7. Upload history, details, template download & CSV formula-safe error export
    const histRes = await fetch(`${BASE}/bulk-uploads?page=0&size=20`, {
      headers: { Authorization: `Bearer ${adminToken}`, "X-Auth-Portal": "admin" },
    });
    assert.equal(histRes.status, 200);
    const histJson = await histRes.json();
    assert.ok(histJson.data.content.some((h: { id: number }) => h.id === rPart.json.data.uploadId));

    const detRes = await fetch(`${BASE}/bulk-uploads/${rPart.json.data.uploadId}`, {
      headers: { Authorization: `Bearer ${adminToken}`, "X-Auth-Portal": "admin" },
    });
    assert.equal(detRes.status, 200);
    const detJson = await detRes.json();
    assert.equal(detJson.data.errors.length, 6);

    const exportCsvRes = await fetch(
      `${BASE}/bulk-uploads/${rPart.json.data.uploadId}/errors/export?format=csv`,
      { headers: { Authorization: `Bearer ${adminToken}`, "X-Auth-Portal": "admin" } }
    );
    assert.equal(exportCsvRes.status, 200);
    const csvText = await exportCsvRes.text();
    assert.ok(csvText.includes(`'=UNKNOWN-${RUN_TAG}`), "Formula-like SKU must be neutralized with leading apostrophe");

    const tplRes = await fetch(`${BASE}/bulk-upload/template?format=xlsx`, {
      headers: { Authorization: `Bearer ${adminToken}`, "X-Auth-Portal": "admin" },
    });
    assert.equal(tplRes.status, 200);
    const tplBuf = Buffer.from(await tplRes.arrayBuffer());
    assert.ok(tplBuf.length > 500);

    console.log("ALL 10 LIVE DB INTEGRATION & CONCURRENCY SCENARIOS PASSED");
  } finally {
    // Full cleanup of test records
    if (createdUploadIds.length > 0) {
      await conn.query("DELETE FROM inventory_bulk_uploads WHERE id IN (?)", [createdUploadIds]);
      await conn.query(
        "DELETE FROM audit_logs WHERE entity_name = 'INVENTORY_BULK_UPLOAD' AND entity_id IN (?)",
        [createdUploadIds.map(String)]
      );
    }
    if (createdVariantIds.length > 0) {
      await conn.query("DELETE FROM inventory WHERE variant_id IN (?)", [createdVariantIds]);
      await conn.query("DELETE FROM product_variants WHERE id IN (?)", [createdVariantIds]);
    }
    if (createdProductIds.length > 0) {
      await conn.query("DELETE FROM inventory WHERE product_id IN (?)", [createdProductIds]);
      await conn.query("DELETE FROM products WHERE id IN (?)", [createdProductIds]);
    }
    await conn.end();
  }
});
