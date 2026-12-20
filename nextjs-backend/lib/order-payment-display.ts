export type PaymentBadgeTone =
  | "paid"
  | "pending"
  | "not_paid"
  | "failed"
  | "refund_required"
  | "refund_processing"
  | "refunded"
  | "cod";

export interface PaymentDisplayInfo {
  label: string;
  shortLabel: string;
  tone: PaymentBadgeTone;
  isRefundRequired: boolean;
  isActionablePending: boolean;
  explanation?: string;
}

export interface OrderPaymentDisplayInput {
  orderStatus: string | null | undefined;
  paymentMethod: string | null | undefined;
  paymentStatus: string | null | undefined;
  gatewayPaymentStatus?: string | null | undefined;
  refundStatus?: string | null | undefined;
}

export function getOrderStatusLabel(status: string | null | undefined): string {
  switch (String(status || "").toUpperCase()) {
    case "PENDING_PAYMENT":
      return "Payment Pending";
    case "CONFIRMED":
      return "Confirmed";
    case "PACKED":
      return "Packed";
    case "DISPATCHED":
    case "OUT_FOR_DELIVERY":
      return "Out for Delivery";
    case "DELIVERED":
      return "Delivered";
    case "CANCELLED":
      return "Cancelled";
    case "REFUNDED":
      return "Refunded";
    default:
      return status ? String(status) : "Unknown";
  }
}

/**
 * Pure, authoritative display mapping separating Order Status from Payment Status.
 * Never mutates DB state or fabricates payment/refund confirmations.
 */
export function resolvePaymentDisplay(
  input: OrderPaymentDisplayInput
): PaymentDisplayInfo {
  const orderStatus = String(input.orderStatus || "").toUpperCase();
  const method = String(input.paymentMethod || "").toUpperCase();
  const payStatus = String(input.paymentStatus || "").toUpperCase();
  const gwStatus = String(input.gatewayPaymentStatus || "").toUpperCase();
  const refStatus = String(input.refundStatus || "").toUpperCase();

  const isOnline = method !== "COD" && method !== "CASH_ON_DELIVERY";
  const isRefundCompleted =
    refStatus === "COMPLETED" ||
    refStatus === "PROCESSED" ||
    payStatus === "REFUNDED";
  const isRefundProcessing =
    refStatus === "INITIATED" ||
    refStatus === "PROCESSING" ||
    refStatus === "PENDING" ||
    payStatus === "REFUND_INITIATED" ||
    payStatus === "REFUND_PROCESSING";
  const isPaid =
    payStatus === "PAID" ||
    payStatus === "CAPTURED" ||
    payStatus === "SIMULATED_PAID" ||
    gwStatus === "CAPTURED" ||
    gwStatus === "SIMULATED_PAID";
  const isFailed =
    payStatus === "FAILED" ||
    gwStatus === "FAILED";

  if (orderStatus === "CANCELLED") {
    if (isRefundCompleted) {
      return {
        label: "Refunded",
        shortLabel: "Refunded",
        tone: "refunded",
        isRefundRequired: false,
        isActionablePending: false,
        explanation: "Payment was refunded after order cancellation.",
      };
    }
    if (isRefundProcessing) {
      return {
        label: "Refund Processing",
        shortLabel: "Refund Processing",
        tone: "refund_processing",
        isRefundRequired: false,
        isActionablePending: false,
        explanation: "Refund has been initiated and is being processed.",
      };
    }
    if (isPaid) {
      return {
        label: "Paid – Refund Required",
        shortLabel: "Refund Required",
        tone: "refund_required",
        isRefundRequired: true,
        isActionablePending: false,
        explanation:
          "Payment was received for this cancelled order. A refund is required.",
      };
    }
    if (isFailed) {
      return {
        label: "Payment Failed",
        shortLabel: "Payment Failed",
        tone: "failed",
        isRefundRequired: false,
        isActionablePending: false,
        explanation: "The online payment attempt failed before cancellation.",
      };
    }
    return {
      label: isOnline ? "Not Paid / Payment Not Completed" : "Not Paid",
      shortLabel: "Not Paid",
      tone: "not_paid",
      isRefundRequired: false,
      isActionablePending: false,
      explanation: isOnline
        ? "Order was cancelled before online payment was completed."
        : "Order was cancelled before delivery payment.",
    };
  }

  // Non-cancelled orders
  if (isRefundCompleted) {
    return {
      label: "Refunded",
      shortLabel: "Refunded",
      tone: "refunded",
      isRefundRequired: false,
      isActionablePending: false,
    };
  }
  if (isRefundProcessing) {
    return {
      label: "Refund Processing",
      shortLabel: "Refund Processing",
      tone: "refund_processing",
      isRefundRequired: false,
      isActionablePending: false,
    };
  }
  if (isPaid) {
    return {
      label: "Paid",
      shortLabel: "Paid",
      tone: "paid",
      isRefundRequired: false,
      isActionablePending: false,
    };
  }
  if (isFailed) {
    return {
      label: "Payment Failed",
      shortLabel: "Payment Failed",
      tone: "failed",
      isRefundRequired: false,
      isActionablePending: isOnline,
    };
  }
  if (!isOnline) {
    return {
      label: orderStatus === "DELIVERED" ? "Paid (COD)" : "Pay on Delivery",
      shortLabel: orderStatus === "DELIVERED" ? "Paid (COD)" : "COD Pending",
      tone: orderStatus === "DELIVERED" ? "paid" : "cod",
      isRefundRequired: false,
      isActionablePending: false,
    };
  }

  return {
    label: "Razorpay Payment Pending",
    shortLabel: "Razorpay Pending",
    tone: "pending",
    isRefundRequired: false,
    isActionablePending: true,
    explanation: "Online payment has not been completed yet.",
  };
}
