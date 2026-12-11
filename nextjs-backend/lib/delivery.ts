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

export const DEFAULT_STORE_TIMEZONE =
  process.env.STORE_TIMEZONE || "Asia/Kolkata";
export const DEFAULT_PREP_BUFFER_MINUTES = Number(
  process.env.DELIVERY_PREP_BUFFER_MINUTES || 120
);

export function getStoreTimeContext(
  nowDate: Date = new Date(),
  timeZone: string = DEFAULT_STORE_TIMEZONE
): {
  todayDate: string;
  tomorrowDate: string;
  nowMinutes: number;
  timeZone: string;
} {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(nowDate);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value || "00";
  const y = Number(get("year"));
  const m = Number(get("month"));
  const d = Number(get("day"));
  const hh = Number(get("hour")) % 24;
  const mm = Number(get("minute"));

  const todayDate = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const tomorrowUtc = new Date(Date.UTC(y, m - 1, d + 1));
  const tomorrowDate = tomorrowUtc.toISOString().slice(0, 10);

  return {
    todayDate,
    tomorrowDate,
    nowMinutes: hh * 60 + mm,
    timeZone,
  };
}

export function parseTimeToMinutes(timeStr: string): number {
  const s = String(timeStr || "").trim().toUpperCase();
  const ampm = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/);
  if (ampm) {
    let h = Number(ampm[1]) % 12;
    if (ampm[3] === "PM") h += 12;
    return h * 60 + Number(ampm[2]);
  }
  const hms = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hms) {
    return Number(hms[1]) * 60 + Number(hms[2]);
  }
  return 0;
}

export interface DeliverySlotInput {
  id: number;
  slotName: string;
  startTime: string;
  endTime: string;
  maxCapacity: number;
  isActive: boolean;
  availableDays?: string | null;
}

export function evaluateSlotsForDates(
  slots: DeliverySlotInput[],
  bookedCountByKey: Map<string, number>,
  requestedDate?: string | null,
  bufferMinutes: number = DEFAULT_PREP_BUFFER_MINUTES,
  nowDate: Date = new Date()
) {
  const { todayDate, tomorrowDate, nowMinutes, timeZone } =
    getStoreTimeContext(nowDate);
  const earliestAllowedMin = nowMinutes + bufferMinutes;

  const evaluatedToday = slots.map((s) => {
    const startMin = parseTimeToMinutes(s.startTime);
    const endMin = parseTimeToMinutes(s.endTime);
    const bookedToday = bookedCountByKey.get(`${s.slotName}|${todayDate}`) || 0;
    const remToday = Math.max(0, s.maxCapacity - bookedToday);

    let todayOk = s.isActive && remToday > 0;
    let todayReason: string | null = null;
    if (remToday <= 0) {
      todayOk = false;
      todayReason = "Slot capacity full for today";
    } else if (nowMinutes >= endMin) {
      todayOk = false;
      todayReason = "Window has expired for today";
    } else if (endMin < earliestAllowedMin) {
      todayOk = false;
      todayReason = `Requires ~${Math.round((bufferMinutes / 60) * 10) / 10} hours for preparation and delivery`;
    }

    const bookedTomorrow =
      bookedCountByKey.get(`${s.slotName}|${tomorrowDate}`) || 0;
    const remTomorrow = Math.max(0, s.maxCapacity - bookedTomorrow);

    return {
      ...s,
      startMinutes: startMin,
      endMinutes: endMin,
      isAvailableToday: todayOk,
      todayUnavailableReason: todayReason,
      remainingCapacityToday: remToday,
      isAvailableTomorrow: s.isActive && remTomorrow > 0,
      remainingCapacityTomorrow: remTomorrow,
    };
  });

  const hasTodaySlots = evaluatedToday.some((s) => s.isAvailableToday);
  const earliestAvailableDate = hasTodaySlots ? todayDate : tomorrowDate;
  const selectedDate =
    requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) && requestedDate >= todayDate
      ? requestedDate
      : earliestAvailableDate;

  const isSelectedToday = selectedDate === todayDate;
  const finalSlots = evaluatedToday.map((s) => {
    const bookedForSelected =
      bookedCountByKey.get(`${s.slotName}|${selectedDate}`) || 0;
    const remSelected = Math.max(0, s.maxCapacity - bookedForSelected);
    const availableForSelected = isSelectedToday
      ? s.isAvailableToday
      : s.isActive && remSelected > 0;
    const reason = isSelectedToday
      ? s.todayUnavailableReason
      : remSelected <= 0
        ? "Slot capacity full for selected date"
        : null;

    return {
      id: s.id,
      slotName: s.slotName,
      startTime: s.startTime,
      endTime: s.endTime,
      maxCapacity: s.maxCapacity,
      isActive: s.isActive,
      availableDays: s.availableDays ?? null,
      isAvailableToday: s.isAvailableToday,
      isAvailableForSelectedDate: availableForSelected,
      unavailableReason: reason,
      remainingCapacity: remSelected,
      selectedDate,
    };
  });

  const allTodayExpired = !hasTodaySlots;
  let bannerMessage = "";
  if (allTodayExpired) {
    bannerMessage =
      "Today's delivery windows have ended. Your order will be scheduled for tomorrow.";
  } else if (evaluatedToday.some((s) => !s.isAvailableToday)) {
    bannerMessage = `Orders require approximately ${Math.round((bufferMinutes / 60) * 10) / 10} hours for preparation and delivery. Unavailable today slots are disabled.`;
  }

  return {
    slots: finalSlots,
    meta: {
      todayDate,
      tomorrowDate,
      selectedDate,
      earliestAvailableDate,
      hasTodaySlots,
      allTodayExpired,
      bufferMinutes,
      bufferHours: Math.round((bufferMinutes / 60) * 10) / 10,
      timeZone,
      bannerMessage,
    },
  };
}
