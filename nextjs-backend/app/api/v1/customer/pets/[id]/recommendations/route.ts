import { NextRequest } from "next/server";
import {
  badRequest,
  notFound,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const { id } = await context.params;
    if (!/^\d+$/.test(id)) return badRequest("Invalid pet ID");

    const pet = await queryOne<RowDataPacket>(
      "SELECT * FROM pet_profiles WHERE id = ? AND customer_id = ? LIMIT 1",
      [Number(id), ctx.customerId]
    );
    if (!pet) return notFound("Pet profile not found");

    const petType = String(pet.pet_type || "DOG").toUpperCase();
    const lifeStage = pet.life_stage ? String(pet.life_stage) : null;

    const rows = await query<RowDataPacket[]>(
      `SELECT p.id, p.name, p.base_price, p.discounted_price, p.pet_type, p.life_stage,
              b.name AS brand_name, c.name AS category_name,
              COALESCE((SELECT SUM(i.available_stock) FROM inventory i WHERE i.product_id = p.id), 0) AS current_stock,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.id ASC LIMIT 1) AS image_url
       FROM products p
       LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = 1 AND COALESCE(p.is_archived, 0) = 0
         AND (UPPER(COALESCE(p.pet_type, '')) LIKE ? OR UPPER(COALESCE(c.name, '')) LIKE ?)
       ORDER BY
         CASE WHEN ? IS NOT NULL AND UPPER(COALESCE(p.life_stage, '')) LIKE UPPER(?) THEN 0 ELSE 1 END ASC,
         p.is_featured DESC,
         p.id DESC
       LIMIT 8`,
      [
        `%${petType}%`,
        `%${petType}%`,
        lifeStage,
        lifeStage ? `%${lifeStage}%` : "%",
      ]
    );

    const recommendedProducts = rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      brandName: r.brand_name || "Novapetz",
      categoryName: r.category_name || "Pet Nutrition",
      regularPrice: Number(r.base_price),
      salePrice:
        r.discounted_price !== null ? Number(r.discounted_price) : undefined,
      currentStock: Number(r.current_stock || 0),
      isInStock: Number(r.current_stock || 0) > 0,
      petType: r.pet_type,
      lifeStage: r.life_stage,
      featuredImageUrl: r.image_url,
    }));

    const rationale = pet.admin_feedback
      ? `Store Specialist Note: ${pet.admin_feedback}`
      : `Matched ${recommendedProducts.length} ${petType.toLowerCase()} nutrition & care picks for ${pet.pet_name}${lifeStage ? ` (${lifeStage})` : ""}.`;

    return ok(
      {
        petId: Number(pet.id),
        petName: pet.pet_name,
        petType: pet.pet_type,
        breed: pet.breed,
        lifeStage: pet.life_stage,
        rationale,
        recommendedProducts,
      },
      "Pet recommendations fetched"
    );
  } catch (err) {
    console.error("Pet recommendations error:", err);
    return serverError("Failed to fetch pet recommendations");
  }
}
