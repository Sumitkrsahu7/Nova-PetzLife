export const MAX_VARIANT_COMBINATIONS = 50;

export interface WizardOptionGroup {
  name: string;
  values: string[];
  draftValue?: string;
}

export interface WizardCombinationPreview {
  key: string;
  label: string;
  attributes: Record<string, string>;
  excluded: boolean;
  alreadyExists: boolean;
}

export interface WizardVariantRow {
  id?: number | null;
  sku: string;
  variantName: string;
  attributes: Record<string, string>;
  mrp: number;
  sellingPrice: number;
  stock: number;
  imageUrl?: string | null;
  isActive: boolean;
  orderRefCount?: number;
  selected?: boolean;
}

export function buildComboKey(attrs: Record<string, string>): string {
  return Object.entries(attrs || {})
    .map(([k, v]) => [k.trim().toLowerCase(), String(v || '').trim().toLowerCase()] as const)
    .filter(([k, v]) => k && v)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, v]) => `${k}=${v}`)
    .join('|');
}

export function validateOptionName(
  options: WizardOptionGroup[],
  index: number,
  rawName: string
): { ok: boolean; error?: string; normalized: string } {
  const normalized = rawName.trim();
  if (!normalized) {
    return { ok: false, error: 'Option name cannot be empty.', normalized: '' };
  }
  const lower = normalized.toLowerCase();
  const dup = options.some((o, i) => i !== index && o.name.trim().toLowerCase() === lower);
  if (dup) {
    return { ok: false, error: `Option "${normalized}" already exists.`, normalized };
  }
  return { ok: true, normalized };
}

export function addOptionValueChip(
  option: WizardOptionGroup,
  rawValue: string
): { ok: boolean; error?: string; values: string[] } {
  const val = rawValue.trim();
  if (!val) {
    return { ok: false, error: 'Choice value cannot be empty.', values: option.values };
  }
  const lower = val.toLowerCase();
  if (option.values.some((v) => v.trim().toLowerCase() === lower)) {
    return {
      ok: false,
      error: `"${val}" is already added under ${option.name || 'this option'}.`,
      values: option.values,
    };
  }
  return { ok: true, values: [...option.values, val] };
}

export function computeTotalCombinationsCount(options: WizardOptionGroup[]): number {
  const valid = options.filter((o) => o.name.trim().length > 0 && o.values.length > 0);
  if (valid.length === 0) return 0;
  return valid.reduce((acc, o) => acc * o.values.length, 1);
}

export function buildCombinationPreviews(
  options: WizardOptionGroup[],
  existingVariants: WizardVariantRow[],
  previouslyExcludedKeys: Set<string> = new Set()
): { combinations: WizardCombinationPreview[]; totalCount: number; exceedsLimit: boolean } {
  const valid = options
    .map((o) => ({ name: o.name.trim(), values: o.values.map((v) => v.trim()).filter(Boolean) }))
    .filter((o) => o.name.length > 0 && o.values.length > 0);

  if (valid.length === 0) {
    return { combinations: [], totalCount: 0, exceedsLimit: false };
  }

  const totalCount = valid.reduce((acc, o) => acc * o.values.length, 1);
  if (totalCount > MAX_VARIANT_COMBINATIONS) {
    return { combinations: [], totalCount, exceedsLimit: true };
  }

  const existingKeys = new Set(existingVariants.map((v) => buildComboKey(v.attributes)));
  let acc: Array<Record<string, string>> = [{}];
  for (const attr of valid) {
    const next: Array<Record<string, string>> = [];
    for (const prefix of acc) {
      for (const val of attr.values) {
        next.push({ ...prefix, [attr.name]: val });
      }
    }
    acc = next;
  }

  const combinations: WizardCombinationPreview[] = acc.map((attrs) => {
    const key = buildComboKey(attrs);
    return {
      key,
      label: Object.values(attrs).join(' / '),
      attributes: attrs,
      excluded: previouslyExcludedKeys.has(key),
      alreadyExists: existingKeys.has(key),
    };
  });

  return { combinations, totalCount, exceedsLimit: false };
}

export function applyCombinationsToVariants(params: {
  previews: WizardCombinationPreview[];
  existingVariants: WizardVariantRow[];
  baseSku: string;
  defaultMrp: number;
  defaultSellingPrice: number;
  mode: 'preserve' | 'replace-unreferenced';
}): { variants: WizardVariantRow[]; addedCount: number; skippedReferencedCount: number } {
  const { previews, existingVariants, baseSku, defaultMrp, defaultSellingPrice, mode } = params;
  const activePreviews = previews.filter((p) => !p.excluded);
  const existingByKey = new Map<string, WizardVariantRow>();
  for (const ev of existingVariants) {
    existingByKey.set(buildComboKey(ev.attributes), ev);
  }

  const result: WizardVariantRow[] = [];
  let addedCount = 0;
  let skippedReferencedCount = 0;

  if (mode === 'preserve') {
    result.push(...existingVariants);
    const seen = new Set(existingVariants.map((v) => buildComboKey(v.attributes)));
    for (const p of activePreviews) {
      if (seen.has(p.key)) continue;
      seen.add(p.key);
      result.push(createDefaultVariantRow(p, baseSku, defaultMrp, defaultSellingPrice, result.length + 1));
      addedCount++;
    }
    return { variants: result, addedCount, skippedReferencedCount };
  }

  // replace-unreferenced: keep referenced existing variants intact, replace only unreferenced ones
  const activeKeys = new Set(activePreviews.map((p) => p.key));
  for (const ev of existingVariants) {
    const key = buildComboKey(ev.attributes);
    if ((ev.orderRefCount || 0) > 0 && !activeKeys.has(key)) {
      result.push(ev);
      skippedReferencedCount++;
    }
  }

  for (const p of activePreviews) {
    const existing = existingByKey.get(p.key);
    if (existing) {
      result.push(existing);
    } else {
      result.push(createDefaultVariantRow(p, baseSku, defaultMrp, defaultSellingPrice, result.length + 1));
      addedCount++;
    }
  }

  return { variants: result, addedCount, skippedReferencedCount };
}

function createDefaultVariantRow(
  p: WizardCombinationPreview,
  baseSku: string,
  defaultMrp: number,
  defaultSellingPrice: number,
  fallbackNum: number
): WizardVariantRow {
  const suffix = Object.values(p.attributes)
    .map((v) => v.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase())
    .filter(Boolean)
    .join('-');
  const safeSelling = defaultSellingPrice > 0 ? defaultSellingPrice : 100;
  const safeMrp = defaultMrp >= safeSelling ? defaultMrp : safeSelling;

  return {
    id: null,
    sku: `${baseSku || 'SKU'}-${suffix || fallbackNum}`,
    variantName: p.label,
    attributes: { ...p.attributes },
    mrp: safeMrp,
    sellingPrice: safeSelling,
    stock: 0,
    imageUrl: null,
    isActive: true,
    orderRefCount: 0,
    selected: false,
  };
}

export type BulkEditAction =
  | { type: 'SET_SELLING_PRICE'; value: number }
  | { type: 'SET_MRP'; value: number }
  | { type: 'SET_STOCK'; value: number }
  | { type: 'SET_ACTIVE'; value: boolean }
  | { type: 'GENERATE_SKUS'; baseSku: string };

export function applyBulkEditToVariants(
  variants: WizardVariantRow[],
  action: BulkEditAction
): { ok: boolean; error?: string; variants: WizardVariantRow[]; updatedCount: number } {
  const selectedCount = variants.filter((v) => v.selected).length;
  if (selectedCount === 0) {
    return { ok: false, error: 'Select at least one variant first.', variants, updatedCount: 0 };
  }

  if (action.type === 'SET_SELLING_PRICE') {
    if (!Number.isFinite(action.value) || action.value <= 0) {
      return { ok: false, error: 'Bulk selling price must be greater than 0.', variants, updatedCount: 0 };
    }
    const bad = variants.find((v) => v.selected && v.mrp < action.value);
    if (bad) {
      return {
        ok: false,
        error: `Variant "${bad.variantName || bad.sku}" has MRP ₹${bad.mrp}, which is lower than ₹${action.value}.`,
        variants,
        updatedCount: 0,
      };
    }
  }

  if (action.type === 'SET_MRP') {
    if (!Number.isFinite(action.value) || action.value <= 0) {
      return { ok: false, error: 'Bulk MRP must be greater than 0.', variants, updatedCount: 0 };
    }
    const bad = variants.find((v) => v.selected && action.value < v.sellingPrice);
    if (bad) {
      return {
        ok: false,
        error: `Variant "${bad.variantName || bad.sku}" has selling price ₹${bad.sellingPrice}, which exceeds MRP ₹${action.value}.`,
        variants,
        updatedCount: 0,
      };
    }
  }

  if (action.type === 'SET_STOCK') {
    if (!Number.isInteger(action.value) || action.value < 0) {
      return { ok: false, error: 'Bulk stock must be a non-negative whole number.', variants, updatedCount: 0 };
    }
  }

  let updatedCount = 0;
  const next = variants.map((v, idx) => {
    if (!v.selected) return v;
    updatedCount++;
    switch (action.type) {
      case 'SET_SELLING_PRICE':
        return { ...v, sellingPrice: action.value };
      case 'SET_MRP':
        return { ...v, mrp: action.value };
      case 'SET_STOCK':
        return { ...v, stock: action.value };
      case 'SET_ACTIVE':
        return { ...v, isActive: action.value };
      case 'GENERATE_SKUS': {
        const suffix = Object.values(v.attributes || {})
          .map((val) => val.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase())
          .filter(Boolean)
          .join('-');
        const prefix = (action.baseSku || 'SKU').trim().toUpperCase();
        return { ...v, sku: `${prefix}-${suffix || idx + 1}` };
      }
    }
  });

  return { ok: true, variants: next, updatedCount };
}
