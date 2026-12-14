-- =============================================================================
-- NOVA PETZLIFE — Migration V16: GST, Pricing/Margin & Inventory Integrity
-- Additive incremental migration for existing databases (preserves V1-V15).
-- =============================================================================

-- 1. Cost & MRP tracking for products and variants (FIN-11)
ALTER TABLE products
    ADD COLUMN purchase_cost DECIMAL(12,2) NULL AFTER base_price,
    ADD COLUMN mrp DECIMAL(12,2) NULL AFTER purchase_cost;

ALTER TABLE product_variants
    ADD COLUMN purchase_cost DECIMAL(12,2) NULL AFTER price,
    ADD COLUMN mrp DECIMAL(12,2) NULL AFTER purchase_cost;

-- 2. Tax configuration pricing mode & updated_at (FIN-03, FIN-04)
ALTER TABLE tax_configurations
    ADD COLUMN pricing_mode VARCHAR(20) NOT NULL DEFAULT 'INCLUSIVE' AFTER igst_rate,
    ADD COLUMN updated_at DATETIME NULL DEFAULT NULL AFTER created_at;

-- 3. Order-level GST, place of supply & UPI discount snapshot (FIN-03, FIN-08)
ALTER TABLE orders
    ADD COLUMN total_cgst DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER tax_amount,
    ADD COLUMN total_sgst DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER total_cgst,
    ADD COLUMN total_igst DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER total_sgst,
    ADD COLUMN place_of_supply VARCHAR(100) NULL AFTER total_igst,
    ADD COLUMN upi_discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER discount_amount;

-- 4. Order-item GST snapshot (FIN-03; hsn_code already exists in V1)
ALTER TABLE order_items
    ADD COLUMN taxable_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER total_price,
    ADD COLUMN cgst_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00 AFTER tax_rate,
    ADD COLUMN sgst_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00 AFTER cgst_rate,
    ADD COLUMN igst_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00 AFTER sgst_rate;

-- 5. Return inspection restock metadata (FIN-06)
ALTER TABLE return_requests
    ADD COLUMN is_resellable BOOLEAN NULL AFTER status,
    ADD COLUMN restocked_at DATETIME NULL AFTER is_resellable;
