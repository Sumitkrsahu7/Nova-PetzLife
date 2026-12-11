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

  const dp = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export interface SearchableProductFields {
  name: string;
  description?: string | null;
  sku?: string | null;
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

  let score = 0;

  // Phrase & prefix boosts
  if (name === q) score += 150;
  else if (name.startsWith(q)) score += 90;
  else if (name.includes(q)) score += 60;

  if (sku === q) score += 140;
  if (brand === q || brand.startsWith(q)) score += 50;
  if (category === q || category.includes(q)) score += 40;

  const tokens = tokenizeQuery(q);
  if (tokens.length === 0) return score;

  const nameWords = name.split(/[^a-z0-9]+/).filter(Boolean);
  const metaWords = `${brand} ${category} ${petType} ${lifeStage} ${productType}`
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  let matchedTokens = 0;

  for (const tok of tokens) {
    let tokScore = 0;

    if (name.includes(tok)) {
      tokScore = Math.max(tokScore, nameWords.includes(tok) ? 30 : 22);
    }
    if (
      brand.includes(tok) ||
      category.includes(tok) ||
      petType.includes(tok) ||
      lifeStage.includes(tok) ||
      productType.includes(tok)
    ) {
      tokScore = Math.max(tokScore, 20);
    }
    if (desc.includes(tok) || sku.includes(tok)) {
      tokScore = Math.max(tokScore, 10);
    }

    // Typo tolerance / fuzzy match if no direct substring hit
    if (tokScore === 0 && tok.length >= 3) {
      const maxDist = tok.length >= 6 ? 2 : 1;
      for (const w of nameWords) {
        if (Math.abs(w.length - tok.length) <= maxDist && levenshtein(tok, w) <= maxDist) {
          tokScore = Math.max(tokScore, 14);
          break;
        }
      }
      if (tokScore === 0) {
        for (const w of metaWords) {
          if (Math.abs(w.length - tok.length) <= maxDist && levenshtein(tok, w) <= maxDist) {
            tokScore = Math.max(tokScore, 11);
            break;
          }
        }
      }
    }

    if (tokScore > 0) {
      matchedTokens += 1;
      score += tokScore;
    }
  }

  // Bonus when ALL query tokens match
  if (matchedTokens === tokens.length && tokens.length > 1) {
    score += 35;
  }

  if (score > 0 && p.isFeatured) {
    score += 3;
  }

  return score;
}
