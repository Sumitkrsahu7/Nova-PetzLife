import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  notFound,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const updatePetSchema = z.object({
  petName: z.string().min(1).max(100),
  petType: z.string().min(1).max(50),
  breed: z.string().max(100).optional().nullable(),
  dateOfBirth: z.string().optional().nullable(),
  gender: z.string().max(10).optional().nullable(),
  weightKg: z.coerce.number().min(0).max(500).optional().nullable(),
  lifeStage: z.string().max(50).optional().nullable(),
  dietaryPreferences: z.string().max(1000).optional().nullable(),
  foodSensitivities: z.string().max(1000).optional().nullable(),
});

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

    const row = await queryOne<RowDataPacket>(
      "SELECT * FROM pet_profiles WHERE id = ? AND customer_id = ? LIMIT 1",
      [Number(id), ctx.customerId]
    );
    if (!row) return notFound("Pet profile not found");

    return ok(
      {
        id: Number(row.id),
        customerId: Number(row.customer_id),
        petName: row.pet_name,
        petType: row.pet_type,
        breed: row.breed,
        dateOfBirth: row.date_of_birth,
        gender: row.gender,
        weightKg: row.weight_kg !== null ? Number(row.weight_kg) : null,
        lifeStage: row.life_stage,
        dietaryPreferences: row.dietary_preferences,
        foodSensitivities: row.food_sensitivities,
        adminFeedback: row.admin_feedback,
        adminFeedbackUpdatedAt: row.admin_feedback_updated_at,
        createdAt: row.created_at,
      },
      "Pet profile fetched"
    );
  } catch (err) {
    console.error("Get pet error:", err);
    return serverError("Failed to fetch pet profile");
  }
}

export async function PUT(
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

    const body = await request.json().catch(() => null);
    const parsed = updatePetSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid pet profile payload");

    const d = parsed.data;
    const res = await execute(
      `UPDATE pet_profiles
       SET pet_name = ?, pet_type = ?, breed = ?, date_of_birth = ?, gender = ?,
           weight_kg = ?, life_stage = ?, dietary_preferences = ?, food_sensitivities = ?,
           updated_at = NOW()
       WHERE id = ? AND customer_id = ?`,
      [
        d.petName.trim(),
        d.petType.trim().toUpperCase(),
        d.breed || null,
        d.dateOfBirth || null,
        d.gender || null,
        d.weightKg ?? null,
        d.lifeStage || null,
        d.dietaryPreferences || null,
        d.foodSensitivities || null,
        Number(id),
        ctx.customerId,
      ]
    );

    if (res.affectedRows === 0) {
      return notFound("Pet profile not found");
    }

    const updated = await queryOne<RowDataPacket>(
      "SELECT * FROM pet_profiles WHERE id = ? AND customer_id = ?",
      [Number(id), ctx.customerId]
    );
    return ok(
      {
        id: Number(updated!.id),
        customerId: Number(updated!.customer_id),
        petName: updated!.pet_name,
        petType: updated!.pet_type,
        breed: updated!.breed,
        dateOfBirth: updated!.date_of_birth,
        gender: updated!.gender,
        weightKg: updated!.weight_kg !== null ? Number(updated!.weight_kg) : null,
        lifeStage: updated!.life_stage,
        dietaryPreferences: updated!.dietary_preferences,
        foodSensitivities: updated!.food_sensitivities,
        adminFeedback: updated!.admin_feedback,
        adminFeedbackUpdatedAt: updated!.admin_feedback_updated_at,
        createdAt: updated!.created_at,
      },
      "Pet profile updated"
    );
  } catch (err) {
    console.error("Update pet error:", err);
    return serverError("Failed to update pet profile");
  }
}

export async function DELETE(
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

    const res = await execute(
      "DELETE FROM pet_profiles WHERE id = ? AND customer_id = ?",
      [Number(id), ctx.customerId]
    );
    if (res.affectedRows === 0) {
      return notFound("Pet profile not found");
    }

    return ok(null, "Pet profile deleted");
  } catch (err) {
    console.error("Delete pet error:", err);
    return serverError("Failed to delete pet profile");
  }
}
