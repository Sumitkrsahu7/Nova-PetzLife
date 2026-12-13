import { ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET() {
  try {
    const row = await queryOne<RowDataPacket & { ok: number }>(
      "SELECT 1 AS ok"
    );
    return ok(
      {
        status: "UP",
        runtime: "nextjs",
        database: row?.ok === 1 ? "UP" : "UNKNOWN",
        timestamp: new Date().toISOString(),
      },
      "Nova PetzLife Next.js API is healthy"
    );
  } catch (err) {
    console.error("Healthcheck error:", err);
    return serverError("Database connection failed");
  }
}
