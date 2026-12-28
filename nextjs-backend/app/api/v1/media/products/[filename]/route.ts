import { NextRequest } from "next/server";
import { serveProductMedia } from "@/lib/r2-media";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;
  return serveProductMedia(filename);
}
