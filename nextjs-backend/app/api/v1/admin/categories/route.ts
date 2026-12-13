import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const catSchema = z.object({
  name: z.string().min(1).max(150),
  parentId: z.coerce.number().int().positive().optional().nullable(),
  description: z.string().optional().nullable(),
  imageUrl: z.string().max(500).optional().nullable(),
  displayOrder: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      "SELECT * FROM categories ORDER BY display_order ASC, name ASC"
    );
    return ok(
      rows.map((c) => ({
        id: Number(c.id),
        parentId: c.parent_id !== null ? Number(c.parent_id) : null,
        name: c.name,
        slug: c.slug,
        description: c.description,
        imageUrl: c.image_url,
        displayOrder: Number(c.display_order || 0),
        isActive: Boolean(c.is_active),
      })),
      "Admin categories fetched"
    );
  } catch (err) {
    console.error("Admin categories GET error:", err);
    return serverError("Failed to fetch categories");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = catSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid category payload");

    const d = parsed.data;
    const slug = d.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");

    const res = await execute(
      `INSERT INTO categories (parent_id, name, slug, description, image_url, display_order, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
      [
        d.parentId ?? null,
        d.name.trim(),
        slug,
        d.description || null,
        d.imageUrl || null,
        d.displayOrder,
        d.isActive ? 1 : 0,
      ]
    );
    return created({ id: res.insertId, slug, ...d }, "Category created");
  } catch (err) {
    console.error("Admin categories POST error:", err);
    return serverError("Failed to create category");
  }
}
