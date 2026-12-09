import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, ok, serverError, unauthorized } from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute } from "@/lib/db";

const profileSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  phone: z.string().max(20).optional().nullable(),
});

export async function GET(request: NextRequest) {
  const ctx = await resolveCartContext(request);
  if (!ctx.user || ctx.customerId === null) {
    return unauthorized("Authentication required");
  }
  return ok(
    {
      id: ctx.user.id,
      customerId: ctx.customerId,
      email: ctx.user.email,
      firstName: ctx.user.firstName,
      lastName: ctx.user.lastName,
      phone: ctx.user.phone,
      roles: ctx.user.roles,
    },
    "Profile fetched"
  );
}

export async function PUT(request: NextRequest) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const body = await request.json().catch(() => null);
    const parsed = profileSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid profile payload");

    const { firstName, lastName, phone } = parsed.data;
    await execute(
      "UPDATE users SET first_name = ?, last_name = ?, phone = ?, updated_at = NOW() WHERE id = ?",
      [firstName.trim(), lastName.trim(), phone || null, ctx.user.id]
    );
    await execute(
      "UPDATE customers SET first_name = ?, last_name = ?, phone = ?, updated_at = NOW() WHERE id = ?",
      [firstName.trim(), lastName.trim(), phone || null, ctx.customerId]
    );

    return ok(
      {
        id: ctx.user.id,
        email: ctx.user.email,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone || null,
      },
      "Profile updated"
    );
  } catch (err) {
    console.error("Update profile error:", err);
    return serverError("Failed to update profile");
  }
}
