export type InventoryHealthFilter =
  | 'ALL'
  | 'LOW_STOCK'
  | 'OUT_OF_STOCK'
  | 'EXPIRING_SOON'
  | 'EXPIRED'
  | 'HEALTHY';

export interface InventoryFilterableRecord {
  id: number;
  productId: number;
  variantId?: number | null;
  productName: string;
  sku: string;
  brandName: string;
  categoryName: string;
  petType?: string;
  basePrice?: number;
  discountedPrice?: number | null;
  isActive?: boolean;
  availableStock: number;
  reservedStock: number;
  minThreshold: number;
  criticalThreshold?: number;
  stockStatus?: string;
  isLowStock: boolean;
  nearestExpiryDate?: string | null;
  daysUntilExpiry?: number | null;
  expiryStatus?: string | null;
  activeBatchCount?: number;
  expiredBatchCount?: number;
  expiredUnits?: number;
}

export type InventorySortOption =
  | 'stock-asc'
  | 'stock-desc'
  | 'name-asc'
  | 'name-desc'
  | 'brand-asc'
  | 'brand-desc'
  | 'price-asc'
  | 'price-desc';

export type InventoryStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

export interface InventoryFilterState {
  selectedBrand: string;
  selectedCategory: string;
  statusFilter?: InventoryStatusFilter;
  healthFilter?: InventoryHealthFilter;
  searchQuery: string;
  showLowStockOnly: boolean;
  sortBy: InventorySortOption;
}

export const UNASSIGNED_LABEL = 'Unassigned';

export function normalizeFilterLabel(value: string | null | undefined): string {
  if (typeof value !== 'string') return UNASSIGNED_LABEL;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : UNASSIGNED_LABEL;
}

export function extractUniqueFilterOptions(values: ReadonlyArray<string | null | undefined>): string[] {
  const map = new Map<string, string>();
  for (const raw of values) {
    const label = normalizeFilterLabel(raw);
    const key = label.toLowerCase();
    if (!map.has(key)) {
      map.set(key, label);
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a === UNASSIGNED_LABEL && b !== UNASSIGNED_LABEL) return 1;
    if (b === UNASSIGNED_LABEL && a !== UNASSIGNED_LABEL) return -1;
    return a.localeCompare(b, undefined, { sensitivity: 'base' });
  });
}

/**
 * Filters and sorts inventory records.
 * Search is strictly restricted to Product Name and Product SKU only
 * (partial, case-insensitive). Never searches brand, category, ID, or description.
 */
export function filterAndSortInventory<T extends InventoryFilterableRecord>(
  items: ReadonlyArray<T>,
  state: InventoryFilterState
): T[] {
  const seenIds = new Set<number>();
  const deduped: T[] = [];
  for (const item of items) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    deduped.push(item);
  }

  let list = deduped;

  if (state.showLowStockOnly) {
    list = list.filter(i => i.isLowStock);
  }

  if (state.healthFilter === 'LOW_STOCK') {
    list = list.filter(i => i.availableStock > 0 && i.availableStock <= i.minThreshold);
  } else if (state.healthFilter === 'OUT_OF_STOCK') {
    list = list.filter(i => i.availableStock <= 0);
  } else if (state.healthFilter === 'EXPIRING_SOON') {
    list = list.filter(
      i =>
        typeof i.daysUntilExpiry === 'number' &&
        i.daysUntilExpiry >= 0 &&
        i.daysUntilExpiry <= 90
    );
  } else if (state.healthFilter === 'EXPIRED') {
    list = list.filter(i => (i.expiredBatchCount ?? 0) > 0 || i.expiryStatus === 'EXPIRED');
  } else if (state.healthFilter === 'HEALTHY') {
    list = list.filter(
      i =>
        i.availableStock > i.minThreshold &&
        (i.expiredBatchCount ?? 0) === 0 &&
        (i.daysUntilExpiry === null || i.daysUntilExpiry === undefined || i.daysUntilExpiry > 90)
    );
  }

  if (state.statusFilter === 'ACTIVE') {
    list = list.filter(i => i.isActive !== false);
  } else if (state.statusFilter === 'INACTIVE') {
    list = list.filter(i => i.isActive === false);
  }

  const brandFilter = (state.selectedBrand || 'ALL').trim();
  if (brandFilter && brandFilter.toUpperCase() !== 'ALL') {
    const targetBrand = brandFilter.toLowerCase();
    list = list.filter(i => normalizeFilterLabel(i.brandName).toLowerCase() === targetBrand);
  }

  const categoryFilter = (state.selectedCategory || 'ALL').trim();
  if (categoryFilter && categoryFilter.toUpperCase() !== 'ALL') {
    const targetCategory = categoryFilter.toLowerCase();
    list = list.filter(i => normalizeFilterLabel(i.categoryName).toLowerCase() === targetCategory);
  }

  const q = (state.searchQuery || '').trim().toLowerCase();
  if (q.length > 0) {
    list = list.filter(i => {
      const nameMatch = typeof i.productName === 'string' && i.productName.toLowerCase().includes(q);
      const skuMatch = typeof i.sku === 'string' && i.sku.toLowerCase().includes(q);
      return nameMatch || skuMatch;
    });
  }

  const sorted = [...list];
  switch (state.sortBy) {
    case 'stock-asc':
      return sorted.sort((a, b) => a.availableStock - b.availableStock);
    case 'stock-desc':
      return sorted.sort((a, b) => b.availableStock - a.availableStock);
    case 'name-asc':
      return sorted.sort((a, b) => (a.productName || '').localeCompare(b.productName || ''));
    case 'name-desc':
      return sorted.sort((a, b) => (b.productName || '').localeCompare(a.productName || ''));
    case 'brand-asc':
      return sorted.sort((a, b) => normalizeFilterLabel(a.brandName).localeCompare(normalizeFilterLabel(b.brandName)));
    case 'brand-desc':
      return sorted.sort((a, b) => normalizeFilterLabel(b.brandName).localeCompare(normalizeFilterLabel(a.brandName)));
    case 'price-asc':
      return sorted.sort((a, b) => Number(a.discountedPrice ?? a.basePrice ?? 0) - Number(b.discountedPrice ?? b.basePrice ?? 0));
    case 'price-desc':
      return sorted.sort((a, b) => Number(b.discountedPrice ?? b.basePrice ?? 0) - Number(a.discountedPrice ?? a.basePrice ?? 0));
    default:
      return sorted;
  }
}
