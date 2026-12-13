import { ok, serverError } from "@/lib/api-response";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface BannerRow extends RowDataPacket {
  id: number;
  title: string;
  subtitle: string | null;
  description: string | null;
  image_url: string;
  mobile_image_url: string | null;
  cta_text: string | null;
  cta_destination: string | null;
  secondary_cta_text: string | null;
  secondary_cta_destination: string | null;
  theme_key: string | null;
  display_order: number;
  is_active: number;
}

export async function GET() {
  try {
    const rows = await query<BannerRow[]>(
      `SELECT id, title, subtitle, description, image_url, mobile_image_url,
              cta_text, cta_destination, secondary_cta_text, secondary_cta_destination,
              theme_key, display_order, is_active
       FROM hero_banners
       WHERE is_active = 1
       ORDER BY display_order ASC, id ASC`
    );

    const data = rows.map((b) => ({
      id: Number(b.id),
      title: b.title,
      subtitle: b.subtitle,
      description: b.description,
      imageUrl: b.image_url,
      mobileImageUrl: b.mobile_image_url,
      ctaText: b.cta_text,
      ctaDestination: b.cta_destination,
      secondaryCtaText: b.secondary_cta_text,
      secondaryCtaDestination: b.secondary_cta_destination,
      themeKey: b.theme_key,
      displayOrder: Number(b.display_order || 0),
      isActive: Boolean(b.is_active),
    }));

    return ok(data, "Active hero banners fetched");
  } catch (err) {
    console.error("Banners error:", err);
    return serverError("Failed to fetch banners");
  }
}
