import { NextRequest } from "next/server";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { resolvePublicMediaUrl, saveMediaAssetToDb } from "@/lib/media-storage";

const ALLOWED_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/pjpeg": "jpg",
  "image/png": "png",
  "image/x-png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heic-sequence": "heic",
  "image/heif": "heif",
  "image/heif-sequence": "heif",
};

const EXT_FALLBACK: Record<string, string> = {
  ".jpg": "jpg",
  ".jpeg": "jpg",
  ".jfif": "jpg",
  ".png": "png",
  ".webp": "webp",
  ".gif": "gif",
  ".heic": "heic",
  ".heif": "heif",
};

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx"]);
const HEIF_BRANDS = new Set(["heim", "heis", "hevm", "hevs", "mif1", "msf1"]);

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
  if (buf.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buf.subarray(8, 12).toString("ascii").toLowerCase();
    if (HEIC_BRANDS.has(brand)) return "heic";
    if (HEIF_BRANDS.has(brand)) return "heif";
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
    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_BYTES + 256 * 1024) {
        return badRequest("Upload payload exceeds maximum allowed size (5 MB)");
      }
    }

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
      return badRequest("Unsupported or corrupted image file. Only valid JPG, PNG, WEBP, GIF, and HEIC/HEIF images are allowed.");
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

const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
};

    const filename = `prod-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`;
    const mimeType = EXT_TO_MIME[ext] || "application/octet-stream";

    let diskPath: string | null = null;
    try {
      const target = path.join(uploadDir, filename);
      await fs.writeFile(target, buf);
      diskPath = target;
    } catch {
      if (uploadDir !== fallbackDir) {
        try {
          uploadDir = fallbackDir;
          await fs.mkdir(uploadDir, { recursive: true });
          const target = path.join(uploadDir, filename);
          await fs.writeFile(target, buf);
          diskPath = target;
        } catch {
          diskPath = null;
        }
      }
    }

    try {
      await saveMediaAssetToDb(filename, mimeType, buf);
    } catch (dbErr) {
      if (diskPath) {
        await fs.unlink(diskPath).catch(() => {});
      }
      console.error("Media DB persistence error:", dbErr);
      return serverError("Failed to persist uploaded image");
    }

    const url = resolvePublicMediaUrl(filename, request.headers);

    return ok({ url, filename, size: file.size }, "Image uploaded successfully");
  } catch (err) {
    console.error("Admin media upload error:", err);
    return serverError("Failed to upload image");
  }
}
