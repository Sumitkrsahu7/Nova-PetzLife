-- Enable default COD handling fee (+30.00) out of the box so live Checkout reflects COD vs UPI pricing
UPDATE payment_pricing_configs
SET cod_charge_enabled = TRUE
WHERE id = 1;
