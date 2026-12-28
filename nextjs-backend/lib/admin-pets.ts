import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export interface AdminPetDetailDto {
  id: number;
  petName: string;
  petType: string;
  breed: string | null;
  dateOfBirth: Date | string | null;
  gender: string | null;
  weightKg: number | null;
  lifeStage: string | null;
  dietaryPreferences: string | null;
  foodSensitivities: string | null;
  createdAt: Date | string;
  updatedAt: Date | string | null;
  customerId: number;
  ownerName: string;
  ownerEmail: string | null;
  ownerPhone: string | null;
  hasFeedback: boolean;
  adminFeedback: string | null;
  adminFeedbackUpdatedAt: Date | string | null;
}

export function mapAdminPetDetail(r: RowDataPacket): AdminPetDetailDto {
  const feedback =
    typeof r.admin_feedback === "string" && r.admin_feedback.trim().length > 0
      ? r.admin_feedback
      : null;

  return {
    id: Number(r.id),
    petName: String(r.pet_name),
    petType: String(r.pet_type),
    breed: r.breed ?? null,
    dateOfBirth: r.date_of_birth ?? null,
    gender: r.gender ?? null,
    weightKg: r.weight_kg !== null && r.weight_kg !== undefined ? Number(r.weight_kg) : null,
    lifeStage: r.life_stage ?? null,
    dietaryPreferences: r.dietary_preferences ?? null,
    foodSensitivities: r.food_sensitivities ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at ?? null,
    customerId: Number(r.customer_id),
    ownerName: `${r.first_name || ""} ${r.last_name || ""}`.trim() || "Customer",
    ownerEmail: r.owner_email ?? null,
    ownerPhone: r.owner_phone ?? null,
    hasFeedback: Boolean(feedback),
    adminFeedback: feedback,
    adminFeedbackUpdatedAt: r.admin_feedback_updated_at ?? null,
  };
}

export async function fetchAdminPetDetailById(
  id: number
): Promise<AdminPetDetailDto | null> {
  const row = await queryOne<RowDataPacket>(
    `SELECT p.*, c.first_name, c.last_name, c.email AS owner_email, c.phone AS owner_phone
     FROM pet_profiles p
     LEFT JOIN customers c ON c.id = p.customer_id
     WHERE p.id = ? LIMIT 1`,
    [id]
  );
  return row ? mapAdminPetDetail(row) : null;
}
