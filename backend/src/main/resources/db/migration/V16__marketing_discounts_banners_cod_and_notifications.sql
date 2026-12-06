-- =============================================================================
-- NOVA PETZLIFE — Flyway Migration V16:
-- 1. First-Time Welcome Discount System
-- 2. Customer WhatsApp Marketing Consent & Pet Push Subscriptions
-- 3. Daily Offer (Animated Dog Character)
-- 4. Dynamic Quantity-Based Product Discount Rules
-- 5. COD vs UPI Payment Pricing Configuration & Order Fee Columns
-- 6. Dynamic Hero Banners Management
-- =============================================================================

-- 1. Welcome Offer Configuration
CREATE TABLE IF NOT EXISTS welcome_offer_config (
    id BIGINT PRIMARY KEY,
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    offer_mode VARCHAR(30) NOT NULL DEFAULT 'DIRECT_PERCENTAGE', -- DIRECT_PERCENTAGE or COUPON
    discount_percentage DECIMAL(5,2) NOT NULL DEFAULT 10.00,
    coupon_code VARCHAR(50),
    min_purchase_amount DECIMAL(12,2) NOT NULL DEFAULT 499.00,
    max_discount_amount DECIMAL(12,2) NOT NULL DEFAULT 300.00,
    title VARCHAR(150) NOT NULL DEFAULT 'Welcome to Nova PetzLife!',
    description VARCHAR(500) NOT NULL DEFAULT 'Enjoy a welcome discount on your very first order.',
    valid_from DATETIME NULL,
    valid_until DATETIME NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO welcome_offer_config (
    id, is_enabled, offer_mode, discount_percentage, coupon_code,
    min_purchase_amount, max_discount_amount, title, description
) VALUES (
    1, FALSE, 'DIRECT_PERCENTAGE', 10.00, 'WELCOME10',
    499.00, 300.00, 'Welcome to Nova PetzLife!',
    'Get 10% off on your first order (min purchase ₹499, max discount ₹300).'
);

-- Welcome Offer Redemptions (Anti-abuse: unique per customer, user, normalized email/phone indexed)
CREATE TABLE IF NOT EXISTS welcome_offer_redemptions (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id BIGINT NOT NULL UNIQUE,
    user_id BIGINT NULL UNIQUE,
    normalized_email VARCHAR(150),
    normalized_phone VARCHAR(20),
    order_id BIGINT NULL,
    coupon_code_used VARCHAR(50),
    discount_applied DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    redeemed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_welcome_redemption_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
    CONSTRAINT fk_welcome_redemption_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_welcome_redemption_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE INDEX idx_welcome_redemption_email ON welcome_offer_redemptions(normalized_email);
CREATE INDEX idx_welcome_redemption_phone ON welcome_offer_redemptions(normalized_phone);

-- 2. Customer Marketing Consents (WhatsApp & Push)
CREATE TABLE IF NOT EXISTS customer_marketing_consents (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id BIGINT NOT NULL UNIQUE,
    whatsapp_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
    whatsapp_phone VARCHAR(20),
    whatsapp_consented_at DATETIME NULL,
    whatsapp_withdrawn_at DATETIME NULL,
    consent_source VARCHAR(60),
    consent_ip VARCHAR(64),
    push_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
    push_consented_at DATETIME NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_marketing_consent_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Push Notification Subscriptions
CREATE TABLE IF NOT EXISTS push_subscriptions (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    customer_id BIGINT NOT NULL,
    endpoint VARCHAR(500) NOT NULL,
    endpoint_hash VARCHAR(64) NOT NULL UNIQUE,
    p256dh_key VARCHAR(255),
    auth_key VARCHAR(255),
    user_agent VARCHAR(255),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_used_at DATETIME NULL,
    expires_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_push_sub_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE INDEX idx_push_sub_customer_active ON push_subscriptions(customer_id, is_active);

-- Marketing Campaigns Log (WhatsApp & Pet-Based Push)
CREATE TABLE IF NOT EXISTS marketing_campaigns (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(180) NOT NULL,
    channel VARCHAR(30) NOT NULL, -- WHATSAPP, PUSH, BOTH
    target_pet_type VARCHAR(50),
    target_category_slug VARCHAR(120),
    message_template TEXT NOT NULL,
    target_count INT NOT NULL DEFAULT 0,
    sent_count INT NOT NULL DEFAULT 0,
    failed_count INT NOT NULL DEFAULT 0,
    status VARCHAR(30) NOT NULL DEFAULT 'COMPLETED',
    created_by VARCHAR(150),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. Daily Offers (Offer of the Day Dog Character)
CREATE TABLE IF NOT EXISTS daily_offers (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(150) NOT NULL,
    description VARCHAR(500) NOT NULL,
    badge_text VARCHAR(60) DEFAULT 'Offer of the Day',
    coupon_code VARCHAR(50),
    discount_type VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE', -- PERCENTAGE or FIXED
    discount_value DECIMAL(12,2) NOT NULL DEFAULT 10.00,
    min_purchase_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    max_discount_amount DECIMAL(12,2) NULL,
    applicable_category_slugs TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    valid_from DATETIME NULL,
    expires_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO daily_offers (
    id, title, description, badge_text, coupon_code, discount_type, discount_value,
    min_purchase_amount, max_discount_amount, applicable_category_slugs, is_active
) VALUES (
    1,
    'Paw-some Daily Deal: 12% Off Nutrition!',
    'Treat your furry friend to premium dog & cat food with 12% off today.',
    'Offer of the Day',
    'PAWDAY12',
    'PERCENTAGE',
    12.00,
    599.00,
    250.00,
    'dog-food,cat-food',
    TRUE
);

-- 4. Quantity-Based Product Discount Rules
CREATE TABLE IF NOT EXISTS quantity_discount_rules (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    description VARCHAR(400),
    min_quantity INT NOT NULL,
    discount_type VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE', -- PERCENTAGE or FIXED
    discount_value DECIMAL(12,2) NOT NULL,
    min_order_value DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    max_discount_amount DECIMAL(12,2) NULL,
    eligible_product_ids TEXT,
    eligible_category_slugs TEXT,
    excluded_product_ids TEXT,
    excluded_category_slugs TEXT,
    is_stackable BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    priority INT NOT NULL DEFAULT 0,
    start_date DATETIME NULL,
    end_date DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO quantity_discount_rules (
    id, name, description, min_quantity, discount_type, discount_value, min_order_value, is_stackable, is_active, priority
) VALUES
(1, 'Single Item Saver (1+)', '10% off when buying 1 or more eligible products', 1, 'PERCENTAGE', 10.00, 0.00, FALSE, FALSE, 1),
(2, 'Bundle Saver (3+)', '15% off when buying 3 or more eligible products', 3, 'PERCENTAGE', 15.00, 0.00, FALSE, FALSE, 2),
(3, 'Mega Pack Saver (5+)', '20% off when buying 5 or more eligible products', 5, 'PERCENTAGE', 20.00, 0.00, FALSE, FALSE, 3);

-- 5. COD vs UPI Payment Pricing Configuration
CREATE TABLE IF NOT EXISTS payment_pricing_configs (
    id BIGINT PRIMARY KEY,
    cod_charge_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    cod_charge_type VARCHAR(20) NOT NULL DEFAULT 'FIXED', -- FIXED or PERCENTAGE
    cod_fixed_fee DECIMAL(12,2) NOT NULL DEFAULT 30.00,
    cod_percentage_fee DECIMAL(5,2) NOT NULL DEFAULT 2.00,
    cod_min_fee DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    cod_max_fee DECIMAL(12,2) NOT NULL DEFAULT 150.00,
    cod_free_above_amount DECIMAL(12,2) NULL,
    cod_label VARCHAR(120) NOT NULL DEFAULT 'Cash on Delivery Handling Fee',
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO payment_pricing_configs (
    id, cod_charge_enabled, cod_charge_type, cod_fixed_fee, cod_percentage_fee,
    cod_min_fee, cod_max_fee, cod_label
) VALUES (
    1, FALSE, 'FIXED', 30.00, 2.00, 0.00, 150.00, 'Cash on Delivery Handling Fee'
);

-- Add transparent fee/discount breakdown columns to orders
ALTER TABLE orders ADD COLUMN cod_fee DECIMAL(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE orders ADD COLUMN quantity_discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE orders ADD COLUMN welcome_discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00;

-- 6. Dynamic Hero Banners
CREATE TABLE IF NOT EXISTS hero_banners (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(150) NOT NULL,
    subtitle VARCHAR(150),
    description VARCHAR(500),
    image_url VARCHAR(500) NOT NULL,
    mobile_image_url VARCHAR(500),
    cta_text VARCHAR(80) NOT NULL DEFAULT 'Shop now',
    cta_destination VARCHAR(255) NOT NULL DEFAULT '/shop',
    secondary_cta_text VARCHAR(80),
    secondary_cta_destination VARCHAR(255),
    theme_key VARCHAR(40) NOT NULL DEFAULT 'slide-main',
    display_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO hero_banners (
    id, title, subtitle, description, image_url, mobile_image_url,
    cta_text, cta_destination, secondary_cta_text, secondary_cta_destination,
    theme_key, display_order, is_active
) VALUES
(1, 'Happy pets,', 'happy life', 'Food, toys, treats, and care essentials for every kind of companion in Thiruvananthapuram.',
 'assets/images/shop/hero-dog.jpg', 'assets/images/shop/hero-dog-portrait.jpg',
 'Shop all', '/shop?view=all', 'Shop by species', '#shop-categories', 'slide-main', 1, TRUE),
(2, 'New arrivals', 'for dogs', 'Kibble, treats & gear they''ll love.',
 'assets/images/shop/promo-dog.jpg', 'assets/images/shop/promo-dog.jpg',
 'Shop Dogs', '/shop?department=dog-food', NULL, NULL, 'promo-dogs', 2, TRUE),
(3, 'Cozy picks', 'for cats', 'Nutrition, litter & care for purr-fect days.',
 'assets/images/shop/promo-cat.jpg', 'assets/images/shop/promo-cat.jpg',
 'Shop Cats', '/shop?department=cat-food', NULL, NULL, 'promo-cats', 3, TRUE);
