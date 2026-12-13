import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { badRequest, notFound } from "@/lib/api-response";

const MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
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
        },
      });
    } catch {
      // Try next candidate directory
    }
  }

  return notFound("Image not found");
}
