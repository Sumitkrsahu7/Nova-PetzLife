-- ============================================================================
-- V19__product_variant_system.sql
-- Normalized, idempotent, non-destructive Product Variant & Multi-Option
-- Pricing Schema for Nova PetzLife (MySQL 8.0+).
-- ============================================================================

-- 1. products.has_variants
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'has_variants') = 0,
  'ALTER TABLE `products` ADD COLUMN `has_variants` TINYINT(1) NOT NULL DEFAULT 0 AFTER `product_type`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2. product_variants extended columns (mrp, cost_price, image_url, barcode, sort_order, combination_key, timestamps)
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'mrp') = 0, 'ALTER TABLE `product_variants` ADD COLUMN `mrp` DECIMAL(10,2) NULL AFTER `price`', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'cost_price') = 0, 'ALTER TABLE `product_variants` ADD COLUMN `cost_price` DECIMAL(10,2) NULL AFTER `discounted_price`', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'image_url') = 0, 'ALTER TABLE `product_variants` ADD COLUMN `image_url` VARCHAR(500) NULL AFTER `weight_grams`', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'barcode') = 0, 'ALTER TABLE `product_variants` ADD COLUMN `barcode` VARCHAR(100) NULL AFTER `sku`', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'sort_order') = 0, 'ALTER TABLE `product_variants` ADD COLUMN `sort_order` INT NOT NULL DEFAULT 0 AFTER `is_active`', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'combination_key') = 0, 'ALTER TABLE `product_variants` ADD COLUMN `combination_key` VARCHAR(255) NULL AFTER `attributes_json`', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'created_at') = 0, 'ALTER TABLE `product_variants` ADD COLUMN `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'updated_at') = 0, 'ALTER TABLE `product_variants` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3. Unique constraints & indexes on product_variants
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND INDEX_NAME = 'uq_pv_product_combination') = 0,
  'ALTER TABLE `product_variants` ADD UNIQUE KEY `uq_pv_product_combination` (`product_id`, `combination_key`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'sku' AND NON_UNIQUE = 0) = 0,
  'ALTER TABLE `product_variants` ADD UNIQUE KEY `uq_pv_sku` (`sku`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4. Normalized Variant Attribute Tables
CREATE TABLE IF NOT EXISTS `product_variant_attributes` (
  `id` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `product_id` BIGINT NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `display_order` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_pva_product_name` (`product_id`, `name`),
  INDEX `idx_pva_product` (`product_id`),
  CONSTRAINT `fk_pva_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS `product_variant_attribute_values` (
  `id` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `attribute_id` BIGINT NOT NULL,
  `value_label` VARCHAR(120) NOT NULL,
  `display_order` INT NOT NULL DEFAULT 0,
  UNIQUE KEY `uq_pvav_attr_val` (`attribute_id`, `value_label`),
  INDEX `idx_pvav_attr` (`attribute_id`),
  CONSTRAINT `fk_pvav_attr` FOREIGN KEY (`attribute_id`) REFERENCES `product_variant_attributes` (`id`) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS `product_variant_attribute_selections` (
  `variant_id` BIGINT NOT NULL,
  `attribute_id` BIGINT NOT NULL,
  `value_id` BIGINT NOT NULL,
  PRIMARY KEY (`variant_id`, `attribute_id`),
  INDEX `idx_pvas_value` (`value_id`),
  CONSTRAINT `fk_pvas_variant` FOREIGN KEY (`variant_id`) REFERENCES `product_variants` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pvas_attr` FOREIGN KEY (`attribute_id`) REFERENCES `product_variant_attributes` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pvas_val` FOREIGN KEY (`value_id`) REFERENCES `product_variant_attribute_values` (`id`) ON DELETE CASCADE
);

-- 5. order_items historical variant snapshot columns
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'variant_name') = 0, 'ALTER TABLE `order_items` ADD COLUMN `variant_name` VARCHAR(255) NULL AFTER `variant_id`', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'variant_attributes_json') = 0, 'ALTER TABLE `order_items` ADD COLUMN `variant_attributes_json` TEXT NULL AFTER `variant_name`', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'mrp_snapshot') = 0, 'ALTER TABLE `order_items` ADD COLUMN `mrp_snapshot` DECIMAL(10,2) NULL AFTER `unit_price`', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 6. Preserve existing variant products by flagging has_variants = 1 where variants already exist
UPDATE `products` p
SET p.`has_variants` = 1
WHERE EXISTS (SELECT 1 FROM `product_variants` pv WHERE pv.`product_id` = p.`id`);
