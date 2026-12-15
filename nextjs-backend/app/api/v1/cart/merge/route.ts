import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, ok, serverError, unauthorized } from "@/lib/api-response";
import { mergeGuestCartIntoCustomer, resolveCartContext } from "@/lib/cart";

const mergeSchema = z.object({
  sessionToken: z.string().min(1),
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive(),
        variantId: z.coerce.number().int().positive().nullable().optional(),
        quantity: z.coerce.number().int().min(1).max(100),
      })
    )
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = mergeSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("sessionToken is required to merge cart");
    }

    const ctx = await resolveCartContext(request, parsed.data.sessionToken);
    if (!ctx.customerId) {
      return unauthorized("Authentication required to merge cart into account");
    }

    const merged = await mergeGuestCartIntoCustomer(
      ctx.customerId,
      parsed.data.sessionToken.trim(),
      parsed.data.items || []
    );
    return ok(merged, "Cart merged");
  } catch (err) {
    console.error("Merge cart error:", err);
    return serverError("Failed to merge cart");
  }
}
