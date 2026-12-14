-- =============================================================================
-- NOVA PETZLIFE — Clean Fresh-Install Baseline System Data (NO Demo Data)
-- =============================================================================
-- Contains ONLY required system roles, permissions, Kerala store location,
-- delivery settings/slots, and website settings.
-- Does NOT create demo users, demo products, demo orders, or demo coupons.
-- =============================================================================

-- 1. Roles
INSERT IGNORE INTO roles (name, description) VALUES
('ROLE_SUPER_ADMIN', 'Super Administrator / Shop Owner with full system access'),
('ROLE_STAFF_ADMIN', 'Staff Administrator with restricted operational access'),
('ROLE_CUSTOMER', 'Standard customer account');

-- 2. Permissions (Core + Granular)
INSERT IGNORE INTO permissions (name, description) VALUES
('MANAGE_PRODUCTS', 'Create, update, and manage products and variants'),
('MANAGE_CATEGORIES', 'Create, update, and reorder categories'),
('MANAGE_BRANDS', 'Manage brand catalog'),
('MANAGE_INVENTORY', 'Manage stock, batches, and adjustments'),
('MANAGE_ORDERS', 'Process and update orders and dispatch tasks'),
('MANAGE_DELIVERY', 'Configure shop coordinates and delivery radius/slots'),
('MANAGE_RETURNS', 'Review and process return and refund requests'),
('MANAGE_PRICING', 'Update prices, margins, and discounts'),
('MANAGE_TAX', 'Configure Indian GST rates and HSN codes'),
('VIEW_ANALYTICS', 'Access sales and financial analytics'),
('ORDER_VIEW', 'View orders, order items, customer details and tracking history'),
('ORDER_EDIT', 'Update order packing/dispatch status, manage items and cancellations'),
('PRODUCT_VIEW', 'View product catalog, pricing, categories and inventory levels'),
('PRODUCT_CREATE', 'Create new products, variants, and attribute sets'),
('PRODUCT_EDIT', 'Edit product details, pricing, stock, images and category mappings'),
('INVENTORY_VIEW', 'View current stock levels, batches, and transaction histories'),
('INVENTORY_EDIT', 'Adjust inventory stock counts, receive batches, and manage low-stock thresholds'),
('CUSTOMER_SUPPORT_VIEW', 'View customer support inquiries, messages, and complaint tickets'),
('CUSTOMER_SUPPORT_EDIT', 'Reply to customer inquiries, resolve support tickets, and update status'),
('STORE_SETTINGS_EDIT', 'Update official store location coordinates, delivery radius, and delivery windows'),
('STAFF_MANAGE', 'Create staff admin accounts, assign granular permissions, and reset credentials');

-- 3. Role-Permission Mappings
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p WHERE r.name = 'ROLE_SUPER_ADMIN';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'ROLE_STAFF_ADMIN'
  AND p.name IN (
    'MANAGE_PRODUCTS', 'MANAGE_INVENTORY', 'MANAGE_ORDERS',
    'ORDER_VIEW', 'ORDER_EDIT', 'PRODUCT_VIEW', 'INVENTORY_VIEW',
    'CUSTOMER_SUPPORT_VIEW', 'CUSTOMER_SUPPORT_EDIT'
  );

-- 4. Confirmed Supplier Store Location (Kerala)
INSERT IGNORE INTO shop_location (
    shop_name, address_line, city, state, country, pin_code,
    latitude, longitude, delivery_radius_km, is_verified
) VALUES (
    'NOVA PETZLIFE',
    'Petzlife, Kuravankonam Junction, Kuravankonam Ambalamukku Road',
    'Thiruvananthapuram',
    'Kerala',
    'India',
    '695003',
    8.5284480,
    76.9532680,
    20.00,
    FALSE
);

-- 5. Default Delivery Settings & Slots
INSERT IGNORE INTO delivery_settings (
    delivery_charge, free_delivery_threshold, min_order_value, prep_time_minutes, is_delivery_enabled
) VALUES (50.00, 500.00, 100.00, 60, TRUE);

INSERT IGNORE INTO delivery_slots (slot_name, start_time, end_time, max_capacity, is_active) VALUES
('Morning Slot (09:00 AM - 01:00 PM)', '09:00:00', '13:00:00', 15, TRUE),
('Afternoon Slot (01:00 PM - 05:00 PM)', '13:00:00', '17:00:00', 15, TRUE),
('Evening Slot (05:00 PM - 08:30 PM)', '17:00:00', '20:30:00', 15, TRUE);

-- 6. Website Settings
INSERT IGNORE INTO website_settings (setting_key, setting_value, description) VALUES
('business_whatsapp_number', '+919876543200', 'Official customer support WhatsApp click-to-chat number'),
('store_contact_phone', '+919876543200', 'Official customer support phone number'),
('store_contact_email', 'support@novapetzlife.com', 'Official customer support email'),
('delivery_radius_km', '20.00', 'Maximum allowable straight-line delivery radius in kilometers'),
('supplier_state', 'Kerala', 'Primary supplier dispatch state for GST place of supply');
