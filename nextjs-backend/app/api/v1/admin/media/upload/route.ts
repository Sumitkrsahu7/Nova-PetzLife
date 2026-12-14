import { NextRequest } from "next/server";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";

const ALLOWED_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/pjpeg": "jpg",
  "image/png": "png",
  "image/x-png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const EXT_FALLBACK: Record<string, string> = {
  ".jpg": "jpg",
  ".jpeg": "jpg",
  ".jfif": "jpg",
  ".png": "png",
  ".webp": "webp",
  ".gif": "gif",
};

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function detectImageSignature(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf.subarray(0, 4).toString("ascii") === "GIF8") return "gif";
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "PRODUCT_CREATE",
    "PRODUCT_EDIT",
    "MANAGE_PRODUCTS",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return badRequest("Image file is required");
    }

    if (file.size <= 0 || file.size > MAX_BYTES) {
      return badRequest("Image size must be between 1 byte and 5 MB");
    }

    const mimeExt = ALLOWED_EXT[(file.type || "").toLowerCase()];
    const nameExt = EXT_FALLBACK[path.extname(file.name || "").toLowerCase()];
    const buf = Buffer.from(await file.arrayBuffer());
    const sigExt = detectImageSignature(buf);

    const ext = sigExt || mimeExt || nameExt;
    if (!ext || !sigExt) {
      return badRequest("Unsupported or corrupted image file. Only valid JPG, PNG, WEBP, and GIF images are allowed.");
    }

    const primaryDir =
      process.env.MEDIA_UPLOAD_DIR?.trim() ||
      path.join(process.cwd(), "uploads", "products");
    const fallbackDir = path.join(os.tmpdir(), "nova-petzlife-uploads", "products");

    let uploadDir = primaryDir;
    try {
      await fs.mkdir(uploadDir, { recursive: true });
    } catch {
      uploadDir = fallbackDir;
      await fs.mkdir(uploadDir, { recursive: true });
    }

    const filename = `prod-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`;
    try {
      await fs.writeFile(path.join(uploadDir, filename), buf);
    } catch {
      if (uploadDir !== fallbackDir) {
        uploadDir = fallbackDir;
        await fs.mkdir(uploadDir, { recursive: true });
        await fs.writeFile(path.join(uploadDir, filename), buf);
      } else {
        throw new Error("Unable to write uploaded image file");
      }
    }

    const publicApiBase = process.env.PUBLIC_API_URL?.trim().replace(/\/+$/, "");
    let url = `/api/v1/media/products/${filename}`;
    if (publicApiBase) {
      url = `${publicApiBase}/api/v1/media/products/${filename}`;
    } else {
      const trustedHosts = new Set([
        "localhost:8080",
        "127.0.0.1:8080",
        "nova-petzlife.onrender.com",
        "novapetzlife.com",
        "admin.novapetzlife.com",
        ...(process.env.ALLOWED_HOSTS || "")
          .split(",")
          .map((h) => h.trim().toLowerCase())
          .filter(Boolean),
      ]);
      const candidateHost = (request.headers.get("host") || "").trim().toLowerCase();
      if (trustedHosts.has(candidateHost)) {
        const proto =
          candidateHost.startsWith("localhost:") || candidateHost.startsWith("127.0.0.1:")
            ? "http"
            : "https";
        url = `${proto}://${candidateHost}/api/v1/media/products/${filename}`;
      }
    }

    return ok({ url, filename, size: file.size }, "Image uploaded successfully");
  } catch (err) {
    console.error("Admin media upload error:", err);
    return serverError("Failed to upload image");
  }
}
