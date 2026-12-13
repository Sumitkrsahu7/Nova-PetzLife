import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const [byPetType, consentSummary] = await Promise.all([
      query<RowDataPacket[]>(
        `SELECT p.pet_type, COUNT(DISTINCT p.customer_id) AS customer_count, COUNT(p.id) AS pet_count
         FROM pet_profiles p
         GROUP BY p.pet_type
         ORDER BY customer_count DESC`
      ),
      query<RowDataPacket[]>(
        `SELECT
           SUM(CASE WHEN whatsapp_opt_in = 1 THEN 1 ELSE 0 END) AS whatsapp_opted_in,
           SUM(CASE WHEN push_opt_in = 1 THEN 1 ELSE 0 END) AS push_opted_in,
           COUNT(*) AS total_consent_records
         FROM customer_marketing_consents`
      ),
    ]);

    const cRow = consentSummary[0] || {};
    return ok(
      {
        petSegments: byPetType.map((r) => ({
          petType: r.pet_type,
          customerCount: Number(r.customer_count || 0),
          petCount: Number(r.pet_count || 0),
        })),
        consentSummary: {
          whatsappOptedIn: Number(cRow.whatsapp_opted_in || 0),
          pushOptedIn: Number(cRow.push_opted_in || 0),
          totalConsentRecords: Number(cRow.total_consent_records || 0),
        },
      },
      "Marketing segments fetched"
    );
  } catch (err) {
    console.error("Admin marketing segments error:", err);
    return serverError("Failed to fetch marketing segments");
  }
}
