import mysql, { Pool, RowDataPacket, ResultSetHeader } from "mysql2/promise";

declare global {
  // eslint-disable-next-line no-var
  var __novaMysqlPool: Pool | undefined;
}

function parseJdbcMysqlUrl(jdbcUrl: string): {
  host?: string;
  port?: number;
  database?: string;
  useSsl?: boolean;
} {
  try {
    const cleaned = jdbcUrl.replace(/^jdbc:/i, "");
    const u = new URL(cleaned);
    const useSsl = u.searchParams.get("useSSL")?.toLowerCase() === "true";
    return {
      host: u.hostname || undefined,
      port: u.port ? Number(u.port) : 3306,
      database: u.pathname ? u.pathname.replace(/^\//, "") : undefined,
      useSsl,
    };
  } catch {
    return {};
  }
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

  const jdbc = process.env.SPRING_DATASOURCE_URL
    ? parseJdbcMysqlUrl(process.env.SPRING_DATASOURCE_URL)
    : {};

  const host = process.env.DB_HOST || jdbc.host || "localhost";
  const port = Number(process.env.DB_PORT || jdbc.port || 3306);
  const user =
    process.env.DB_USER ||
    process.env.DB_USERNAME ||
    process.env.SPRING_DATASOURCE_USERNAME ||
    "novapetz";
  const password =
    process.env.DB_PASSWORD ||
    process.env.SPRING_DATASOURCE_PASSWORD ||
    "";
  const database =
    process.env.DB_NAME || jdbc.database || "nova_petzlife";
  const useSsl =
    process.env.DB_SSL?.toLowerCase() === "true" || Boolean(jdbc.useSsl);

  return mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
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
