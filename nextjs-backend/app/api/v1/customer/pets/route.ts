import { NextRequest } from "next/server";
import { z } from "zod";
import {
  badRequest,
  created,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute, query, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const petSchema = z.object({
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

export async function GET(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const rows = await query<RowDataPacket[]>(
      "SELECT * FROM pet_profiles WHERE customer_id = ? ORDER BY created_at DESC, id DESC",
      [ctx.customerId]
    );

    const data = rows.map((p) => ({
      id: Number(p.id),
      petName: p.pet_name,
      petType: p.pet_type,
      breed: p.breed,
      dateOfBirth: p.date_of_birth,
      gender: p.gender,
      weightKg: p.weight_kg !== null ? Number(p.weight_kg) : null,
      lifeStage: p.life_stage,
      dietaryPreferences: p.dietary_preferences,
      foodSensitivities: p.food_sensitivities,
      adminFeedback: p.admin_feedback,
      adminFeedbackUpdatedAt: p.admin_feedback_updated_at,
    }));

    return ok(data, "Pet profiles fetched");
  } catch (err) {
    console.error("Get pets error:", err);
    return serverError("Failed to fetch pet profiles");
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const parsed = petSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Invalid pet profile", parsed.error.flatten().fieldErrors);
    }

    const d = parsed.data;
    const res = await execute(
      `INSERT INTO pet_profiles (
        customer_id, pet_name, pet_type, breed, date_of_birth, gender,
        weight_kg, life_stage, dietary_preferences, food_sensitivities,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
      [
        ctx.customerId,
        d.petName.trim(),
        d.petType.trim().toUpperCase(),
        d.breed || null,
        d.dateOfBirth || null,
        d.gender || null,
        d.weightKg ?? null,
        d.lifeStage || null,
        d.dietaryPreferences || null,
        d.foodSensitivities || null,
      ]
    );

    const inserted = await queryOne<RowDataPacket>(
      "SELECT * FROM pet_profiles WHERE id = ?",
      [res.insertId]
    );

    return created(
      {
        id: Number(inserted!.id),
        customerId: Number(inserted!.customer_id),
        petName: inserted!.pet_name,
        petType: inserted!.pet_type,
        breed: inserted!.breed,
        dateOfBirth: inserted!.date_of_birth,
        gender: inserted!.gender,
        weightKg: inserted!.weight_kg !== null ? Number(inserted!.weight_kg) : null,
        lifeStage: inserted!.life_stage,
        dietaryPreferences: inserted!.dietary_preferences,
        foodSensitivities: inserted!.food_sensitivities,
        createdAt: inserted!.created_at,
      },
      "Pet profile created"
    );
  } catch (err) {
    console.error("Create pet error:", err);
    return serverError("Failed to create pet profile");
  }
}
