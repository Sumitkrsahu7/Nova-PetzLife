import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid pet ID");

  try {
    const r = await queryOne<RowDataPacket>(
      `SELECT p.*, c.first_name, c.last_name, c.email AS owner_email, c.phone AS owner_phone
       FROM pet_profiles p
       LEFT JOIN customers c ON c.id = p.customer_id
       WHERE p.id = ? LIMIT 1`,
      [Number(id)]
    );
    if (!r) return notFound("Pet not found");

    return ok(
      {
        id: Number(r.id),
        petName: r.pet_name,
        petType: r.pet_type,
        breed: r.breed,
        dateOfBirth: r.date_of_birth,
        gender: r.gender,
        weightKg: r.weight_kg !== null ? Number(r.weight_kg) : null,
        lifeStage: r.life_stage,
        dietaryPreferences: r.dietary_preferences,
        foodSensitivities: r.food_sensitivities,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        customerId: Number(r.customer_id),
        ownerName: `${r.first_name || ""} ${r.last_name || ""}`.trim() || "Customer",
        ownerEmail: r.owner_email,
        ownerPhone: r.owner_phone,
        hasFeedback: Boolean(r.admin_feedback),
        adminFeedback: r.admin_feedback,
        adminFeedbackUpdatedAt: r.admin_feedback_updated_at,
      },
      "Pet detail fetched"
    );
  } catch (err) {
    console.error("Admin pet detail error:", err);
    return serverError("Failed to fetch pet detail");
  }
}
