-- =============================================================================
-- NOVA PETZLIFE — Migration V17: Catalog Import Staging & Source Traceability
-- Preserves all supplier pricing fields (dp_1, dp_2, mrp, scheme_discount,
-- new_mrp) separately without guessing purchase_cost or selling_price.
-- =============================================================================

ALTER TABLE products
    ADD COLUMN import_batch_id VARCHAR(64) NULL AFTER archived_by,
    ADD COLUMN product_group_key VARCHAR(255) NULL AFTER import_batch_id,
    ADD COLUMN source_sheet VARCHAR(50) NULL AFTER product_group_key,
    ADD COLUMN source_row INT NULL AFTER source_sheet,
    ADD COLUMN source_sr_no INT NULL AFTER source_row,
    ADD UNIQUE KEY uk_products_group_key (product_group_key),
    ADD UNIQUE KEY uk_products_source_ref (source_sheet, source_row),
    ADD INDEX idx_products_import_batch (import_batch_id);

ALTER TABLE product_variants
    ADD COLUMN import_batch_id VARCHAR(64) NULL AFTER mrp,
    ADD COLUMN source_sheet VARCHAR(50) NULL AFTER import_batch_id,
    ADD COLUMN source_row INT NULL AFTER source_sheet,
    ADD COLUMN source_sr_no INT NULL AFTER source_row,
    ADD COLUMN shipper_packing VARCHAR(100) NULL AFTER source_sr_no,
    ADD UNIQUE KEY uk_variants_source_ref (source_sheet, source_row),
    ADD INDEX idx_variants_import_batch (import_batch_id);

CREATE TABLE IF NOT EXISTS catalog_import_staging (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    import_batch_id VARCHAR(64) NOT NULL,
    source_sheet VARCHAR(50) NOT NULL,
    source_row INT NOT NULL,
    source_sr_no INT NULL,
    section_name VARCHAR(150) NULL,
    raw_product_name VARCHAR(255) NULL,
    resolved_product_name VARCHAR(255) NOT NULL,
    is_continuation_row BOOLEAN NOT NULL DEFAULT FALSE,
    detected_brand VARCHAR(100) NULL,
    detected_pet_type VARCHAR(20) NULL,
    detected_category VARCHAR(100) NULL,
    raw_pack_size VARCHAR(100) NULL,
    normalized_pack_size VARCHAR(100) NULL,
    shipper_packing VARCHAR(100) NULL,
    raw_hsn VARCHAR(50) NULL,
    valid_hsn VARCHAR(20) NULL,
    raw_gst DECIMAL(6,4) NULL,
    gst_rate_percent DECIMAL(5,2) NULL,
    dp_1 DECIMAL(12,2) NULL,
    dp_2 DECIMAL(12,2) NULL,
    mrp DECIMAL(12,2) NULL,
    scheme_discount_pct DECIMAL(5,2) NULL,
    new_mrp DECIMAL(12,2) NULL,
    import_status VARCHAR(30) NOT NULL,
    approval_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    tax_verified BOOLEAN NOT NULL DEFAULT FALSE,
    approved_selling_price DECIMAL(12,2) NULL,
    approved_purchase_cost DECIMAL(12,2) NULL,
    approved_by VARCHAR(150) NULL,
    approved_at DATETIME NULL,
    rolled_back_at DATETIME NULL,
    validation_issues_json TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_catalog_staging_source (import_batch_id, source_sheet, source_row),
    INDEX idx_catalog_staging_status (import_status),
    INDEX idx_catalog_staging_approval (import_batch_id, approval_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
