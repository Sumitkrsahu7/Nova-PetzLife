import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface CategoryWithCountRow extends RowDataPacket {
  id: number;
  parent_id: number | null;
  name: string;
  slug: string;
  description: string | null;
  image_url: string | null;
  display_order: number;
  product_count: number;
}

export async function GET() {
  try {
    const rows = await query<CategoryWithCountRow[]>(
      `SELECT c.id, c.parent_id, c.name, c.slug, c.description, c.image_url, c.display_order,
              COUNT(p.id) AS product_count
       FROM categories c
       INNER JOIN products p ON p.category_id = c.id AND p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0
       WHERE c.is_active = 1
       GROUP BY c.id, c.parent_id, c.name, c.slug, c.description, c.image_url, c.display_order
       HAVING COUNT(p.id) > 0
       ORDER BY c.display_order ASC, c.name ASC`
    );

    const data = rows.map((r) => ({
      id: Number(r.id),
      parentId: r.parent_id ? Number(r.parent_id) : null,
      name: r.name,
      slug: r.slug,
      description: r.description,
      imageUrl: r.image_url,
      displayOrder: Number(r.display_order || 0),
      productCount: Number(r.product_count || 0),
    }));

    return ok(data, "Categories with products fetched");
  } catch (err) {
    console.error("Categories with-products error:", err);
    return serverError("Failed to fetch categories with products");
  }
}
