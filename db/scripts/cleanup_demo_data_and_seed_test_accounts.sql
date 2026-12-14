-- =============================================================================
-- NOVA PETZLIFE — Reviewable Demo Data Cleanup Script (DO NOT AUTO-RUN)
-- =============================================================================
-- SAFETY CHECKLIST BEFORE EXECUTING ON RENDER TEST DATABASE:
--   1. Take a full backup first:
--      mysqldump --single-transaction --routines --triggers -h <HOST> -u <USER> -p <DB_NAME> > backup_before_cleanup.sql
--   2. Run ONLY the PREVIEW queries in Section 1 first to verify no genuine
--      customer accounts, orders, or payments exist.
--   3. If any genuine customer records exist, STOP and do NOT run Section 2.
--   4. After Section 2 completes, run `nextjs-backend/scripts/seed-test-accounts.ts`
--      with ENABLE_TEST_ACCOUNTS=true (never store plaintext passwords in SQL).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- SECTION 1: READ-ONLY PREVIEW (Run this first!)
-- -----------------------------------------------------------------------------
SELECT 'users_total' AS metric, COUNT(*) AS cnt FROM users
UNION ALL
SELECT 'users_non_demo', COUNT(*) FROM users
 WHERE email NOT IN ('test@gmail.com', 'customer@gmail.com', 'staff@novapetzlife.com')
   AND email NOT LIKE '%@example.com'
UNION ALL
SELECT 'orders_total', COUNT(*) FROM orders
UNION ALL
SELECT 'payments_total', COUNT(*) FROM payments
UNION ALL
SELECT 'products_total', COUNT(*) FROM products;

-- -----------------------------------------------------------------------------
-- SECTION 2: DEPENDENCY-AWARE TRANSACTIONAL DEMO CLEANUP
-- Uncomment COMMIT (and remove ROLLBACK) only after reviewing Section 1 output.
-- -----------------------------------------------------------------------------
START TRANSACTION;

-- 2.1 Auth tokens & OAuth identities for demo users
DELETE FROM refresh_tokens
 WHERE user_id IN (
   SELECT id FROM users
    WHERE email = 'staff@novapetzlife.com' OR email LIKE '%@example.com'
 );
DELETE FROM password_reset_tokens
 WHERE user_id IN (
   SELECT id FROM users
    WHERE email = 'staff@novapetzlife.com' OR email LIKE '%@example.com'
 );
DELETE FROM user_oauth_identities
 WHERE user_id IN (
   SELECT id FROM users
    WHERE email = 'staff@novapetzlife.com' OR email LIKE '%@example.com'
 );

-- 2.2 Transactional order/payment/return/invoice children
DELETE FROM refunds;
DELETE FROM return_requests;
DELETE FROM payments;
DELETE FROM invoices;
DELETE FROM order_items;
DELETE FROM orders;

-- 2.3 Carts, reviews, notifications, support tickets, pets, addresses
DELETE FROM cart_items;
DELETE FROM carts;
DELETE FROM reviews;
DELETE FROM notifications;
DELETE FROM support_tickets;
DELETE FROM pet_profiles;
DELETE FROM customer_addresses;
DELETE FROM customers;

-- 2.4 Demo catalog, inventory, promotions, and tax mappings
DELETE FROM product_tax_configurations;
DELETE FROM product_images;
DELETE FROM inventory;
DELETE FROM product_variants;
DELETE FROM products;
DELETE FROM categories;
DELETE FROM brands;
DELETE FROM coupons;
DELETE FROM tax_configurations;

-- 2.5 Remove non-designated demo users (retain test@gmail.com and customer@gmail.com if present)
DELETE FROM user_permissions
 WHERE user_id IN (
   SELECT id FROM users
    WHERE email NOT IN ('test@gmail.com', 'customer@gmail.com')
 );
DELETE FROM user_roles
 WHERE user_id IN (
   SELECT id FROM users
    WHERE email NOT IN ('test@gmail.com', 'customer@gmail.com')
 );
DELETE FROM users
 WHERE email NOT IN ('test@gmail.com', 'customer@gmail.com');

-- Verify remaining counts before committing:
SELECT 'remaining_users' AS metric, COUNT(*) AS cnt FROM users
UNION ALL
SELECT 'remaining_products', COUNT(*) FROM products
UNION ALL
SELECT 'remaining_orders', COUNT(*) FROM orders;

-- SAFETY DEFAULT: Change ROLLBACK to COMMIT only after verifying preview & backup.
ROLLBACK;
