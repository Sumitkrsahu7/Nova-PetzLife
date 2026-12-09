export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export interface DeliverySettingsInput {
  deliveryCharge: number;
  freeDeliveryThreshold: number;
  minOrderValue: number;
  prepTimeMinutes: number;
  isDeliveryEnabled: boolean;
}

export function evaluateDeliveryEligibility(
  distanceKm: number,
  maxRadiusKm: number,
  orderSubtotal: number,
  settings: DeliverySettingsInput
) {
  if (!settings.isDeliveryEnabled) {
    return {
      eligible: false,
      distanceKm,
      maxRadiusKm,
      deliveryCharge: 0,
      freeDeliveryThreshold: settings.freeDeliveryThreshold,
      minOrderValue: settings.minOrderValue,
      prepTimeMinutes: settings.prepTimeMinutes,
      message: "Delivery is currently disabled",
    };
  }

  if (distanceKm > maxRadiusKm) {
    return {
      eligible: false,
      distanceKm,
      maxRadiusKm,
      deliveryCharge: 0,
      freeDeliveryThreshold: settings.freeDeliveryThreshold,
      minOrderValue: settings.minOrderValue,
      prepTimeMinutes: settings.prepTimeMinutes,
      message: `Address is ${distanceKm} km away, outside our ${maxRadiusKm} km delivery radius`,
    };
  }

  if (orderSubtotal > 0 && orderSubtotal < settings.minOrderValue) {
    return {
      eligible: false,
      distanceKm,
      maxRadiusKm,
      deliveryCharge: settings.deliveryCharge,
      freeDeliveryThreshold: settings.freeDeliveryThreshold,
      minOrderValue: settings.minOrderValue,
      prepTimeMinutes: settings.prepTimeMinutes,
      message: `Minimum order value for delivery is ₹${settings.minOrderValue}`,
    };
  }

  const isFree =
    settings.freeDeliveryThreshold > 0 &&
    orderSubtotal >= settings.freeDeliveryThreshold;

  return {
    eligible: true,
    distanceKm,
    maxRadiusKm,
    deliveryCharge: isFree ? 0 : settings.deliveryCharge,
    freeDeliveryThreshold: settings.freeDeliveryThreshold,
    minOrderValue: settings.minOrderValue,
    prepTimeMinutes: settings.prepTimeMinutes,
    message: isFree
      ? "Eligible for FREE local delivery"
      : `Eligible for local delivery (₹${settings.deliveryCharge} delivery charge)`,
  };
}
