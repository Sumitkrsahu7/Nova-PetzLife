export interface InventoryFilterableRecord {
  id: number;
  productId: number;
  productName: string;
  sku: string;
  brandName: string;
  categoryName: string;
  availableStock: number;
  reservedStock: number;
  minThreshold: number;
  isLowStock: boolean;
}

export type InventorySortOption = 'stock-asc' | 'stock-desc' | 'name-asc' | 'name-desc';

export interface InventoryFilterState {
  selectedBrand: string;
  selectedCategory: string;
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
    default:
      return sorted;
  }
}
