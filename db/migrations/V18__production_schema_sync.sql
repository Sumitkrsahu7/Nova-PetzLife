-- ============================================================================
-- V18__production_schema_sync.sql
-- Safe, idempotent, non-destructive production schema synchronization for
-- Nova PetzLife Next.js Backend (MySQL 8.0+).
--
-- Privileges required: Standard table DDL (ALTER, CREATE, INDEX) only.
-- Does NOT require CREATE ROUTINE / SUPER / TRIGGER privileges.
-- Guarantees:
--   1. Preserves all existing customer, order, coupon, payment, and catalog rows.
--   2. Never drops, truncates, or recreates existing tables.
--   3. Safe to execute multiple times (checks INFORMATION_SCHEMA before DDL).
-- ============================================================================

-- 1. coupons.category_id
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'coupons' AND COLUMN_NAME = 'category_id') = 0,
  'ALTER TABLE `coupons` ADD COLUMN `category_id` BIGINT NULL AFTER `max_discount_amount`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2. coupons.first_order_only
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'coupons' AND COLUMN_NAME = 'first_order_only') = 0,
  'ALTER TABLE `coupons` ADD COLUMN `first_order_only` TINYINT(1) NOT NULL DEFAULT 0 AFTER `per_customer_usage_limit`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3. coupons index on category_id
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'coupons' AND INDEX_NAME = 'idx_coupons_category_id') = 0,
  'ALTER TABLE `coupons` ADD INDEX `idx_coupons_category_id` (`category_id`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4. orders missing columns (COD, UPI, Welcome, Quantity, GST, Cancellation)
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'cancelled_at') = 0, 'ALTER TABLE `orders` ADD COLUMN `cancelled_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'cancelled_by') = 0, 'ALTER TABLE `orders` ADD COLUMN `cancelled_by` VARCHAR(100) NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'cod_fee') = 0, 'ALTER TABLE `orders` ADD COLUMN `cod_fee` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'quantity_discount_amount') = 0, 'ALTER TABLE `orders` ADD COLUMN `quantity_discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'welcome_discount_amount') = 0, 'ALTER TABLE `orders` ADD COLUMN `welcome_discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'upi_discount_amount') = 0, 'ALTER TABLE `orders` ADD COLUMN `upi_discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'total_cgst') = 0, 'ALTER TABLE `orders` ADD COLUMN `total_cgst` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'total_sgst') = 0, 'ALTER TABLE `orders` ADD COLUMN `total_sgst` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'total_igst') = 0, 'ALTER TABLE `orders` ADD COLUMN `total_igst` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'place_of_supply') = 0, 'ALTER TABLE `orders` ADD COLUMN `place_of_supply` VARCHAR(100) NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 5. order_items per-item GST breakdown
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'taxable_amount') = 0, 'ALTER TABLE `order_items` ADD COLUMN `taxable_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'cgst_rate') = 0, 'ALTER TABLE `order_items` ADD COLUMN `cgst_rate` DECIMAL(5,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'sgst_rate') = 0, 'ALTER TABLE `order_items` ADD COLUMN `sgst_rate` DECIMAL(5,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'igst_rate') = 0, 'ALTER TABLE `order_items` ADD COLUMN `igst_rate` DECIMAL(5,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'cgst_amount') = 0, 'ALTER TABLE `order_items` ADD COLUMN `cgst_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'sgst_amount') = 0, 'ALTER TABLE `order_items` ADD COLUMN `sgst_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'igst_amount') = 0, 'ALTER TABLE `order_items` ADD COLUMN `igst_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 6. invoices missing columns
SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invoices' AND COLUMN_NAME = 'document_type') = 0, "ALTER TABLE `invoices` ADD COLUMN `document_type` VARCHAR(30) NOT NULL DEFAULT 'ORDER_RECEIPT'", 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invoices' AND COLUMN_NAME = 'discount_amount') = 0, 'ALTER TABLE `invoices` ADD COLUMN `discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 7. daily_offers (table + coupon_id & offer fields)
CREATE TABLE IF NOT EXISTS `daily_offers` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `title` VARCHAR(150) NOT NULL,
  `description` VARCHAR(500) NOT NULL,
  `badge_text` VARCHAR(60) NULL DEFAULT 'Offer of the Day',
  `coupon_code` VARCHAR(50) NULL,
  `coupon_id` BIGINT NULL,
  `discount_type` VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE',
  `discount_value` DECIMAL(12,2) NOT NULL DEFAULT 10.00,
  `min_purchase_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `max_discount_amount` DECIMAL(12,2) NULL,
  `applicable_category_slugs` TEXT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `valid_from` DATETIME NULL,
  `expires_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_daily_offers_coupon_id` (`coupon_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND COLUMN_NAME = 'badge_text') = 0, "ALTER TABLE `daily_offers` ADD COLUMN `badge_text` VARCHAR(60) NULL DEFAULT 'Offer of the Day'", 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND COLUMN_NAME = 'coupon_code') = 0, 'ALTER TABLE `daily_offers` ADD COLUMN `coupon_code` VARCHAR(50) NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND COLUMN_NAME = 'coupon_id') = 0, 'ALTER TABLE `daily_offers` ADD COLUMN `coupon_id` BIGINT NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND COLUMN_NAME = 'discount_type') = 0, "ALTER TABLE `daily_offers` ADD COLUMN `discount_type` VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE'", 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND COLUMN_NAME = 'discount_value') = 0, 'ALTER TABLE `daily_offers` ADD COLUMN `discount_value` DECIMAL(12,2) NOT NULL DEFAULT 10.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND COLUMN_NAME = 'min_purchase_amount') = 0, 'ALTER TABLE `daily_offers` ADD COLUMN `min_purchase_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND COLUMN_NAME = 'max_discount_amount') = 0, 'ALTER TABLE `daily_offers` ADD COLUMN `max_discount_amount` DECIMAL(12,2) NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND COLUMN_NAME = 'applicable_category_slugs') = 0, 'ALTER TABLE `daily_offers` ADD COLUMN `applicable_category_slugs` TEXT NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND COLUMN_NAME = 'valid_from') = 0, 'ALTER TABLE `daily_offers` ADD COLUMN `valid_from` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND COLUMN_NAME = 'expires_at') = 0, 'ALTER TABLE `daily_offers` ADD COLUMN `expires_at` DATETIME NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'daily_offers' AND INDEX_NAME = 'idx_daily_offers_coupon_id') = 0, 'ALTER TABLE `daily_offers` ADD INDEX `idx_daily_offers_coupon_id` (`coupon_id`)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 8. Supporting feature tables (non-destructive IF NOT EXISTS)
CREATE TABLE IF NOT EXISTS `welcome_offer_config` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `is_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `offer_mode` VARCHAR(30) NOT NULL DEFAULT 'DIRECT_PERCENTAGE',
  `discount_percentage` DECIMAL(5,2) NOT NULL DEFAULT 10.00,
  `coupon_code` VARCHAR(50) NULL,
  `min_purchase_amount` DECIMAL(12,2) NOT NULL DEFAULT 499.00,
  `max_discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 300.00,
  `title` VARCHAR(150) NOT NULL DEFAULT 'Welcome to Nova PetzLife!',
  `description` VARCHAR(500) NOT NULL DEFAULT 'Enjoy a welcome discount on your very first order.',
  `valid_from` DATETIME NULL,
  `valid_until` DATETIME NULL,
  `updated_at` DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `welcome_offer_redemptions` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `customer_id` BIGINT NOT NULL,
  `user_id` BIGINT NULL,
  `normalized_email` VARCHAR(150) NULL,
  `normalized_phone` VARCHAR(20) NULL,
  `order_id` BIGINT NULL,
  `coupon_code_used` VARCHAR(50) NULL,
  `discount_applied` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `redeemed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_wor_customer_id` (`customer_id`),
  KEY `idx_wor_user_id` (`user_id`),
  KEY `idx_wor_order_id` (`order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payment_pricing_configs` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `cod_charge_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `cod_charge_type` VARCHAR(20) NOT NULL DEFAULT 'FIXED',
  `cod_fixed_fee` DECIMAL(12,2) NOT NULL DEFAULT 30.00,
  `cod_percentage_fee` DECIMAL(5,2) NOT NULL DEFAULT 2.00,
  `cod_min_fee` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `cod_max_fee` DECIMAL(12,2) NOT NULL DEFAULT 150.00,
  `cod_free_above_amount` DECIMAL(12,2) NULL,
  `cod_label` VARCHAR(120) NOT NULL DEFAULT 'Cash on Delivery Handling Fee',
  `updated_at` DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `quantity_discount_rules` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(150) NOT NULL,
  `description` VARCHAR(400) NULL,
  `min_quantity` INT NOT NULL,
  `discount_type` VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE',
  `discount_value` DECIMAL(12,2) NOT NULL,
  `min_order_value` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `max_discount_amount` DECIMAL(12,2) NULL,
  `eligible_product_ids` TEXT NULL,
  `eligible_category_slugs` TEXT NULL,
  `excluded_product_ids` TEXT NULL,
  `excluded_category_slugs` TEXT NULL,
  `is_stackable` TINYINT(1) NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `priority` INT NOT NULL DEFAULT 0,
  `start_date` DATETIME NULL,
  `end_date` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `customer_marketing_consents` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `customer_id` BIGINT NOT NULL,
  `whatsapp_opt_in` TINYINT(1) NOT NULL DEFAULT 0,
  `whatsapp_phone` VARCHAR(20) NULL,
  `whatsapp_consented_at` DATETIME NULL,
  `whatsapp_withdrawn_at` DATETIME NULL,
  `consent_source` VARCHAR(60) NULL,
  `consent_ip` VARCHAR(64) NULL,
  `push_opt_in` TINYINT(1) NOT NULL DEFAULT 0,
  `push_consented_at` DATETIME NULL,
  `updated_at` DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_cmc_customer_id` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `email_otp_verifications` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `email` VARCHAR(255) NOT NULL,
  `purpose` VARCHAR(40) NOT NULL,
  `otp_hash` VARCHAR(64) NOT NULL,
  `attempts` INT NOT NULL DEFAULT 0,
  `is_used` TINYINT(1) NOT NULL DEFAULT 0,
  `expires_at` DATETIME NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_email_purpose` (`email`, `purpose`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mobile_otp_verifications` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `phone` VARCHAR(15) NOT NULL,
  `purpose` VARCHAR(40) NOT NULL,
  `otp_hash` VARCHAR(64) NOT NULL,
  `attempts` INT NOT NULL DEFAULT 0,
  `is_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `is_used` TINYINT(1) NOT NULL DEFAULT 0,
  `resend_available_at` DATETIME NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_mob_phone_purpose` (`phone`, `purpose`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `session_activity` (
  `token_hash` VARCHAR(64) NOT NULL,
  `user_id` BIGINT NOT NULL,
  `portal` VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER',
  `remember_me` TINYINT(1) NOT NULL DEFAULT 0,
  `last_active_at` DATETIME NOT NULL,
  `expires_at` DATETIME NOT NULL,
  PRIMARY KEY (`token_hash`),
  KEY `idx_sa_user_portal` (`user_id`, `portal`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- ROLLBACK GUIDANCE (manual only — do NOT run unless reverting V18):
--   ALTER TABLE coupons DROP INDEX idx_coupons_category_id, DROP COLUMN category_id, DROP COLUMN first_order_only;
--   ALTER TABLE orders DROP COLUMN upi_discount_amount, DROP COLUMN total_cgst, DROP COLUMN total_sgst, DROP COLUMN total_igst, DROP COLUMN place_of_supply;
--   ALTER TABLE order_items DROP COLUMN cgst_amount, DROP COLUMN sgst_amount, DROP COLUMN igst_amount;
--   ALTER TABLE daily_offers DROP INDEX idx_daily_offers_coupon_id, DROP COLUMN coupon_id;
-- ============================================================================
