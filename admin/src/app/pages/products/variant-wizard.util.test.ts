import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addOptionValueChip,
  applyBulkEditToVariants,
  applyCombinationsToVariants,
  buildCombinationPreviews,
  computeTotalCombinationsCount,
  MAX_VARIANT_COMBINATIONS,
  validateOptionName,
  WizardOptionGroup,
  WizardVariantRow,
} from './variant-wizard.util';

test('validateOptionName rejects empty and case-insensitive duplicate option names', () => {
  const options: WizardOptionGroup[] = [
    { name: 'Flavour', values: ['Orange'] },
    { name: '', values: [] },
  ];
  assert.equal(validateOptionName(options, 1, '   ').ok, false);
  assert.equal(validateOptionName(options, 1, 'flavour').ok, false);
  const okRes = validateOptionName(options, 1, 'Quantity');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.normalized, 'Quantity');
});

test('addOptionValueChip rejects empty and duplicate values within the same option', () => {
  const opt: WizardOptionGroup = { name: 'Flavour', values: ['Orange', 'Unflavoured'] };
  assert.equal(addOptionValueChip(opt, '  ').ok, false);
  assert.equal(addOptionValueChip(opt, 'orange').ok, false);
  const res = addOptionValueChip(opt, 'Chocolate');
  assert.equal(res.ok, true);
  assert.deepEqual(res.values, ['Orange', 'Unflavoured', 'Chocolate']);
});

test('Combination count and preview handle 3x2=6 and exclude/restore + max limit', () => {
  const options: WizardOptionGroup[] = [
    { name: 'Flavour', values: ['Orange', 'Unflavoured', 'Chocolate'] },
    { name: 'Quantity', values: ['500 g', '1 kg'] },
  ];
  assert.equal(computeTotalCombinationsCount(options), 6);

  const excluded = new Set(['flavour=chocolate|quantity=500 g']);
  const preview = buildCombinationPreviews(options, [], excluded);
  assert.equal(preview.exceedsLimit, false);
  assert.equal(preview.totalCount, 6);
  assert.equal(preview.combinations.length, 6);
  assert.equal(preview.combinations.filter((c) => c.excluded).length, 1);

  // Exceeds MAX_VARIANT_COMBINATIONS guard
  const large: WizardOptionGroup[] = [
    { name: 'A', values: Array.from({ length: 10 }, (_, i) => `A${i}`) },
    { name: 'B', values: Array.from({ length: 6 }, (_, i) => `B${i}`) },
  ];
  const tooMany = buildCombinationPreviews(large, []);
  assert.equal(tooMany.totalCount, 60);
  assert.ok(tooMany.totalCount > MAX_VARIANT_COMBINATIONS);
  assert.equal(tooMany.exceedsLimit, true);
});

test('applyCombinationsToVariants preserves existing prices/SKUs/stock and order-referenced variants', () => {
  const options: WizardOptionGroup[] = [
    { name: 'Flavour', values: ['Orange', 'Chocolate'] },
    { name: 'Quantity', values: ['500 g', '1 kg'] },
  ];
  const existing: WizardVariantRow[] = [
    {
      id: 101,
      sku: 'CUSTOM-OR-500',
      variantName: 'Orange / 500 g',
      attributes: { Flavour: 'Orange', Quantity: '500 g' },
      mrp: 550,
      sellingPrice: 499,
      stock: 12,
      imageUrl: '/img/or500.jpg',
      isActive: true,
      orderRefCount: 2,
    },
  ];
  const preview = buildCombinationPreviews(options, existing);
  const res = applyCombinationsToVariants({
    previews: preview.combinations,
    existingVariants: existing,
    baseSku: 'PF',
    defaultMrp: 600,
    defaultSellingPrice: 500,
    mode: 'preserve',
  });
  assert.equal(res.variants.length, 4);
  assert.equal(res.addedCount, 3);
  assert.equal(res.variants[0].sku, 'CUSTOM-OR-500');
  assert.equal(res.variants[0].sellingPrice, 499);
  assert.equal(res.variants[0].stock, 12);
});

test('applyBulkEditToVariants validates MRP >= sellingPrice and updates only selected rows', () => {
  const rows: WizardVariantRow[] = [
    {
      sku: 'S1',
      variantName: 'Orange / 500 g',
      attributes: { Flavour: 'Orange', Quantity: '500 g' },
      mrp: 500,
      sellingPrice: 450,
      stock: 10,
      isActive: true,
      selected: true,
    },
    {
      sku: 'S2',
      variantName: 'Orange / 1 kg',
      attributes: { Flavour: 'Orange', Quantity: '1 kg' },
      mrp: 900,
      sellingPrice: 800,
      stock: 5,
      isActive: true,
      selected: false,
    },
  ];

  // Selling price > MRP must be rejected
  assert.equal(applyBulkEditToVariants(rows, { type: 'SET_SELLING_PRICE', value: 600 }).ok, false);
  // Negative stock must be rejected
  assert.equal(applyBulkEditToVariants(rows, { type: 'SET_STOCK', value: -1 }).ok, false);

  const okStock = applyBulkEditToVariants(rows, { type: 'SET_STOCK', value: 25 });
  assert.equal(okStock.ok, true);
  assert.equal(okStock.updatedCount, 1);
  assert.equal(okStock.variants[0].stock, 25);
  assert.equal(okStock.variants[1].stock, 5); // Unselected row untouched
});
