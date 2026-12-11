import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  created,
  notFound,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const createSchema = z.object({
  productId: z.coerce.number().int().positive(),
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().max(150).optional().nullable(),
  comment: z.string().min(3).max(2000),
});

export async function POST(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required to submit a review");
    }

    const body = await request.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Valid productId, rating (1-5), and comment are required");
    }

    const prod = await queryOne<RowDataPacket & { id: number; name: string }>(
      "SELECT id, name FROM products WHERE id = ? AND is_active = 1 AND COALESCE(is_archived, 0) = 0 LIMIT 1",
      [parsed.data.productId]
    );
    if (!prod) return notFound("Product not found");

    const purchaseRow = await queryOne<RowDataPacket & { cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.customer_id = ? AND oi.product_id = ? AND o.order_status != 'CANCELLED'`,
      [ctx.customerId, prod.id]
    );
    const isVerified = Number(purchaseRow?.cnt || 0) > 0 ? 1 : 0;

    const res = await execute(
      `INSERT INTO reviews (product_id, customer_id, rating, title, comment, is_verified_purchase, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'APPROVED', NOW(), NOW())`,
      [
        prod.id,
        ctx.customerId,
        parsed.data.rating,
        parsed.data.title || null,
        parsed.data.comment.trim(),
        isVerified,
      ]
    );

    return created(
      {
        id: res.insertId,
        productId: prod.id,
        productName: prod.name,
        customerId: ctx.customerId,
        customerName: `${ctx.user.firstName} ${ctx.user.lastName.slice(0, 1)}.`,
        rating: parsed.data.rating,
        title: parsed.data.title || "",
        comment: parsed.data.comment.trim(),
        isVerifiedPurchase: Boolean(isVerified),
        status: "APPROVED",
        imageUrls: [],
        createdAt: new Date().toISOString(),
      },
      "Review submitted"
    );
  } catch (err) {
    console.error("Submit review error:", err);
    return serverError("Failed to submit review");
  }
}
