import { NextRequest, NextResponse } from "next/server";

const DEFAULT_ORIGINS = [
  ...(process.env.NODE_ENV === "production"
    ? []
    : ["http://localhost:4200", "http://localhost:4201"]),
  "https://nova-petzlife-frontend.onrender.com",
  "https://nova-petzlife-admin.onrender.com",
  "https://nova-petzlife.onrender.com",
  "https://novapetzlife.com",
  "https://www.novapetzlife.com",
  "https://admin.novapetzlife.com",
];

function getAllowedOrigins(): string[] {
  const raw =
    process.env.APP_CORS_ALLOWED_ORIGINS ||
    process.env.CORS_ALLOWED_ORIGINS ||
    process.env.ALLOWED_ORIGINS;
  if (!raw) return DEFAULT_ORIGINS;
  const fromEnv = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ORIGINS, ...fromEnv]));
}

export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin");
  const allowedOrigins = getAllowedOrigins();
  const isAllowedOrigin = origin && allowedOrigins.includes(origin);

  if (request.method === "OPTIONS") {
    const response = new NextResponse(null, { status: 204 });
    if (isAllowedOrigin) {
      response.headers.set("Access-Control-Allow-Origin", origin);
      response.headers.set("Access-Control-Allow-Credentials", "true");
    }
    response.headers.set(
      "Access-Control-Allow-Methods",
      "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    );
    response.headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-Requested-With, Accept, Origin, X-Session-Token, X-Guest-Access-Token, X-Refresh-Token, X-Auth-Portal"
    );
    response.headers.set("Vary", "Origin");
    response.headers.set("Access-Control-Max-Age", "86400");
    return response;
  }

  if (
    ["POST", "PUT", "PATCH", "DELETE"].includes(request.method) &&
    !request.nextUrl.pathname.startsWith("/api/v1/payments/webhook") &&
    !request.nextUrl.pathname.startsWith("/api/v1/auth/login") &&
    !request.nextUrl.pathname.startsWith("/api/v1/auth/register") &&
    !request.nextUrl.pathname.startsWith("/api/v1/auth/forgot-password") &&
    !request.nextUrl.pathname.startsWith("/api/v1/auth/reset-password")
  ) {
    const hasAuthCookie = Boolean(
      request.cookies.get("nova_cust_at")?.value ||
        request.cookies.get("nova_admin_at")?.value ||
        request.cookies.get("nova_cust_rt")?.value ||
        request.cookies.get("nova_admin_rt")?.value
    );
    const hasBearer = Boolean(
      request.headers.get("authorization")?.startsWith("Bearer ")
    );
    if (hasAuthCookie) {
      const originAllowed = !origin || Boolean(isAllowedOrigin);
      const hasCsrfHeader =
        request.headers.get("x-requested-with") === "XMLHttpRequest";
      if (!originAllowed || (!hasBearer && !hasCsrfHeader)) {
        return NextResponse.json(
          { status: "error", message: "CSRF validation failed" },
          { status: 403 }
        );
      }
    }
  }

  const response = NextResponse.next();
  if (isAllowedOrigin) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Allow-Credentials", "true");
  }
  response.headers.set(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS"
  );
  response.headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Requested-With, Accept, Origin, X-Session-Token, X-Guest-Access-Token, X-Refresh-Token, X-Auth-Portal"
  );
  response.headers.set("Vary", "Origin");
  return response;
}

export const config = {
  matcher: "/api/:path*",
};
