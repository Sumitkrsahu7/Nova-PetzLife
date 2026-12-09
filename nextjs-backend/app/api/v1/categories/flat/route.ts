import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface CategoryRow extends RowDataPacket {
  id: number;
  parent_id: number | null;
  name: string;
  slug: string;
  description: string | null;
  image_url: string | null;
  display_order: number;
  is_active: number;
}

export async function GET() {
  try {
    const rows = await query<CategoryRow[]>(
      `SELECT id, parent_id, name, slug, description, image_url, display_order, is_active
       FROM categories
       WHERE is_active = 1
       ORDER BY display_order ASC, name ASC`
    );

    const data = rows.map((r) => ({
      id: Number(r.id),
      parentId: r.parent_id ? Number(r.parent_id) : null,
      name: r.name,
      slug: r.slug,
      description: r.description,
      imageUrl: r.image_url,
      displayOrder: Number(r.display_order || 0),
      isActive: Boolean(r.is_active),
    }));

    return ok(data, "Categories fetched");
  } catch (err) {
    console.error("Categories flat error:", err);
    return serverError("Failed to fetch categories");
  }
}
