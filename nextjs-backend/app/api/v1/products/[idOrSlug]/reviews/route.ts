import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  created,
  notFound,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute, query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().max(150).optional().nullable(),
  comment: z.string().min(3).max(2000),
});

async function findProductId(idOrSlug: string): Promise<number | null> {
  const numId = /^\d+$/.test(idOrSlug) ? Number(idOrSlug) : -1;
  const row = await queryOne<RowDataPacket & { id: number }>(
    "SELECT id FROM products WHERE (id = ? OR slug = ?) AND is_active = 1 LIMIT 1",
    [numId, idOrSlug]
  );
  return row ? Number(row.id) : null;
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ idOrSlug: string }> }
) {
  try {
    const { idOrSlug } = await context.params;
    const productId = await findProductId(idOrSlug);
    if (!productId) return notFound("Product not found");

    const rows = await query<RowDataPacket[]>(
      `SELECT r.id, r.rating, r.title, r.comment, r.is_verified_purchase, r.admin_reply, r.created_at,
              CONCAT(COALESCE(c.first_name, 'Pet'), ' ', COALESCE(LEFT(c.last_name, 1), 'P'), '.') AS author_name
       FROM reviews r
       LEFT JOIN customers c ON c.id = r.customer_id
       WHERE r.product_id = ? AND r.status = 'APPROVED'
       ORDER BY r.created_at DESC, r.id DESC`,
      [productId]
    );

    const total = rows.length;
    const averageRating =
      total > 0
        ? Math.round(
            (rows.reduce((s, r) => s + Number(r.rating), 0) / total) * 10
          ) / 10
        : 0;

    return ok(
      {
        summary: { averageRating, totalReviews: total },
        reviews: rows.map((r) => ({
          id: Number(r.id),
          rating: Number(r.rating),
          title: r.title,
          comment: r.comment,
          isVerifiedPurchase: Boolean(r.is_verified_purchase),
          adminReply: r.admin_reply,
          authorName: r.author_name,
          createdAt: r.created_at,
        })),
      },
      "Product reviews fetched"
    );
  } catch (err) {
    console.error("Get reviews error:", err);
    return serverError("Failed to fetch reviews");
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ idOrSlug: string }> }
) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required to submit a review");
    }

    const { idOrSlug } = await context.params;
    const productId = await findProductId(idOrSlug);
    if (!productId) return notFound("Product not found");

    const body = await request.json().catch(() => null);
    const parsed = reviewSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Valid rating (1-5) and comment are required");
    }

    const purchaseRow = await queryOne<RowDataPacket & { cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.customer_id = ? AND oi.product_id = ? AND o.order_status != 'CANCELLED'`,
      [ctx.customerId, productId]
    );
    const isVerified = Number(purchaseRow?.cnt || 0) > 0 ? 1 : 0;

    const res = await execute(
      `INSERT INTO reviews (product_id, customer_id, rating, title, comment, is_verified_purchase, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'APPROVED', NOW(), NOW())`,
      [
        productId,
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
        rating: parsed.data.rating,
        title: parsed.data.title || null,
        comment: parsed.data.comment.trim(),
        isVerifiedPurchase: Boolean(isVerified),
      },
      "Review submitted"
    );
  } catch (err) {
    console.error("Create review error:", err);
    return serverError("Failed to submit review");
  }
}
