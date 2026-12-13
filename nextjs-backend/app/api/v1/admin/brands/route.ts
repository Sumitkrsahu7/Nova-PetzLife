import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const brandSchema = z.object({
  name: z.string().min(1).max(150),
  description: z.string().optional().nullable(),
  logoUrl: z.string().max(500).optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      "SELECT * FROM brands ORDER BY name ASC"
    );
    return ok(
      rows.map((b) => ({
        id: Number(b.id),
        name: b.name,
        slug: b.slug,
        description: b.description,
        logoUrl: b.logo_url,
        isActive: Boolean(b.is_active),
      })),
      "Admin brands fetched"
    );
  } catch (err) {
    console.error("Admin brands GET error:", err);
    return serverError("Failed to fetch brands");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = brandSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid brand payload");

    const d = parsed.data;
    const slug = d.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");

    const res = await execute(
      "INSERT INTO brands (name, slug, description, logo_url, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NOW(), NOW())",
      [d.name.trim(), slug, d.description || null, d.logoUrl || null, d.isActive ? 1 : 0]
    );
    return created({ id: res.insertId, slug, ...d }, "Brand created");
  } catch (err) {
    console.error("Admin brands POST error:", err);
    return serverError("Failed to create brand");
  }
}
