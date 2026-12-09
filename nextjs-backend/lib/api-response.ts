import { NextResponse } from "next/server";

export interface ApiEnvelope<T = unknown> {
  success: boolean;
  message: string;
  data: T | null;
}

export function ok<T>(data: T, message = "Success", status = 200) {
  return NextResponse.json<ApiEnvelope<T>>(
    { success: true, message, data },
    { status }
  );
}

export function created<T>(data: T, message = "Created") {
  return ok(data, message, 201);
}

export function fail(message: string, status = 400, data: unknown = null) {
  return NextResponse.json<ApiEnvelope<unknown>>(
    { success: false, message, data },
    { status }
  );
}

export function badRequest(message = "Invalid request", data: unknown = null) {
  return fail(message, 400, data);
}

export function unauthorized(message = "Authentication required") {
  return fail(message, 401);
}

export function forbidden(message = "Access denied") {
  return fail(message, 403);
}

export function notFound(message = "Resource not found") {
  return fail(message, 404);
}

export function serverError(message = "Internal server error") {
  return fail(message, 500);
}

export function parseSafeInt(
  raw: string | null,
  fallback: number,
  min: number,
  max: number
): number {
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}
