import test from "node:test";
import assert from "node:assert/strict";
import { isAdminUser } from "../lib/auth";

test("isAdminUser enforces active admin roles strictly", () => {
  assert.equal(isAdminUser(null), false);

  assert.equal(
    isAdminUser({
      id: 1,
      email: "cust@example.com",
      firstName: "Cust",
      lastName: "User",
      phone: null,
      isActive: true,
      roles: ["ROLE_CUSTOMER"],
    }),
    false
  );

  assert.equal(
    isAdminUser({
      id: 2,
      email: "inactive@example.com",
      firstName: "Inactive",
      lastName: "Admin",
      phone: null,
      isActive: false,
      roles: ["ROLE_SUPER_ADMIN"],
    }),
    false
  );

  assert.equal(
    isAdminUser({
      id: 3,
      email: "staff@example.com",
      firstName: "Staff",
      lastName: "Admin",
      phone: null,
      isActive: true,
      roles: ["ROLE_STAFF_ADMIN"],
    }),
    true
  );

  assert.equal(
    isAdminUser({
      id: 4,
      email: "super@example.com",
      firstName: "Super",
      lastName: "Admin",
      phone: null,
      isActive: true,
      roles: ["ROLE_SUPER_ADMIN"],
    }),
    true
  );
});
