import { NextRequest } from "next/server";
import { ok, serverError, unauthorized } from "@/lib/api-response";
import { getAuthUser } from "@/lib/auth";
import { AuthPortal, pingUserActivity } from "@/lib/session-activity";

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) return unauthorized("Authentication required");

    const body = await request.json().catch(() => ({}));
    const portal: AuthPortal =
      body?.portal === "ADMIN" || request.headers.get("x-auth-portal") === "ADMIN"
        ? "ADMIN"
        : "CUSTOMER";

    await pingUserActivity(user.id, portal);
    return ok({ active: true }, "Activity recorded");
  } catch (err) {
    console.error("Auth ping error:", err);
    return serverError("Failed to record activity");
  }
}
