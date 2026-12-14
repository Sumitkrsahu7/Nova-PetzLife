/**
 * Idempotent, environment-gated test account provisioning for Render live testing.
 *
 * Designates exactly two test accounts:
 *   1. Super Admin: test@gmail.com (ROLE_SUPER_ADMIN)
 *   2. Customer:    customer@gmail.com (ROLE_CUSTOMER)
 *
 * Security safeguards:
 *   - Requires ENABLE_TEST_ACCOUNTS=true
 *   - In NODE_ENV=production, ALSO requires ALLOW_RENDER_TEST_ACCOUNTS=true
 *   - Refuses to delete or modify any genuine non-demo accounts unless
 *     CLEANUP_DEMO_USERS=true is passed and no non-demo emails exist.
 *   - Never logs password hashes or plaintext passwords.
 */
import bcrypt from "bcrypt";
import { execute, pool, query, queryOne } from "../lib/db";
import type { RowDataPacket } from "mysql2/promise";

const DESIGNATED_TEST_EMAILS = ["test@gmail.com", "customer@gmail.com"];

function assertEnvironmentAllowed(): void {
  if (process.env.ENABLE_TEST_ACCOUNTS !== "true") {
    throw new Error(
      "Aborted: set ENABLE_TEST_ACCOUNTS=true to provision designated test accounts."
    );
  }
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_RENDER_TEST_ACCOUNTS !== "true"
  ) {
    throw new Error(
      "Aborted: NODE_ENV=production requires explicit ALLOW_RENDER_TEST_ACCOUNTS=true."
    );
  }
}

async function upsertUserWithRole(params: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone: string;
  roleName: "ROLE_SUPER_ADMIN" | "ROLE_CUSTOMER";
}): Promise<number> {
  const passwordHash = await bcrypt.hash(params.password, 10);

  const existing = await queryOne<RowDataPacket & { id: number }>(
    "SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1",
    [params.email]
  );

  let userId: number;
  if (existing) {
    userId = Number(existing.id);
    await execute(
      `UPDATE users
       SET password_hash = ?, first_name = ?, last_name = ?, phone = ?, is_active = 1, updated_at = NOW()
       WHERE id = ?`,
      [passwordHash, params.firstName, params.lastName, params.phone, userId]
    );
  } else {
    const res = await execute(
      `INSERT INTO users (email, password_hash, first_name, last_name, phone, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, NOW(), NOW())`,
      [params.email, passwordHash, params.firstName, params.lastName, params.phone]
    );
    userId = res.insertId;
  }

  const role = await queryOne<RowDataPacket & { id: number }>(
    "SELECT id FROM roles WHERE name = ? LIMIT 1",
    [params.roleName]
  );
  if (!role) {
    throw new Error(`Missing required role in database: ${params.roleName}`);
  }

  await execute("DELETE FROM user_roles WHERE user_id = ?", [userId]);
  await execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [
    userId,
    role.id,
  ]);

  if (params.roleName === "ROLE_CUSTOMER") {
    const cust = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM customers WHERE user_id = ? LIMIT 1",
      [userId]
    );
    if (!cust) {
      await execute(
        `INSERT INTO customers (user_id, email, phone, first_name, last_name, is_guest, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, NOW(), NOW())`,
        [userId, params.email, params.phone, params.firstName, params.lastName]
      );
    }
  }

  return userId;
}

async function main(): Promise<void> {
  assertEnvironmentAllowed();

  const nonDemoUsers = await query<
    Array<RowDataPacket & { id: number; email: string }>
  >(
    `SELECT id, email FROM users
     WHERE LOWER(email) NOT IN ('test@gmail.com', 'customer@gmail.com', 'staff@novapetzlife.com')
       AND LOWER(email) NOT LIKE '%@example.com'`
  );

  if (nonDemoUsers.length > 0 && process.env.CLEANUP_DEMO_USERS === "true") {
    throw new Error(
      `Conflict: ${nonDemoUsers.length} non-demo user account(s) exist. Aborting cleanup to protect genuine accounts.`
    );
  }

  await upsertUserWithRole({
    email: "test@gmail.com",
    password: process.env.TEST_ADMIN_PASSWORD || "Test@123",
    firstName: "Super",
    lastName: "Admin",
    phone: "9876543200",
    roleName: "ROLE_SUPER_ADMIN",
  });

  await upsertUserWithRole({
    email: "customer@gmail.com",
    password: process.env.TEST_CUSTOMER_PASSWORD || "Test@123",
    firstName: "Test",
    lastName: "Customer",
    phone: "9876543210",
    roleName: "ROLE_CUSTOMER",
  });

  const summary = await query<
    Array<RowDataPacket & { email: string; is_active: number; roles: string }>
  >(
    `SELECT u.email, u.is_active, GROUP_CONCAT(r.name) AS roles
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.email IN (${DESIGNATED_TEST_EMAILS.map(() => "?").join(",")})
     GROUP BY u.id, u.email, u.is_active`,
    DESIGNATED_TEST_EMAILS
  );

  console.log("Designated test accounts verified:");
  for (const row of summary) {
    console.log(
      `- ${row.email} | active=${Boolean(row.is_active)} | roles=${row.roles || "NONE"}`
    );
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
