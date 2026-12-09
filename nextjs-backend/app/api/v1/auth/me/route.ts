import { NextRequest } from "next/server";
import { ok, unauthorized } from "@/lib/api-response";
import { getAuthUser } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) {
    return unauthorized("Authentication required");
  }
  return ok(user, "Current user fetched");
}
