import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const bannerSchema = z.object({
  title: z.string().min(1).max(150),
  subtitle: z.string().max(150).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
  imageUrl: z.string().min(1).max(500),
  mobileImageUrl: z.string().max(500).optional().nullable(),
  ctaText: z.string().max(80).optional().nullable(),
  ctaDestination: z.string().max(255).optional().nullable(),
  displayOrder: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      "SELECT * FROM hero_banners ORDER BY display_order ASC, id ASC"
    );
    return ok(
      rows.map((b) => ({
        id: Number(b.id),
        title: b.title,
        subtitle: b.subtitle,
        description: b.description,
        imageUrl: b.image_url,
        mobileImageUrl: b.mobile_image_url,
        ctaText: b.cta_text,
        ctaDestination: b.cta_destination,
        displayOrder: Number(b.display_order || 0),
        isActive: Boolean(b.is_active),
      })),
      "Admin banners fetched"
    );
  } catch (err) {
    console.error("Admin banners GET error:", err);
    return serverError("Failed to fetch banners");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = bannerSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid banner payload");

    const d = parsed.data;
    const res = await execute(
      `INSERT INTO hero_banners (
        title, subtitle, description, image_url, mobile_image_url,
        cta_text, cta_destination, display_order, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
      [
        d.title.trim(),
        d.subtitle || null,
        d.description || null,
        d.imageUrl.trim(),
        d.mobileImageUrl || null,
        d.ctaText || null,
        d.ctaDestination || null,
        d.displayOrder,
        d.isActive ? 1 : 0,
      ]
    );

    return created({ id: res.insertId, ...d }, "Banner created");
  } catch (err) {
    console.error("Admin banners POST error:", err);
    return serverError("Failed to create banner");
  }
}
