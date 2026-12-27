-- =============================================================================
-- NOVA PETZLIFE — Migration V21: Batch Expiry Tracking, FEFO & Staff Alerts
-- Idempotent for MySQL 8.0+
-- =============================================================================

-- 1. Extend inventory with critical threshold & expiry tracking flag
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'critical_stock_threshold') = 0,
  'ALTER TABLE `inventory` ADD COLUMN `critical_stock_threshold` INT NOT NULL DEFAULT 2 AFTER `min_stock_threshold`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory' AND COLUMN_NAME = 'expiry_tracking_enabled') = 0,
  'ALTER TABLE `inventory` ADD COLUMN `expiry_tracking_enabled` TINYINT(1) NOT NULL DEFAULT 0 AFTER `critical_stock_threshold`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2. Extend inventory_batches for FEFO reservation, received date & duplicate prevention
SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_batches' AND COLUMN_NAME = 'received_at') = 0,
  'ALTER TABLE `inventory_batches` ADD COLUMN `received_at` DATE NULL AFTER `mfg_date`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_batches' AND COLUMN_NAME = 'reserved_quantity') = 0,
  'ALTER TABLE `inventory_batches` ADD COLUMN `reserved_quantity` INT NOT NULL DEFAULT 0 AFTER `quantity`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_batches' AND COLUMN_NAME = 'notes') = 0,
  'ALTER TABLE `inventory_batches` ADD COLUMN `notes` VARCHAR(255) NULL AFTER `is_active`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_batches' AND COLUMN_NAME = 'updated_at') = 0,
  'ALTER TABLE `inventory_batches` ADD COLUMN `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `created_at`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_batches' AND COLUMN_NAME = 'variant_key') = 0,
  'ALTER TABLE `inventory_batches` ADD COLUMN `variant_key` BIGINT GENERATED ALWAYS AS (COALESCE(`variant_id`, 0)) VIRTUAL',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_batches' AND INDEX_NAME = 'uk_batch_prod_var_num') = 0,
  'ALTER TABLE `inventory_batches` ADD UNIQUE KEY `uk_batch_prod_var_num` (`product_id`, `variant_key`, `batch_number`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inventory_batches' AND INDEX_NAME = 'idx_batch_expiry_active') = 0,
  'ALTER TABLE `inventory_batches` ADD INDEX `idx_batch_expiry_active` (`is_active`, `expiry_date`, `quantity`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3. FEFO batch allocation ledger per order item (enables exact cancellation/return restoration)
CREATE TABLE IF NOT EXISTS `order_item_batch_allocations` (
  `id` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `order_id` BIGINT NOT NULL,
  `order_item_id` BIGINT NULL,
  `product_id` BIGINT NOT NULL,
  `variant_id` BIGINT NULL,
  `batch_id` BIGINT NOT NULL,
  `quantity` INT NOT NULL,
  `restored_quantity` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_oiba_order` (`order_id`),
  INDEX `idx_oiba_batch` (`batch_id`),
  CONSTRAINT `fk_oiba_order` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_oiba_batch` FOREIGN KEY (`batch_id`) REFERENCES `inventory_batches` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Internal staff inventory notifications (deduplicated per alert condition)
CREATE TABLE IF NOT EXISTS `admin_notifications` (
  `id` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `alert_type` VARCHAR(40) NOT NULL,
  `severity` ENUM('INFO', 'WARNING', 'CRITICAL') NOT NULL DEFAULT 'WARNING',
  `product_id` BIGINT NOT NULL,
  `variant_id` BIGINT NULL,
  `batch_id` BIGINT NULL,
  `inventory_id` BIGINT NULL,
  `title` VARCHAR(180) NOT NULL,
  `message` TEXT NOT NULL,
  `expiry_date` DATE NULL,
  `affected_quantity` INT NOT NULL DEFAULT 0,
  `threshold_days` INT NULL,
  `dedupe_key` VARCHAR(160) NOT NULL,
  `status` ENUM('ACTIVE', 'ACKNOWLEDGED', 'RESOLVED') NOT NULL DEFAULT 'ACTIVE',
  `resolved_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_admin_notif_dedupe` (`dedupe_key`),
  INDEX `idx_admin_notif_status` (`status`, `severity`, `created_at`),
  INDEX `idx_admin_notif_product` (`product_id`, `variant_id`, `batch_id`),
  CONSTRAINT `fk_an_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Per-user read and acknowledgement tracking (independent per staff member)
CREATE TABLE IF NOT EXISTS `admin_notification_reads` (
  `notification_id` BIGINT NOT NULL,
  `user_id` BIGINT NOT NULL,
  `read_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `acknowledged_at` DATETIME NULL,
  PRIMARY KEY (`notification_id`, `user_id`),
  INDEX `idx_anr_user` (`user_id`, `read_at`),
  CONSTRAINT `fk_anr_notif` FOREIGN KEY (`notification_id`) REFERENCES `admin_notifications` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_anr_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Configurable alert thresholds & email recipient settings (singleton id = 1)
CREATE TABLE IF NOT EXISTS `inventory_alert_settings` (
  `id` TINYINT NOT NULL PRIMARY KEY,
  `expiry_thresholds_json` VARCHAR(120) NOT NULL DEFAULT '[90,60,30,7,0]',
  `email_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `recipient_roles_json` VARCHAR(255) NOT NULL DEFAULT '["ROLE_SUPER_ADMIN","ROLE_STAFF_ADMIN"]',
  `recipient_emails_json` TEXT NULL,
  `daily_digest_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `last_run_at` DATETIME NULL,
  `last_run_status` VARCHAR(40) NULL,
  `last_run_summary` VARCHAR(500) NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `inventory_alert_settings`
  (`id`, `expiry_thresholds_json`, `email_enabled`, `recipient_roles_json`, `daily_digest_enabled`)
VALUES
  (1, '[90,60,30,7,0]', 0, '["ROLE_SUPER_ADMIN","ROLE_STAFF_ADMIN"]', 1);

-- 7. Scheduled / manual alert execution history & email delivery audit
CREATE TABLE IF NOT EXISTS `inventory_alert_runs` (
  `id` BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `trigger_source` ENUM('SCHEDULED', 'MANUAL', 'DASHBOARD') NOT NULL DEFAULT 'MANUAL',
  `triggered_by` VARCHAR(150) NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'RUNNING',
  `alerts_created` INT NOT NULL DEFAULT 0,
  `alerts_resolved` INT NOT NULL DEFAULT 0,
  `emails_sent` INT NOT NULL DEFAULT 0,
  `email_error` VARCHAR(500) NULL,
  `started_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `finished_at` DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
