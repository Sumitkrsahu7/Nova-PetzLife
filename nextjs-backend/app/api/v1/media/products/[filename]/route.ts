import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { badRequest, notFound } from "@/lib/api-response";
import { getMediaAssetFromDb } from "@/lib/media-storage";

const MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".heif": "image/heif",
};

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;
  if (
    !/^[a-zA-Z0-9._-]+$/.test(filename) ||
    filename.includes("..") ||
    filename.startsWith(".")
  ) {
    return badRequest("Invalid filename");
  }

  const ext = path.extname(filename).toLowerCase();
  const contentType = MIME[ext];
  if (!contentType) {
    return notFound("File not found");
  }

  const candidateDirs = [
    process.env.MEDIA_UPLOAD_DIR?.trim(),
    path.join(process.cwd(), "uploads", "products"),
    path.join(os.tmpdir(), "nova-petzlife-uploads", "products"),
  ].filter((d): d is string => Boolean(d));

  for (const dir of candidateDirs) {
    try {
      const data = await fs.readFile(path.join(dir, filename));
      return new NextResponse(new Uint8Array(data), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      // Try next candidate directory
    }
  }

  try {
    const dbAsset = await getMediaAssetFromDb(filename);
    if (dbAsset) {
      return new NextResponse(new Uint8Array(dbAsset.data), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
  } catch (err) {
    console.error("Media DB fallback read error:", err);
  }

  return notFound("Image not found");
}
