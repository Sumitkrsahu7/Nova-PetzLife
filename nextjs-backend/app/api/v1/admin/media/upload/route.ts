import { NextRequest } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";

const ALLOWED_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return badRequest("Image file is required");
    }

    const ext = ALLOWED_EXT[file.type.toLowerCase()];
    if (!ext) {
      return badRequest("Only JPG, PNG, WEBP, and GIF images are allowed");
    }

    if (file.size <= 0 || file.size > MAX_BYTES) {
      return badRequest("Image size must be between 1 byte and 5 MB");
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const uploadDir = path.join(process.cwd(), "uploads", "products");
    await fs.mkdir(uploadDir, { recursive: true });

    const filename = `prod-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`;
    await fs.writeFile(path.join(uploadDir, filename), buf);

    const proto = request.headers.get("x-forwarded-proto") || request.nextUrl.protocol.replace(":", "") || "http";
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || request.nextUrl.host;
    const url = `${proto}://${host}/api/v1/media/products/${filename}`;

    return ok({ url, filename, size: file.size }, "Image uploaded successfully");
  } catch (err) {
    console.error("Admin media upload error:", err);
    return serverError("Failed to upload image");
  }
}
