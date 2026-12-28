import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { isAdminUser, type AuthUser } from "../lib/auth";
import { mapAdminPetDetail } from "../lib/admin-pets";
import { GET as listAdminPets } from "../app/api/v1/admin/pets/route";
import { GET as getAdminPetDetail } from "../app/api/v1/admin/pets/[id]/route";
import {
  PUT as saveAdminPetFeedback,
  DELETE as deleteAdminPetFeedback,
} from "../app/api/v1/admin/pets/[id]/feedback/route";
import { GET as listCustomerPets } from "../app/api/v1/customer/pets/route";
import { GET as getCustomerPetDetail } from "../app/api/v1/customer/pets/[id]/route";

function makeRequest(
  url: string,
  options?: { method?: string; token?: string; body?: unknown }
): NextRequest {
  const headers = new Headers();
  if (options?.token) {
    headers.set("authorization", `Bearer ${options.token}`);
  }
  if (options?.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(url, {
    method: options?.method ?? "GET",
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

test("mapAdminPetDetail maps feedback, timestamp, ownerName, and nullable fields", () => {
  const row = {
    id: 12,
    customer_id: 45,
    pet_name: "Bruno",
    pet_type: "DOG",
    breed: "Labrador",
    date_of_birth: "2023-05-01",
    gender: "MALE",
    weight_kg: "18.50",
    life_stage: "ADULT",
    dietary_preferences: "High protein",
    food_sensitivities: "No chicken",
    created_at: new Date("2026-12-01T10:00:00Z"),
    updated_at: new Date("2026-12-10T10:00:00Z"),
    first_name: "Asha",
    last_name: "Nair",
    owner_email: "asha@example.test",
    owner_phone: "9876543210",
    admin_feedback: "Try salmon kibble",
    admin_feedback_updated_at: new Date("2026-12-15T12:00:00Z"),
  } as unknown as RowDataPacket;

  const dto = mapAdminPetDetail(row);
  assert.equal(dto.id, 12);
  assert.equal(dto.customerId, 45);
  assert.equal(dto.petName, "Bruno");
  assert.equal(dto.weightKg, 18.5);
  assert.equal(dto.ownerName, "Asha Nair");
  assert.equal(dto.hasFeedback, true);
  assert.equal(dto.adminFeedback, "Try salmon kibble");
  assert.ok(dto.adminFeedbackUpdatedAt instanceof Date);
});

test("admin and customer pets endpoints reject unauthenticated requests and enforce admin RBAC", async () => {
  // Unauthenticated -> 401 on all admin & customer pet endpoints
  assert.equal(
    (await listAdminPets(makeRequest("http://localhost:8080/api/v1/admin/pets")))
      .status,
    401
  );
  assert.equal(
    (
      await getAdminPetDetail(
        makeRequest("http://localhost:8080/api/v1/admin/pets/1"),
        { params: Promise.resolve({ id: "1" }) }
      )
    ).status,
    401
  );
  assert.equal(
    (
      await saveAdminPetFeedback(
        makeRequest("http://localhost:8080/api/v1/admin/pets/1/feedback", {
          method: "PUT",
          body: { feedback: "Test" },
        }),
        { params: Promise.resolve({ id: "1" }) }
      )
    ).status,
    401
  );
  assert.equal(
    (
      await deleteAdminPetFeedback(
        makeRequest("http://localhost:8080/api/v1/admin/pets/1/feedback", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "1" }) }
      )
    ).status,
    401
  );
  assert.equal(
    (
      await listCustomerPets(
        makeRequest("http://localhost:8080/api/v1/customer/pets")
      )
    ).status,
    401
  );
  assert.equal(
    (
      await getCustomerPetDetail(
        makeRequest("http://localhost:8080/api/v1/customer/pets/1"),
        { params: Promise.resolve({ id: "1" }) }
      )
    ).status,
    401
  );

  // RBAC role isolation check (used by requireAdmin)
  const customerUser: AuthUser = {
    id: 99,
    email: "cust@example.test",
    firstName: "Cust",
    lastName: "User",
    phone: null,
    roles: ["ROLE_CUSTOMER"],
    permissions: [],
    isActive: true,
    tokenVersion: 1,
  };
  const staffAdmin: AuthUser = {
    ...customerUser,
    id: 2,
    email: "staff@example.test",
    roles: ["ROLE_STAFF_ADMIN"],
  };
  assert.equal(isAdminUser(customerUser), false);
  assert.equal(isAdminUser(staffAdmin), true);
});
