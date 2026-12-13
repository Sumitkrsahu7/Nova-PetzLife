import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, ok, serverError } from "@/lib/api-response";
import { hydrateProducts, ProductRow } from "@/lib/catalog";
import { query } from "@/lib/db";

const guestPetSchema = z.object({
  petName: z.string().max(100).optional().default("Your Pet"),
  petType: z.string().min(1).max(50),
  breed: z.string().max(100).optional().nullable(),
  lifeStage: z.string().max(50).optional().nullable(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = guestPetSchema.safeParse(body);
    if (!parsed.success) return badRequest("Valid petType is required");

    const d = parsed.data;
    const petType = d.petType.trim().toUpperCase();
    const rows = await query<ProductRow[]>(
      `SELECT p.*, b.name AS brand_name, b.slug AS brand_slug,
              c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0
         AND (UPPER(COALESCE(p.pet_type, '')) LIKE ? OR UPPER(COALESCE(p.pet_type, '')) = 'ALL' OR p.pet_type IS NULL)
       ORDER BY p.is_featured DESC, p.id DESC
       LIMIT 8`,
      [`%${petType}%`]
    );

    const hydrated = await hydrateProducts(rows);
    const recommendedProducts = hydrated.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      brandName: p.brandName || "Novapetz",
      categoryName: p.categoryName || "Pet Care",
      primaryImageUrl: p.primaryImageUrl || "",
      basePrice: p.basePrice,
      discountedPrice: p.discountedPrice,
      inStock: p.inStock,
    }));

    return ok(
      {
        petId: 0,
        petName: d.petName,
        petType,
        breed: d.breed || null,
        lifeStage: d.lifeStage || "ALL",
        rationale: `Matched ${recommendedProducts.length} ${petType.toLowerCase()} nutrition & care picks for ${d.petName}.`,
        recommendedProducts,
      },
      "Guest pet recommendations generated"
    );
  } catch (err) {
    console.error("Guest pet recommendations error:", err);
    return serverError("Failed to generate pet recommendations");
  }
}
