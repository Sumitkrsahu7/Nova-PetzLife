import test from "node:test";
import assert from "node:assert/strict";
import {
  DbConnectionLike,
  DbQueryResult,
  importApprovedCatalog,
  StagingRowRecord,
} from "../scripts/lib/monge-importer";
import { rollbackCatalogBatch } from "../scripts/lib/monge-rollback";
import {
  assertVerifiedDisposableConnection,
  validateSafeCatalogTargetConfig,
} from "../scripts/lib/db-guard";

interface MockProduct {
  id: number;
  name: string;
  import_batch_id: string | null;
  product_group_key: string | null;
  source_sheet: string | null;
  source_row: number | null;
  base_price: number;
}

interface MockVariant {
  id: number;
  product_id: number;
  variant_name: string;
  additional_price: number;
  available_stock: number;
  import_batch_id: string | null;
  source_sheet: string | null;
  source_row: number | null;
  shipper_packing: string | null;
}

interface MockDbState {
  lockHeld: boolean;
  failOnVariantRow?: number;
  staging: StagingRowRecord[];
  brands: { id: number; name: string; slug: string }[];
  categories: { id: number; name: string; slug: string }[];
  products: MockProduct[];
  variants: MockVariant[];
  orderItems: { product_id: number; variant_id: number | null }[];
  cartItems: { product_id: number; variant_id: number | null }[];
  inventory: { product_id: number; variant_id: number | null; current_stock: number; reserved_stock: number }[];
}

function createMockConn(state: MockDbState): DbConnectionLike {
  let snapshot: string | null = null;
  let nextId = 100;

  return {
    async beginTransaction() {
      snapshot = JSON.stringify({
        staging: state.staging,
        brands: state.brands,
        categories: state.categories,
        products: state.products,
        variants: state.variants,
        inventory: state.inventory,
      });
    },
    async commit() {
      snapshot = null;
    },
    async rollback() {
      if (snapshot) {
        const parsed = JSON.parse(snapshot);
        state.staging = parsed.staging;
        state.brands = parsed.brands;
        state.categories = parsed.categories;
        state.products = parsed.products;
        state.variants = parsed.variants;
        state.inventory = parsed.inventory;
        snapshot = null;
      }
    },
    async query<T>(sql: string, params: unknown[] = []): Promise<[T[], unknown]> {
      const s = sql.replace(/\s+/g, " ").trim();
      if (s.startsWith("SELECT GET_LOCK")) {
        if (state.lockHeld) return [[{ acquired: 0 } as T], null];
        state.lockHeld = true;
        return [[{ acquired: 1 } as T], null];
      }
      if (s.startsWith("SELECT RELEASE_LOCK")) {
        state.lockHeld = false;
        return [[{ released: 1 } as T], null];
      }
      if (s.includes("FROM catalog_import_staging")) {
        const batchId = String(params[0]);
        return [
          state.staging.filter(
            (r) => r.import_batch_id === batchId && !(r as unknown as { rolled_back_at?: string }).rolled_back_at
          ) as unknown as T[],
          null,
        ];
      }
      if (s.includes("FROM brands WHERE slug")) {
        const slug = String(params[0]);
        return [state.brands.filter((b) => b.slug === slug) as unknown as T[], null];
      }
      if (s.includes("FROM categories WHERE slug")) {
        const slug = String(params[0]);
        return [state.categories.filter((c) => c.slug === slug) as unknown as T[], null];
      }
      if (s.includes("FROM products WHERE product_group_key")) {
        const [groupKey] = params;
        return [
          state.products.filter((p) => p.product_group_key !== null && p.product_group_key === groupKey) as unknown as T[],
          null,
        ];
      }
      if (s.includes("FROM products WHERE source_sheet")) {
        const [sheet, row] = params;
        return [
          state.products.filter((p) => p.source_sheet === sheet && p.source_row === row) as unknown as T[],
          null,
        ];
      }
      if (s.includes("FROM product_variants WHERE source_sheet")) {
        const [sheet, row] = params;
        return [
          state.variants.filter((v) => v.source_sheet === sheet && v.source_row === row) as unknown as T[],
          null,
        ];
      }
      if (s.includes("FROM product_variants WHERE import_batch_id IS NOT NULL")) {
        const batchId = String(params[0]);
        return [
          state.variants.filter((v) => v.import_batch_id !== null && v.import_batch_id === batchId) as unknown as T[],
          null,
        ];
      }
      if (s.includes("FROM products WHERE import_batch_id IS NOT NULL")) {
        const batchId = String(params[0]);
        return [
          state.products.filter((p) => p.import_batch_id !== null && p.import_batch_id === batchId) as unknown as T[],
          null,
        ];
      }
      if (s.includes("FROM order_items WHERE variant_id")) {
        const cnt = state.orderItems.filter((o) => o.variant_id === params[0]).length;
        return [[{ cnt } as T], null];
      }
      if (s.includes("FROM order_items WHERE product_id")) {
        const cnt = state.orderItems.filter((o) => o.product_id === params[0]).length;
        return [[{ cnt } as T], null];
      }
      if (s.includes("FROM cart_items WHERE variant_id")) {
        const cnt = state.cartItems.filter((c) => c.variant_id === params[0]).length;
        return [[{ cnt } as T], null];
      }
      if (s.includes("FROM cart_items WHERE product_id")) {
        const cnt = state.cartItems.filter((c) => c.product_id === params[0]).length;
        return [[{ cnt } as T], null];
      }
      if (s.includes("FROM inventory WHERE variant_id")) {
        const cnt = state.inventory.filter(
          (i) => i.variant_id === params[0] && (i.current_stock > 0 || i.reserved_stock > 0)
        ).length;
        return [[{ cnt } as T], null];
      }
      if (s.includes("FROM inventory WHERE product_id")) {
        const cnt = state.inventory.filter(
          (i) => i.product_id === params[0] && (i.current_stock > 0 || i.reserved_stock > 0)
        ).length;
        return [[{ cnt } as T], null];
      }
      if (s.includes("FROM product_variants WHERE product_id = ? AND (import_batch_id IS NULL")) {
        const [pid, batchId] = params;
        const cnt = state.variants.filter(
          (v) => v.product_id === pid && (v.import_batch_id === null || v.import_batch_id !== batchId)
        ).length;
        return [[{ cnt } as T], null];
      }
      return [[], null];
    },
    async execute(sql: string, params: unknown[] = []): Promise<[DbQueryResult, unknown]> {
      const s = sql.replace(/\s+/g, " ").trim();
      if (s.startsWith("INSERT INTO brands")) {
        const id = ++nextId;
        state.brands.push({ id, name: String(params[0]), slug: String(params[1]) });
        return [{ affectedRows: 1, insertId: id }, null];
      }
      if (s.startsWith("INSERT INTO categories")) {
        const id = ++nextId;
        state.categories.push({ id, name: String(params[0]), slug: String(params[1]) });
        return [{ affectedRows: 1, insertId: id }, null];
      }
      if (s.startsWith("INSERT INTO products")) {
        const id = ++nextId;
        state.products.push({
          id,
          name: String(params[0]),
          base_price: Number(params[6]),
          import_batch_id: String(params[9]),
          product_group_key: String(params[10]),
          source_sheet: String(params[11]),
          source_row: Number(params[12]),
        });
        return [{ affectedRows: 1, insertId: id }, null];
      }
      if (s.startsWith("INSERT INTO inventory")) {
        state.inventory.push({
          product_id: Number(params[0]),
          variant_id: Number(params[1]),
          current_stock: 0,
          reserved_stock: 0,
        });
        return [{ affectedRows: 1, insertId: 0 }, null];
      }
      if (s.startsWith("INSERT INTO product_variants")) {
        const sourceRow = Number(params[8]);
        if (state.failOnVariantRow === sourceRow) {
          throw new Error("SIMULATED_VARIANT_INSERT_FAILURE");
        }
        const id = ++nextId;
        state.variants.push({
          id,
          product_id: Number(params[0]),
          variant_name: String(params[1]),
          additional_price: Number(params[3]),
          available_stock: 0,
          import_batch_id: String(params[6]),
          source_sheet: String(params[7]),
          source_row: sourceRow,
          shipper_packing: params[10] ? String(params[10]) : null,
        });
        return [{ affectedRows: 1, insertId: id }, null];
      }
      if (s.startsWith("DELETE FROM inventory")) {
        const before = state.inventory.length;
        state.inventory = state.inventory.filter(
          (i) => !(params.includes(i.variant_id) || params.includes(i.product_id))
        );
        return [{ affectedRows: before - state.inventory.length, insertId: 0 }, null];
      }
      if (s.startsWith("DELETE FROM product_variants")) {
        const batchId = String(params[params.length - 1]);
        const ids = params.slice(0, -1).map(Number);
        const before = state.variants.length;
        state.variants = state.variants.filter(
          (v) => !(ids.includes(v.id) && v.import_batch_id === batchId)
        );
        return [{ affectedRows: before - state.variants.length, insertId: 0 }, null];
      }
      if (s.startsWith("DELETE FROM products")) {
        const batchId = String(params[params.length - 1]);
        const ids = params.slice(0, -1).map(Number);
        const before = state.products.length;
        state.products = state.products.filter(
          (p) => !(ids.includes(p.id) && p.import_batch_id === batchId)
        );
        return [{ affectedRows: before - state.products.length, insertId: 0 }, null];
      }
      return [{ affectedRows: 1, insertId: 0 }, null];
    },
  };
}

function makeStagingRow(overrides: Partial<StagingRowRecord>): StagingRowRecord {
  return {
    id: 1,
    import_batch_id: "batch-1",
    source_sheet: "Sheet3",
    source_row: 4,
    source_sr_no: 1,
    resolved_product_name: "All4Pets - Mr. Puppy",
    detected_brand: "All4Pets",
    detected_pet_type: "DOG",
    detected_category: "Dog Food",
    raw_pack_size: "1 kg",
    normalized_pack_size: "1 kg",
    shipper_packing: "1 kg x 10",
    valid_hsn: "23091000",
    gst_rate_percent: 18,
    dp_1: 292,
    dp_2: 351,
    mrp: 595,
    scheme_discount_pct: null,
    new_mrp: null,
    import_status: "STRUCTURALLY_VALID",
    approval_status: "APPROVED",
    tax_verified: true,
    approved_selling_price: 595,
    approved_purchase_cost: 292,
    ...overrides,
  };
}

test("transactional importer creates grouped variants, rejects unapproved/tax-unverified, and preserves genuine products", async () => {
  const state: MockDbState = {
    lockHeld: false,
    brands: [],
    categories: [],
    // Genuine pre-existing product with same name but NULL source_sheet/batch_id
    products: [
      { id: 1, name: "All4Pets - Mr. Puppy", import_batch_id: null, product_group_key: null, source_sheet: null, source_row: null, base_price: 550 },
    ],
    variants: [],
    orderItems: [],
    cartItems: [],
    inventory: [],
    staging: [
      makeStagingRow({ id: 1, source_row: 4, normalized_pack_size: "1 kg" }),
      makeStagingRow({ id: 2, source_row: 5, normalized_pack_size: "3 kg", approved_selling_price: 1650 }),
      // Unapproved row
      makeStagingRow({ id: 3, source_row: 8, approval_status: "PENDING" }),
      // Conflict row
      makeStagingRow({ id: 4, source_row: 18, import_status: "CONFLICT" }),
      // Tax unverified row
      makeStagingRow({ id: 5, source_row: 27, tax_verified: false }),
      // Missing explicit selling price
      makeStagingRow({ id: 6, source_row: 28, approved_selling_price: null }),
    ],
  };

  const conn = createMockConn(state);
  const res = await importApprovedCatalog(conn, { importBatchId: "batch-1" });

  assert.equal(res.approvedRowCount, 2);
  assert.equal(res.rejectedRows.length, 4);
  assert.equal(res.createdProducts, 1);
  assert.equal(res.createdVariants, 2);
  // Genuine pre-existing product untouched (base_price still 550, import_batch_id still null)
  assert.equal(state.products[0].base_price, 550);
  assert.equal(state.products[0].import_batch_id, null);
  // Shipper packing never converted to available_stock
  assert.equal(state.variants[0].available_stock, 0);
  assert.equal(state.variants[0].shipper_packing, "1 kg x 10");

  // Repeat import is idempotent (0 duplicates created)
  const repeat = await importApprovedCatalog(conn, { importBatchId: "batch-1" });
  assert.equal(repeat.createdProducts, 0);
  assert.equal(repeat.createdVariants, 0);
  assert.equal(repeat.skippedExistingProducts, 1);
  assert.equal(repeat.skippedExistingVariants, 2);
});

test("failed variant insert rolls back parent product cleanly and concurrent import lock rejects second run", async () => {
  const state: MockDbState = {
    lockHeld: false,
    failOnVariantRow: 5,
    brands: [],
    categories: [],
    products: [],
    variants: [],
    orderItems: [],
    cartItems: [],
    inventory: [],
    staging: [
      makeStagingRow({ id: 1, source_row: 4, normalized_pack_size: "1 kg" }),
      makeStagingRow({ id: 2, source_row: 5, normalized_pack_size: "3 kg" }),
    ],
  };

  const conn = createMockConn(state);
  await assert.rejects(
    () => importApprovedCatalog(conn, { importBatchId: "batch-1" }),
    /SIMULATED_VARIANT_INSERT_FAILURE/
  );
  assert.equal(state.products.length, 0);
  assert.equal(state.variants.length, 0);
  assert.equal(state.lockHeld, false);

  // Simulate concurrent lock held
  state.lockHeld = true;
  await assert.rejects(
    () => importApprovedCatalog(conn, { importBatchId: "batch-1" }),
    /CONCURRENT_IMPORT_IN_PROGRESS/
  );
});

test("safe batch rollback supports dry-run, protects referenced/NULL-batch records, and is idempotent", async () => {
  const state: MockDbState = {
    lockHeld: false,
    brands: [],
    categories: [],
    staging: [],
    products: [
      { id: 1, name: "Genuine Existing", import_batch_id: null, product_group_key: null, source_sheet: null, source_row: null, base_price: 100 },
      { id: 10, name: "Batch Product Clean", import_batch_id: "batch-1", product_group_key: "batch product clean", source_sheet: "Sheet3", source_row: 4, base_price: 595 },
      { id: 11, name: "Batch Product Ordered", import_batch_id: "batch-1", product_group_key: "batch product ordered", source_sheet: "Sheet3", source_row: 10, base_price: 680 },
    ],
    variants: [
      { id: 20, product_id: 10, variant_name: "1 kg", additional_price: 595, available_stock: 0, import_batch_id: "batch-1", source_sheet: "Sheet3", source_row: 4, shipper_packing: "1 kg x 10" },
      { id: 21, product_id: 11, variant_name: "1 kg", additional_price: 680, available_stock: 0, import_batch_id: "batch-1", source_sheet: "Sheet3", source_row: 10, shipper_packing: "1x16" },
    ],
    orderItems: [{ product_id: 11, variant_id: 21 }],
    cartItems: [],
    inventory: [{ product_id: 10, variant_id: 20, current_stock: 0, reserved_stock: 0 }],
  };

  const conn = createMockConn(state);

  // 1. Dry-run leaves all data intact
  const dry = await rollbackCatalogBatch(conn, { importBatchId: "batch-1", dryRun: true });
  assert.equal(dry.deletedVariants, 1);
  assert.equal(dry.deletedProducts, 1);
  assert.equal(dry.retainedVariants.length, 1);
  assert.equal(dry.retainedVariants[0].reason, "REFERENCED_BY_ORDER_OR_INVOICE");
  assert.equal(state.products.length, 3);

  // 2. Live rollback deletes only unreferenced batch records and preserves genuine NULL-batch & ordered product
  const live = await rollbackCatalogBatch(conn, { importBatchId: "batch-1", dryRun: false });
  assert.equal(live.deletedVariants, 1);
  assert.equal(live.deletedProducts, 1);
  assert.equal(live.deletedInventoryRows, 1);
  assert.equal(state.products.some((p) => p.id === 1), true);
  assert.equal(state.products.some((p) => p.id === 11), true);
  assert.equal(state.products.some((p) => p.id === 10), false);

  // 3. Repeat rollback is idempotent
  const repeat = await rollbackCatalogBatch(conn, { importBatchId: "batch-1", dryRun: false });
  assert.equal(repeat.deletedVariants, 0);
  assert.equal(repeat.deletedProducts, 0);
});

test("db-guard rejects Render, remote hosts, and nova_petzlife", async () => {
  assert.throws(
    () =>
      validateSafeCatalogTargetConfig({
        host: "127.0.0.1",
        database: "nova_petzlife",
        allowLocalCatalogImport: "true",
        approvedImportDb: "nova_petzlife",
      }),
    /APPROVED_IMPORT_DB/
  );
  assert.throws(
    () =>
      validateSafeCatalogTargetConfig({
        host: "db.render.internal",
        database: "nova_petzlife_test",
        allowLocalCatalogImport: "true",
        approvedImportDb: "nova_petzlife_test",
      }),
    /remote host/
  );
  assert.throws(
    () =>
      validateSafeCatalogTargetConfig({
        host: "127.0.0.1",
        database: "nova_petzlife_test",
        render: "true",
        allowLocalCatalogImport: "true",
        approvedImportDb: "nova_petzlife_test",
      }),
    /Render\/production/
  );

  validateSafeCatalogTargetConfig({
    host: "127.0.0.1",
    database: "nova_petzlife_test",
    nodeEnv: "development",
    allowLocalCatalogImport: "true",
    approvedImportDb: "nova_petzlife_test",
  });

  const wrongConn: DbConnectionLike = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    async query<T>() {
      return [[{ db: "nova_petzlife" } as T], null];
    },
    async execute() {
      return [{ affectedRows: 0, insertId: 0 }, null];
    },
  };
  await assert.rejects(
    () => assertVerifiedDisposableConnection(wrongConn, "nova_petzlife_test"),
    /SELECT DATABASE/
  );
});
