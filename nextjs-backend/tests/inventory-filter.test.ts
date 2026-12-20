import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  UNASSIGNED_LABEL,
  normalizeFilterLabel,
  extractUniqueFilterOptions,
  filterAndSortInventory,
  type InventoryFilterableRecord,
  type InventoryFilterState,
} from '../../admin/src/app/pages/inventory/inventory-filter.util';

const SAMPLE_ITEMS: InventoryFilterableRecord[] = [
  {
    id: 1,
    productId: 101,
    productName: 'Royal Canin Maxi Adult Dog Food',
    sku: 'RC-MAXI-4KG',
    brandName: 'Royal Canin',
    categoryName: 'Dog Food',
    availableStock: 12,
    reservedStock: 2,
    minThreshold: 5,
    isLowStock: false,
  },
  {
    id: 2,
    productId: 102,
    productName: 'Vet Solution Canine Recovery',
    sku: 'MN-REC-150G',
    brandName: 'Monge',
    categoryName: 'Dog Food',
    availableStock: 2,
    reservedStock: 0,
    minThreshold: 5,
    isLowStock: true,
  },
  {
    id: 3,
    productId: 103,
    productName: 'Gentle Coat Cat Shampoo',
    sku: 'AP-SHP-250ML',
    brandName: 'All4Pets',
    categoryName: 'Grooming',
    availableStock: 0,
    reservedStock: 0,
    minThreshold: 3,
    isLowStock: true,
  },
  {
    id: 4,
    productId: 104,
    productName: 'Interactive Feather Wand',
    sku: 'UNB-TOY-01',
    brandName: '',
    categoryName: '   ',
    availableStock: 25,
    reservedStock: 1,
    minThreshold: 5,
    isLowStock: false,
  },
  {
    id: 5,
    productId: 105,
    productName: 'Royal Canin Kitten Wet Pouch',
    sku: 'RC-KIT-85G',
    brandName: 'royal canin',
    categoryName: 'Cat Food',
    availableStock: 4,
    reservedStock: 0,
    minThreshold: 6,
    isLowStock: true,
  },
];

const DEFAULT_STATE: InventoryFilterState = {
  selectedBrand: 'ALL',
  selectedCategory: 'ALL',
  searchQuery: '',
  showLowStockOnly: false,
  sortBy: 'stock-asc',
};

describe('inventory-filter.util', () => {
  it('normalizeFilterLabel trims valid labels and maps missing/empty values to Unassigned', () => {
    assert.equal(normalizeFilterLabel('  Monge  '), 'Monge');
    assert.equal(normalizeFilterLabel(''), UNASSIGNED_LABEL);
    assert.equal(normalizeFilterLabel('   '), UNASSIGNED_LABEL);
    assert.equal(normalizeFilterLabel(null), UNASSIGNED_LABEL);
    assert.equal(normalizeFilterLabel(undefined), UNASSIGNED_LABEL);
  });

  it('extractUniqueFilterOptions deduplicates case-insensitively, sorts alphabetically, and places Unassigned last', () => {
    const brands = extractUniqueFilterOptions([
      'Monge',
      '',
      'royal canin',
      'Royal Canin',
      'All4Pets',
      null,
      '   ',
    ]);
    assert.deepEqual(brands, ['All4Pets', 'Monge', 'royal canin', UNASSIGNED_LABEL]);

    const categories = extractUniqueFilterOptions([
      'Grooming',
      'Dog Food',
      'dog food',
      undefined,
      'Cat Food',
    ]);
    assert.deepEqual(categories, ['Cat Food', 'Dog Food', 'Grooming', UNASSIGNED_LABEL]);
  });

  it('filters by Brand accurately including Unassigned and case-insensitive matching', () => {
    const rc = filterAndSortInventory(SAMPLE_ITEMS, {
      ...DEFAULT_STATE,
      selectedBrand: 'Royal Canin',
    });
    assert.deepEqual(
      rc.map(i => i.id),
      [5, 1]
    );

    const unassigned = filterAndSortInventory(SAMPLE_ITEMS, {
      ...DEFAULT_STATE,
      selectedBrand: UNASSIGNED_LABEL,
    });
    assert.deepEqual(
      unassigned.map(i => i.id),
      [4]
    );
  });

  it('filters by Category accurately including Unassigned', () => {
    const dogFood = filterAndSortInventory(SAMPLE_ITEMS, {
      ...DEFAULT_STATE,
      selectedCategory: 'Dog Food',
    });
    assert.deepEqual(
      dogFood.map(i => i.id),
      [2, 1]
    );

    const unassigned = filterAndSortInventory(SAMPLE_ITEMS, {
      ...DEFAULT_STATE,
      selectedCategory: UNASSIGNED_LABEL,
    });
    assert.deepEqual(
      unassigned.map(i => i.id),
      [4]
    );
  });

  it('restricts search STRICTLY to Product Name and SKU (partial, case-insensitive)', () => {
    // Matches product name
    const byName = filterAndSortInventory(SAMPLE_ITEMS, {
      ...DEFAULT_STATE,
      searchQuery: 'feather',
    });
    assert.deepEqual(
      byName.map(i => i.id),
      [4]
    );

    // Matches SKU
    const bySku = filterAndSortInventory(SAMPLE_ITEMS, {
      ...DEFAULT_STATE,
      searchQuery: 'mn-rec',
    });
    assert.deepEqual(
      bySku.map(i => i.id),
      [2]
    );

    // Brand-only term MUST NOT match (Monge is not in name or SKU)
    const byBrandOnly = filterAndSortInventory(SAMPLE_ITEMS, {
      ...DEFAULT_STATE,
      searchQuery: 'monge',
    });
    assert.equal(byBrandOnly.length, 0);

    // Brand-only term All4Pets MUST NOT match
    const byBrandOnly2 = filterAndSortInventory(SAMPLE_ITEMS, {
      ...DEFAULT_STATE,
      searchQuery: 'all4pets',
    });
    assert.equal(byBrandOnly2.length, 0);

    // Category-only term Grooming MUST NOT match
    const byCategoryOnly = filterAndSortInventory(SAMPLE_ITEMS, {
      ...DEFAULT_STATE,
      searchQuery: 'grooming',
    });
    assert.equal(byCategoryOnly.length, 0);

    // Product ID MUST NOT match
    const byProductId = filterAndSortInventory(SAMPLE_ITEMS, {
      ...DEFAULT_STATE,
      searchQuery: '103',
    });
    assert.equal(byProductId.length, 0);
  });

  it('combines Brand, Category, Search, and Low Stock Only together without resetting each other', () => {
    const combined = filterAndSortInventory(SAMPLE_ITEMS, {
      selectedBrand: 'Royal Canin',
      selectedCategory: 'Cat Food',
      searchQuery: 'kit',
      showLowStockOnly: true,
      sortBy: 'stock-asc',
    });
    assert.deepEqual(
      combined.map(i => i.id),
      [5]
    );

    // Changing only search keeps Brand/Category/LowStock active
    const narrowed = filterAndSortInventory(SAMPLE_ITEMS, {
      selectedBrand: 'Royal Canin',
      selectedCategory: 'Cat Food',
      searchQuery: 'maxi',
      showLowStockOnly: true,
      sortBy: 'stock-asc',
    });
    assert.equal(narrowed.length, 0);
  });

  it('deduplicates records with duplicate inventory IDs', () => {
    const withDupes = [SAMPLE_ITEMS[0], SAMPLE_ITEMS[0], SAMPLE_ITEMS[1]];
    const result = filterAndSortInventory(withDupes, DEFAULT_STATE);
    assert.deepEqual(
      result.map(i => i.id),
      [2, 1]
    );
  });

  it('supports all 4 sort options accurately', () => {
    assert.deepEqual(
      filterAndSortInventory(SAMPLE_ITEMS, { ...DEFAULT_STATE, sortBy: 'stock-asc' }).map(i => i.id),
      [3, 2, 5, 1, 4]
    );
    assert.deepEqual(
      filterAndSortInventory(SAMPLE_ITEMS, { ...DEFAULT_STATE, sortBy: 'stock-desc' }).map(i => i.id),
      [4, 1, 5, 2, 3]
    );
    assert.deepEqual(
      filterAndSortInventory(SAMPLE_ITEMS, { ...DEFAULT_STATE, sortBy: 'name-asc' }).map(i => i.id),
      [3, 4, 5, 1, 2]
    );
    assert.deepEqual(
      filterAndSortInventory(SAMPLE_ITEMS, { ...DEFAULT_STATE, sortBy: 'name-desc' }).map(i => i.id),
      [2, 1, 5, 4, 3]
    );
  });
});
