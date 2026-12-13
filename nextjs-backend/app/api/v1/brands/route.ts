import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface BrandRow extends RowDataPacket {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  logo_url: string | null;
  is_active: number;
}

export async function GET() {
  try {
    const rows = await query<BrandRow[]>(
      `SELECT id, name, slug, description, logo_url, is_active
       FROM brands
       WHERE is_active = 1
       ORDER BY name ASC`
    );

    const data = rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      slug: r.slug,
      description: r.description,
      logoUrl: r.logo_url,
      isActive: Boolean(r.is_active),
    }));

    return ok(data, "Brands fetched");
  } catch (err) {
    console.error("Brands error:", err);
    return serverError("Failed to fetch brands");
  }
}
