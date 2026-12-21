import { execute, queryOne } from "./db";
import type { RowDataPacket } from "mysql2/promise";

export interface VariantAttributeDef {
  name: string;
  values: string[];
}

export interface VariantPricingInput {
  sellingPrice: number;
  mrp?: number | null;
  costPrice?: number | null;
}

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function hasAtMostTwoDecimals(n: number): boolean {
  return Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
}

/**
 * Validates variant pricing rules:
 * - sellingPrice must be > 0 and finite with at most 2 decimals
 * - mrp (if provided) must be >= sellingPrice and > 0 with at most 2 decimals
 * - costPrice (if provided) must be >= 0 with at most 2 decimals
 */
export function validateVariantPricing(input: VariantPricingInput): {
  ok: boolean;
  error?: string;
  sellingPrice: number;
  mrp: number;
  costPrice: number | null;
} {
  const selling = Number(input.sellingPrice);
  if (!Number.isFinite(selling) || selling <= 0 || !hasAtMostTwoDecimals(selling)) {
    return {
      ok: false,
      error: "Selling price must be greater than 0 with at most 2 decimal places",
      sellingPrice: 0,
      mrp: 0,
      costPrice: null,
    };
  }

  const rawMrp = input.mrp === undefined || input.mrp === null ? selling : Number(input.mrp);
  if (!Number.isFinite(rawMrp) || rawMrp <= 0 || !hasAtMostTwoDecimals(rawMrp)) {
    return {
      ok: false,
      error: "MRP must be greater than 0 with at most 2 decimal places",
      sellingPrice: selling,
      mrp: selling,
      costPrice: null,
    };
  }

  if (rawMrp + 1e-9 < selling) {
    return {
      ok: false,
      error: "MRP cannot be lower than the selling price",
      sellingPrice: selling,
      mrp: rawMrp,
      costPrice: null,
    };
  }

  let cost: number | null = null;
  if (input.costPrice !== undefined && input.costPrice !== null) {
    const c = Number(input.costPrice);
    if (!Number.isFinite(c) || c < 0 || !hasAtMostTwoDecimals(c)) {
      return {
        ok: false,
        error: "Cost price must be a non-negative number with at most 2 decimal places",
        sellingPrice: selling,
        mrp: rawMrp,
        costPrice: null,
      };
    }
    cost = roundMoney(c);
  }

  return {
    ok: true,
    sellingPrice: roundMoney(selling),
    mrp: roundMoney(rawMrp),
    costPrice: cost,
  };
}

export function computeDiscountPercent(sellingPrice: number, mrp?: number | null): number {
  if (!mrp || mrp <= 0 || sellingPrice <= 0 || mrp <= sellingPrice) return 0;
  return Math.round(((mrp - sellingPrice) / mrp) * 100);
}

/**
 * Normalizes an attribute map by trimming keys and values and removing empty entries.
 */
export function normalizeAttributesMap(
  raw: Record<string, unknown> | null | undefined
): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = String(k || "").trim();
    const val = String(v ?? "").trim();
    if (key && val) {
      out[key] = val;
    }
  }
  return out;
}

export function parseAttributesJson(raw: string | null | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return normalizeAttributesMap(parsed);
  } catch {
    return {};
  }
}

/**
 * Produces a deterministic canonical key for uniqueness enforcement regardless of key order or casing.
 * Example: { Weight: "1 kg", Flavour: "Chocolate" } -> "flavour=chocolate|weight=1 kg"
 */
export function buildCombinationKey(attrs: Record<string, string>): string {
  const normalized = normalizeAttributesMap(attrs);
  const entries = Object.entries(normalized)
    .map(([k, v]) => [k.toLowerCase(), v.toLowerCase()] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));
  return entries.map(([k, v]) => `${k}=${v}`).join("|");
}

export function buildVariantDisplayName(
  attrs: Record<string, string>,
  orderedAttrNames?: string[]
): string {
  const normalized = normalizeAttributesMap(attrs);
  const keys = orderedAttrNames && orderedAttrNames.length > 0
    ? orderedAttrNames.filter((k) => normalized[k])
    : Object.keys(normalized);
  const remaining = Object.keys(normalized).filter((k) => !keys.includes(k));
  return [...keys, ...remaining].map((k) => normalized[k]).join(" / ");
}

/**
 * Generates Cartesian product combinations from configured attributes for optional admin preview.
 */
export function generateAttributeCombinations(
  attributes: VariantAttributeDef[]
): Array<Record<string, string>> {
  const cleanAttrs = attributes
    .map((a) => ({
      name: a.name.trim(),
      values: Array.from(new Set(a.values.map((v) => v.trim()).filter(Boolean))),
    }))
    .filter((a) => a.name.length > 0 && a.values.length > 0);

  if (cleanAttrs.length === 0) return [];

  let acc: Array<Record<string, string>> = [{}];
  for (const attr of cleanAttrs) {
    const next: Array<Record<string, string>> = [];
    for (const prefix of acc) {
      for (const val of attr.values) {
        next.push({ ...prefix, [attr.name]: val });
      }
    }
    acc = next;
  }
  return acc;
}

let variantSchemaEnsured = false;

/**
 * Ensures V19 variant tables and columns exist idempotently so admin variant
 * management works seamlessly even before manual migration execution.
 */
export async function ensureVariantSchema(): Promise<void> {
  if (variantSchemaEnsured) return;

  const hasCol = async (table: string, col: string): Promise<boolean> => {
    const row = await queryOne<RowDataPacket & { cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, col]
    );
    return Number(row?.cnt || 0) > 0;
  };

  if (!(await hasCol("products", "has_variants"))) {
    await execute("ALTER TABLE `products` ADD COLUMN `has_variants` TINYINT(1) NOT NULL DEFAULT 0");
  }

  const pvCols: Array<[string, string]> = [
    ["mrp", "ALTER TABLE `product_variants` ADD COLUMN `mrp` DECIMAL(10,2) NULL AFTER `price`"],
    ["cost_price", "ALTER TABLE `product_variants` ADD COLUMN `cost_price` DECIMAL(10,2) NULL AFTER `discounted_price`"],
    ["image_url", "ALTER TABLE `product_variants` ADD COLUMN `image_url` VARCHAR(500) NULL"],
    ["barcode", "ALTER TABLE `product_variants` ADD COLUMN `barcode` VARCHAR(100) NULL"],
    ["sort_order", "ALTER TABLE `product_variants` ADD COLUMN `sort_order` INT NOT NULL DEFAULT 0"],
    ["combination_key", "ALTER TABLE `product_variants` ADD COLUMN `combination_key` VARCHAR(255) NULL"],
    ["created_at", "ALTER TABLE `product_variants` ADD COLUMN `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"],
    ["updated_at", "ALTER TABLE `product_variants` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"],
  ];
  for (const [col, ddl] of pvCols) {
    if (!(await hasCol("product_variants", col))) {
      await execute(ddl);
    }
  }

  await execute(`
    CREATE TABLE IF NOT EXISTS product_variant_attributes (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      product_id BIGINT NOT NULL,
      name VARCHAR(100) NOT NULL,
      display_order INT NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_pva_product_name (product_id, name),
      INDEX idx_pva_product (product_id),
      CONSTRAINT fk_pva_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS product_variant_attribute_values (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      attribute_id BIGINT NOT NULL,
      value_label VARCHAR(120) NOT NULL,
      display_order INT NOT NULL DEFAULT 0,
      UNIQUE KEY uq_pvav_attr_val (attribute_id, value_label),
      INDEX idx_pvav_attr (attribute_id),
      CONSTRAINT fk_pvav_attr FOREIGN KEY (attribute_id) REFERENCES product_variant_attributes (id) ON DELETE CASCADE
    )
  `);

  await execute(`
    CREATE TABLE IF NOT EXISTS product_variant_attribute_selections (
      variant_id BIGINT NOT NULL,
      attribute_id BIGINT NOT NULL,
      value_id BIGINT NOT NULL,
      PRIMARY KEY (variant_id, attribute_id),
      INDEX idx_pvas_value (value_id),
      CONSTRAINT fk_pvas_variant FOREIGN KEY (variant_id) REFERENCES product_variants (id) ON DELETE CASCADE,
      CONSTRAINT fk_pvas_attr FOREIGN KEY (attribute_id) REFERENCES product_variant_attributes (id) ON DELETE CASCADE,
      CONSTRAINT fk_pvas_val FOREIGN KEY (value_id) REFERENCES product_variant_attribute_values (id) ON DELETE CASCADE
    )
  `);

  const oiCols: Array<[string, string]> = [
    ["variant_name", "ALTER TABLE `order_items` ADD COLUMN `variant_name` VARCHAR(255) NULL"],
    ["variant_attributes_json", "ALTER TABLE `order_items` ADD COLUMN `variant_attributes_json` TEXT NULL"],
    ["mrp_snapshot", "ALTER TABLE `order_items` ADD COLUMN `mrp_snapshot` DECIMAL(10,2) NULL"],
  ];
  for (const [col, ddl] of oiCols) {
    if (!(await hasCol("order_items", col))) {
      await execute(ddl);
    }
  }

  variantSchemaEnsured = true;
}
