import { NextRequest } from "next/server";
import { notFound, ok, serverError, unauthorized } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { getOrderDetailByNumber } from "@/lib/orders";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const { orderNumber } = await context.params;
    const order = await getOrderDetailByNumber(orderNumber, ctx.customerId);
    if (!order) {
      return notFound("Order not found");
    }

    return ok(order, "Order detail fetched");
  } catch (err) {
    console.error("Customer order detail error:", err);
    return serverError("Failed to fetch order detail");
  }
}
