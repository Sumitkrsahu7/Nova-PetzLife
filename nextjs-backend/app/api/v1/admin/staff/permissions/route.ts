import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireSuperAdmin } from "@/lib/auth";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      "SELECT id, name, description FROM permissions ORDER BY name ASC"
    );
    return ok(
      rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        description: r.description || r.name,
      })),
      "Permissions fetched"
    );
  } catch (err) {
    console.error("Admin staff permissions GET error:", err);
    return serverError("Failed to fetch permissions");
  }
}
