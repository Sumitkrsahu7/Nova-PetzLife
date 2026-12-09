import mysql, { Pool, RowDataPacket, ResultSetHeader } from "mysql2/promise";

declare global {
  // eslint-disable-next-line no-var
  var __novaMysqlPool: Pool | undefined;
}

function createPool(): Pool {
  const poolLimit = Number(process.env.DB_POOL_LIMIT || 25);
  if (process.env.DATABASE_URL) {
    return mysql.createPool({
      uri: process.env.DATABASE_URL,
      waitForConnections: true,
      connectionLimit: poolLimit,
      queueLimit: 0,
      namedPlaceholders: false,
    });
  }

  return mysql.createPool({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "novapetz",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "nova_petzlife",
    waitForConnections: true,
    connectionLimit: poolLimit,
    queueLimit: 0,
  });
}

export const pool: Pool = globalThis.__novaMysqlPool ?? createPool();

if (process.env.NODE_ENV !== "production") {
  globalThis.__novaMysqlPool = pool;
}

export async function query<T extends RowDataPacket[]>(
  sql: string,
  params: unknown[] = []
): Promise<T> {
  const [rows] = await pool.query<T>(sql, params);
  return rows;
}

export async function queryOne<T extends RowDataPacket>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await query<T[]>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export async function execute(
  sql: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params: any[] = []
): Promise<ResultSetHeader> {
  const [result] = await pool.execute<ResultSetHeader>(sql, params);
  return result;
}
