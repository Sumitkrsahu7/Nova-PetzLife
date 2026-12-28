export function tokenizeQuery(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
      const ins = dp[j] + 1;
      const del = dp[j - 1] + 1;
      const sub = prev + cost;
      dp[j] = ins < del ? (ins < sub ? ins : sub) : (del < sub ? del : sub);
      prev = temp;
    }
  }
  return dp[n];
}

export interface SearchableProductFields {
  name: string;
  description?: string | null;
  sku?: string | null;
  barcode?: string | null;
  brandName?: string | null;
  categoryName?: string | null;
  petType?: string | null;
  lifeStage?: string | null;
  productType?: string | null;
  isFeatured?: boolean | number;
}

export function scoreProductMatch(
  p: SearchableProductFields,
  rawQuery: string
): number {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 0;

  const name = (p.name || "").toLowerCase();
  const brand = (p.brandName || "").toLowerCase();
  const category = (p.categoryName || "").toLowerCase();
  const petType = (p.petType || "").toLowerCase();
  const lifeStage = (p.lifeStage || "").toLowerCase();
  const productType = (p.productType || "").toLowerCase();
  const desc = (p.description || "").toLowerCase();
  const sku = (p.sku || "").toLowerCase();
  const barcode = (p.barcode || "").toLowerCase();

  const tokens = tokenizeQuery(q);
  const nameWords = name.split(/[^a-z0-9]+/).filter(Boolean);
  const brandWords = brand.split(/[^a-z0-9]+/).filter(Boolean);
  const metaWords = `${category} ${petType} ${lifeStage} ${productType}`
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  // Strict Hierarchical Tiers:
  // 1. Product Name (10000+)
  // 2. Brand Name (5000 - 9999)
  // 3. Others: SKU, Category, Pet Type, Life Stage, Product Type, Description (1 - 4999)
  let baseTier = 0;

  // --- Tier 1: Product Name ---
  if (name === q) {
    baseTier = 14000;
  } else if (name.startsWith(q)) {
    baseTier = 13000;
  } else if (nameWords.some((w) => w.startsWith(q))) {
    baseTier = 12000;
  } else if (name.includes(q)) {
    baseTier = 11000;
  } else if (tokens.length > 0 && tokens.some((t) => name.includes(t))) {
    baseTier = 10500;
  } else if (
    tokens.length > 0 &&
    tokens.some((tok) => {
      if (tok.length < 3) return false;
      const maxDist = tok.length >= 6 ? 2 : 1;
      return nameWords.some(
        (w) => Math.abs(w.length - tok.length) <= maxDist && levenshtein(tok, w) <= maxDist
      );
    })
  ) {
    baseTier = 10000;
  }

  // --- Tier 2: Brand Name ---
  if (baseTier === 0) {
    if (brand === q) {
      baseTier = 8000;
    } else if (brand.startsWith(q)) {
      baseTier = 7000;
    } else if (brandWords.some((w) => w.startsWith(q))) {
      baseTier = 6500;
    } else if (brand.includes(q)) {
      baseTier = 6000;
    } else if (tokens.length > 0 && tokens.some((t) => brand.includes(t))) {
      baseTier = 5500;
    } else if (
      tokens.length > 0 &&
      tokens.some((tok) => {
        if (tok.length < 3) return false;
        const maxDist = tok.length >= 6 ? 2 : 1;
        return brandWords.some(
          (w) => Math.abs(w.length - tok.length) <= maxDist && levenshtein(tok, w) <= maxDist
        );
      })
    ) {
      baseTier = 5000;
    }
  }

  // --- Tier 3: Other Fields (SKU, Barcode, Category, Pet Type, Life Stage, Product Type, Description) ---
  if (baseTier === 0) {
    if (sku === q || (barcode !== "" && barcode === q)) {
      baseTier = 3500;
    } else if (sku.includes(q) || (barcode !== "" && barcode.includes(q))) {
      baseTier = 3000;
    } else if (category === q || category.startsWith(q)) {
      baseTier = 2500;
    } else if (
      category.includes(q) ||
      petType.includes(q) ||
      lifeStage.includes(q) ||
      productType.includes(q)
    ) {
      baseTier = 2000;
    } else if (desc.includes(q)) {
      baseTier = 1000;
    } else if (tokens.length > 0) {
      const otherText = `${sku} ${category} ${petType} ${lifeStage} ${productType} ${desc}`;
      if (tokens.some((t) => otherText.includes(t))) {
        baseTier = 800;
      } else if (
        tokens.some((tok) => {
          if (tok.length < 3) return false;
          const maxDist = tok.length >= 6 ? 2 : 1;
          return metaWords.some(
            (w) => Math.abs(w.length - tok.length) <= maxDist && levenshtein(tok, w) <= maxDist
          );
        })
      ) {
        baseTier = 400;
      }
    }
  }

  if (baseTier === 0) return 0;

  // Fine-grained tie-breakers within the same tier (max ~300, never crosses tiers)
  let tieBreaker = 0;
  if (tokens.length > 0) {
    const fullText = `${name} ${brand} ${sku} ${category} ${petType} ${lifeStage} ${productType} ${desc}`;
    const matchedTokens = tokens.filter((t) => fullText.includes(t)).length;
    tieBreaker += matchedTokens * 25;
    if (matchedTokens === tokens.length && tokens.length > 1) {
      tieBreaker += 100;
    }
  }
  if (brand && (brand.startsWith(q) || brand.includes(q))) tieBreaker += 30;
  if (p.isFeatured) tieBreaker += 10;

  return baseTier + tieBreaker;
}
