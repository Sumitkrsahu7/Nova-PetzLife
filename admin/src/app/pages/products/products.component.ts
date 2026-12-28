import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpEventType, HttpRequest } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { lastValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';
import { PaginationComponent } from '../../components/pagination/pagination.component';
import {
  addOptionValueChip,
  applyBulkEditToVariants,
  applyCombinationsToVariants,
  buildComboKey,
  buildCombinationPreviews,
  BulkEditAction,
  computeTotalCombinationsCount,
  MAX_VARIANT_COMBINATIONS,
  validateOptionName,
  WizardCombinationPreview,
  WizardOptionGroup,
  WizardVariantRow,
} from './variant-wizard.util';

export interface ProductItem {
  id: number;
  sku: string;
  name: string;
  brandId?: number;
  brandName: string;
  categoryId?: number;
  categoryName: string;
  petType: string;
  basePrice: number;
  discountedPrice?: number;
  isActive: boolean;
  isArchived?: boolean;
  archivedAt?: string | null;
  archivedBy?: string | null;
  primaryImageUrl?: string | null;
  inStock?: boolean;
  availableStock?: number;
  stock?: number;
  hasVariants?: boolean;
  variants?: any[];
}

export type VariantAttributeConfig = WizardOptionGroup;
export type AdminVariantRow = WizardVariantRow;

export interface TaxConfigItem {
  id: number;
  taxName: string;
  hsnCode: string;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  isActive: boolean;
}

@Component({
  selector: 'app-products',
  standalone: true,
  imports: [CommonModule, FormsModule, BackButtonComponent, PaginationComponent],
  templateUrl: './products.component.html',
  styleUrls: ['./products.component.scss']
})
export class ProductsComponent implements OnInit {
  activeTab: 'catalog' | 'archived' | 'pricing' = 'catalog';
  products: ProductItem[] = [];
  archivedProducts: ProductItem[] = [];
  categories: any[] = [];
  brands: any[] = [];
  isLoading = false;
  isLoadingArchived = false;
  searchQuery = '';
  archivedSearchQuery = '';
  selectedCategoryId = 'ALL';
  archivedCategoryId = 'ALL';
  statusFilter: 'ALL' | 'ACTIVE' | 'INACTIVE' | 'ARCHIVED' = 'ALL';
  sortBy: 'default' | 'name-asc' | 'name-desc' | 'brand-asc' | 'brand-desc' | 'price-asc' | 'price-desc' | 'stock-asc' | 'stock-desc' = 'default';

  // Remove / Archive Product Modal State
  showRemoveProductModal = false;
  selectedProductForRemoval: ProductItem | null = null;
  isRemovingProduct = false;
  restoringProductId: number | null = null;
  removeErrorMessage = '';
  removeSuccessMessage = '';

  // Restore Product Modal State
  showRestoreProductModal = false;
  selectedProductForRestore: ProductItem | null = null;
  isRestoringProduct = false;
  restoreErrorMessage = '';

  // Product Variants Management Modal State
  showVariantsModal = false;
  selectedVariantsProduct: ProductItem | null = null;
  isLoadingVariants = false;
  isSavingVariants = false;
  variantHasVariants = false;
  variantAttributes: VariantAttributeConfig[] = [];
  variantRows: AdminVariantRow[] = [];
  variantsErrorMessage = '';
  variantsSuccessMessage = '';
  uploadingVariantIndex: number | null = null;

  // Step 3: Combination Preview & Regeneration Guard
  readonly maxVariantCombinations = MAX_VARIANT_COMBINATIONS;
  combinationPreviews: WizardCombinationPreview[] = [];
  excludedComboKeys = new Set<string>();
  showRegenChoiceModal = false;

  // Step 4: Search & Sort Variants
  variantSearchQuery = '';
  variantSortBy: 'default' | 'name-asc' | 'price-asc' | 'stock-asc' = 'default';

  // Step 5: Bulk Edit Toolbar
  bulkActionType: 'SET_SELLING_PRICE' | 'SET_MRP' | 'SET_STOCK' | 'ACTIVATE' | 'DEACTIVATE' | 'GENERATE_SKUS' = 'SET_SELLING_PRICE';
  bulkNumericValue: number | null = null;
  bulkSkuPrefix = '';
  bulkConfirmPending = false;

  // Catalog Pagination
  catalogPage = 0;
  catalogPageSize = 10;

  get hasActiveFilters(): boolean {
    return !!this.searchQuery.trim()
      || this.selectedCategoryId !== 'ALL'
      || this.statusFilter !== 'ALL'
      || this.sortBy !== 'default';
  }

  onSearchChange(): void {
    this.catalogPage = 0;
  }

  onFilterChange(): void {
    this.catalogPage = 0;
  }

  onSortChange(): void {
    this.catalogPage = 0;
  }

  resetFilters(): void {
    this.searchQuery = '';
    this.selectedCategoryId = 'ALL';
    this.statusFilter = 'ALL';
    this.sortBy = 'default';
    this.catalogPage = 0;
  }

  get sortedProducts(): ProductItem[] {
    let list = [...this.products];

    // Status Filter
    if (this.statusFilter === 'ACTIVE') {
      list = list.filter(p => p.isActive && !p.isArchived);
    } else if (this.statusFilter === 'INACTIVE') {
      list = list.filter(p => !p.isActive && !p.isArchived);
    }

    // Category Filter
    if (this.selectedCategoryId !== 'ALL') {
      const selectedCat = this.categories.find(c => String(c.id) === String(this.selectedCategoryId));
      list = list.filter(p =>
        String(p.categoryId ?? '') === String(this.selectedCategoryId) ||
        (selectedCat && p.categoryName && p.categoryName.toLowerCase() === String(selectedCat.name).toLowerCase())
      );
    }

    // Live Search Filter: match strictly on Product Name and Brand only
    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(p =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.brandName || '').toLowerCase().includes(q)
      );
    }

    switch (this.sortBy) {
      case 'name-asc':
        return list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      case 'name-desc':
        return list.sort((a, b) => (b.name || '').localeCompare(a.name || ''));
      case 'brand-asc':
        return list.sort((a, b) => {
          const brandCmp = (a.brandName || '').localeCompare(b.brandName || '');
          return brandCmp !== 0 ? brandCmp : (a.name || '').localeCompare(b.name || '');
        });
      case 'brand-desc':
        return list.sort((a, b) => {
          const brandCmp = (b.brandName || '').localeCompare(a.brandName || '');
          return brandCmp !== 0 ? brandCmp : (a.name || '').localeCompare(b.name || '');
        });
      case 'price-asc':
        return list.sort((a, b) => (a.discountedPrice ?? a.basePrice) - (b.discountedPrice ?? b.basePrice));
      case 'price-desc':
        return list.sort((a, b) => (b.discountedPrice ?? b.basePrice) - (a.discountedPrice ?? a.basePrice));
      case 'stock-asc':
        return list.sort((a, b) => (a.availableStock ?? a.stock ?? 0) - (b.availableStock ?? b.stock ?? 0));
      case 'stock-desc':
        return list.sort((a, b) => (b.availableStock ?? b.stock ?? 0) - (a.availableStock ?? a.stock ?? 0));
      case 'default':
      default:
        if (q) {
          const rank = (p: ProductItem): number => {
            const name = (p.name || '').toLowerCase();
            const brand = (p.brandName || '').toLowerCase();
            if (name.startsWith(q)) return 0;
            if (name.includes(q)) return 1;
            if (brand.startsWith(q)) return 2;
            return 3;
          };
          return list.sort((a, b) => {
            const diff = rank(a) - rank(b);
            return diff !== 0 ? diff : (a.name || '').localeCompare(b.name || '');
          });
        }
        return list;
    }
  }

  get paginatedProducts(): ProductItem[] {
    const start = this.catalogPage * this.catalogPageSize;
    return this.sortedProducts.slice(start, start + this.catalogPageSize);
  }

  get totalCatalogElements(): number {
    return this.sortedProducts.length;
  }

  onCatalogPageChange(page: number): void {
    this.catalogPage = page;
  }

  onCatalogPageSizeChange(size: number): void {
    this.catalogPageSize = size;
    this.catalogPage = 0;
  }

  // Archived Products Pagination
  archivedPage = 0;
  archivedPageSize = 10;

  get paginatedArchivedProducts(): ProductItem[] {
    const start = this.archivedPage * this.archivedPageSize;
    return this.archivedProducts.slice(start, start + this.archivedPageSize);
  }

  get totalArchivedElements(): number {
    return this.archivedProducts.length;
  }

  onArchivedPageChange(page: number): void {
    this.archivedPage = page;
  }

  onArchivedPageSizeChange(size: number): void {
    this.archivedPageSize = size;
    this.archivedPage = 0;
  }

  // Pricing Table Search & Pagination
  pricingSearchInput = '';
  pricingSearchQuery = '';
  pricingPage = 0;
  pricingPageSize = 10;

  applyPricingSearch(): void {
    this.pricingSearchQuery = this.pricingSearchInput.trim();
    this.pricingPage = 0;
  }

  clearPricingSearch(): void {
    this.pricingSearchInput = '';
    this.pricingSearchQuery = '';
    this.pricingPage = 0;
  }

  get filteredPricingProducts(): ProductItem[] {
    const q = this.pricingSearchQuery.trim().toLowerCase();
    if (!q) return this.products;

    const scored: { item: ProductItem; rank: number }[] = [];
    for (const p of this.products) {
      const name = (p.name || '').toLowerCase();
      const sku = (p.sku || '').toLowerCase();
      const variants: any[] = Array.isArray((p as any).variants) ? (p as any).variants : [];
      const variantMatch = variants.some(
        (v) =>
          (v?.sku || '').toLowerCase().includes(q) ||
          (v?.variantName || '').toLowerCase().includes(q)
      );

      if (name.startsWith(q)) {
        scored.push({ item: p, rank: 1 });
      } else if (name.includes(q)) {
        scored.push({ item: p, rank: 2 });
      } else if (sku.startsWith(q)) {
        scored.push({ item: p, rank: 3 });
      } else if (sku.includes(q) || variantMatch) {
        scored.push({ item: p, rank: 4 });
      }
    }

    return scored
      .sort((a, b) => a.rank - b.rank || (a.item.name || '').localeCompare(b.item.name || ''))
      .map((s) => s.item);
  }

  get paginatedPricingProducts(): ProductItem[] {
    const start = this.pricingPage * this.pricingPageSize;
    return this.filteredPricingProducts.slice(start, start + this.pricingPageSize);
  }

  get totalPricingElements(): number {
    return this.filteredPricingProducts.length;
  }

  onPricingPageChange(page: number): void {
    this.pricingPage = page;
  }

  onPricingPageSizeChange(size: number): void {
    this.pricingPageSize = size;
    this.pricingPage = 0;
  }

  // Tax Configurations
  taxConfigs: TaxConfigItem[] = [];
  isLoadingTax = false;
  taxSuccessMessage = '';
  taxErrorMessage = '';
  editingTaxId: number | null = null;
  editTaxModel: Partial<TaxConfigItem> = {};
  showAddTaxModal = false;
  newTaxModel: Partial<TaxConfigItem> = { taxName: '', hsnCode: '', cgstRate: 9, sgstRate: 9, isActive: true };
  isSavingTax = false;

  // Unified Edit Product Modal State
  showEditProductModal = false;
  editProductTab: 'basic' | 'pricing' | 'gallery' = 'basic';
  editingProductTarget: ProductItem | null = null;
  isLoadingEditProduct = false;
  isSavingEditProduct = false;
  editProductError = '';
  editProductSuccess = '';
  editProductForm = {
    name: '',
    sku: '',
    description: '',
    brandId: null as number | null,
    categoryId: null as number | null,
    petType: 'Dog',
    lifeStage: 'Adult',
    productType: 'Food',
    basePrice: 0,
    discountedPrice: null as number | null,
    isActive: true,
    isFeatured: false,
  };
  editHasVariants = false;
  editVariantAttributes: VariantAttributeConfig[] = [];
  editVariants: AdminVariantRow[] = [];
  uploadingEditVariantIndex: number | null = null;
  private editProductBaselineSnapshot = '';

  // Add/Edit Modal
  showModal = false;
  isEditing = false;
  editingId: number | null = null;
  customBrandName = '';
  customCategoryName = '';
  productForm = {
    name: '',
    description: '',
    sku: '',
    barcode: '',
    petType: 'Dog',
    lifeStage: 'Adult',
    productType: 'Food',
    categoryId: '1' as any,
    brandId: '1' as any,
    basePrice: 0,
    discountedPrice: 0,
    initialStock: 10,
    isFeatured: false
  };
  modalErrorMessage = '';

  // Product Creation Images (Min 2, Max 6)
  newProductImages: { url: string; altText: string }[] = [];
  newImageUrlInput = '';
  newImageAltInput = '';
  isUploadingNewImage = false;
  uploadProgressText = '';

  // Gallery Modal for Existing Products
  showGalleryModal = false;
  selectedGalleryProduct: ProductItem | null = null;
  galleryImages: { id: number; productId: number; imageUrl: string; altText: string; displayOrder: number; isPrimary: boolean; viewType?: string }[] = [];
  isLoadingGallery = false;
  galleryErrorMessage = '';
  gallerySuccessMessage = '';
  galleryAddUrl = '';
  galleryAddAlt = '';
  isUploadingGalleryImage = false;
  galleryUploadProgressText = '';
  editingGalleryImageId: number | null = null;
  replaceImageUrl = '';

  constructor(
    private http: HttpClient,
    private route: ActivatedRoute,
    private adminAuth: AdminAuthService
  ) {}

  get canCreateProduct(): boolean {
    return (
      this.adminAuth.hasRole('ROLE_SUPER_ADMIN') ||
      this.adminAuth.hasPermission('PRODUCT_CREATE') ||
      this.adminAuth.hasPermission('MANAGE_PRODUCTS')
    );
  }

  get canEditProduct(): boolean {
    return (
      this.adminAuth.hasRole('ROLE_SUPER_ADMIN') ||
      this.adminAuth.hasPermission('PRODUCT_EDIT') ||
      this.adminAuth.hasPermission('MANAGE_PRODUCTS')
    );
  }

  get canEditPricing(): boolean {
    return (
      this.adminAuth.hasRole('ROLE_SUPER_ADMIN') ||
      this.adminAuth.hasPermission('MANAGE_PRICING') ||
      this.adminAuth.hasPermission('PRODUCT_EDIT') ||
      this.adminAuth.hasPermission('MANAGE_PRODUCTS')
    );
  }

  ngOnInit(): void {
    this.fetchCatalogMeta();
    this.fetchProducts();
    this.fetchTaxConfigs();

    this.route.queryParams.subscribe(params => {
      if (params['tab'] === 'pricing' || window.location.pathname.includes('/pricing')) {
        this.activeTab = 'pricing';
      }
      if (params['action'] === 'new' && this.canCreateProduct) {
        setTimeout(() => this.openCreateModal(), 200);
      }
    });
  }

  fetchCatalogMeta(): void {
    this.http.get<any>(`${environment.apiUrl}/categories/flat`).subscribe(res => {
      if (res?.success && res.data) {
        this.categories = res.data;
        if (!this.productForm.categoryId && this.categories.length > 0) {
          this.productForm.categoryId = this.categories[0].id;
        }
      }
    });
    this.http.get<any>(`${environment.apiUrl}/brands`).subscribe(res => {
      if (res?.success && res.data) {
        this.brands = res.data;
        if (!this.productForm.brandId && this.brands.length > 0) {
          this.productForm.brandId = this.brands[0].id;
        }
      }
    });
  }

  trackByProductId(_index: number, p: ProductItem): number {
    return p.id;
  }

  trackByVariantId(_index: number, vr: AdminVariantRow): string | number {
    return vr.id ?? vr.sku;
  }

  fetchProducts(): void {
    this.isLoading = true;
    this.catalogPage = 0;
    const url = `${environment.apiUrl}/admin/products?archived=all&page=0&size=200`;

    this.http.get<any>(url).subscribe({
      next: res => {
        this.isLoading = false;
        if (res?.success && res.data?.content) {
          this.products = res.data.content;
          const total = Number(res.data.totalElements ?? this.products.length);
          if (
            total <= this.products.length &&
            !this.archivedSearchQuery.trim() &&
            this.archivedCategoryId === 'ALL'
          ) {
            this.archivedProducts = this.products.filter(p => Boolean(p.isArchived));
          } else {
            this.fetchArchivedProducts();
          }
        }
      },
      error: () => {
        // Fallback to public products endpoint if needed
        this.http.get<any>(`${environment.apiUrl}/products?page=0&size=1000`).subscribe({
          next: fallbackRes => {
            this.isLoading = false;
            if (fallbackRes?.success && fallbackRes.data?.content) {
              this.products = fallbackRes.data.content;
            }
          },
          error: () => {
            this.isLoading = false;
          }
        });
      }
    });
  }

  openRemoveProductModal(p: ProductItem): void {
    this.selectedProductForRemoval = p;
    this.removeErrorMessage = '';
    this.removeSuccessMessage = '';
    this.showRemoveProductModal = true;
  }

  closeRemoveProductModal(): void {
    if (this.isRemovingProduct) return;
    this.showRemoveProductModal = false;
    this.selectedProductForRemoval = null;
    this.removeErrorMessage = '';
  }

  confirmRemoveProduct(): void {
    if (!this.selectedProductForRemoval || this.isRemovingProduct) return;
    this.isRemovingProduct = true;
    this.removeErrorMessage = '';

    const id = this.selectedProductForRemoval.id;
    this.http.delete<any>(`${environment.apiUrl}/admin/products/${id}`).subscribe({
      next: res => {
        this.isRemovingProduct = false;
        this.showRemoveProductModal = false;
        this.selectedProductForRemoval = null;
        const msg = res?.data?.message || res?.message || 'Product archived successfully.';
        this.removeSuccessMessage = msg;
        setTimeout(() => this.removeSuccessMessage = '', 6000);
        this.fetchProducts();
      },
      error: err => {
        this.isRemovingProduct = false;
        this.removeErrorMessage = err.error?.message || 'Failed to archive product. Please try again.';
      }
    });
  }

  restoreProduct(p: ProductItem): void {
    if (this.restoringProductId === p.id) return;
    this.restoringProductId = p.id;
    this.removeErrorMessage = '';
    this.removeSuccessMessage = '';

    this.http.post<any>(`${environment.apiUrl}/admin/products/${p.id}/restore?activate=true`, {}).subscribe({
      next: () => {
        this.restoringProductId = null;
        this.removeSuccessMessage = `Product "${p.name}" restored to active catalog.`;
        setTimeout(() => this.removeSuccessMessage = '', 6000);
        this.fetchProducts();
      },
      error: err => {
        this.restoringProductId = null;
        this.removeErrorMessage = err.error?.message || 'Failed to restore product. Please try again.';
        setTimeout(() => this.removeErrorMessage = '', 6000);
      }
    });
  }

  fetchArchivedProducts(): void {
    this.isLoadingArchived = true;
    this.archivedPage = 0;
    let url = `${environment.apiUrl}/admin/products?archived=true&page=0&size=200`;
    if (this.archivedSearchQuery.trim()) url += `&query=${encodeURIComponent(this.archivedSearchQuery.trim())}`;
    if (this.archivedCategoryId !== 'ALL') url += `&categoryId=${encodeURIComponent(this.archivedCategoryId)}`;

    this.http.get<any>(url).subscribe({
      next: res => {
        this.isLoadingArchived = false;
        if (res?.success && res.data?.content) {
          this.archivedProducts = res.data.content;
        }
      },
      error: () => {
        this.isLoadingArchived = false;
      }
    });
  }

  openRestoreProductModal(p: ProductItem): void {
    this.selectedProductForRestore = p;
    this.restoreErrorMessage = '';
    this.removeSuccessMessage = '';
    this.showRestoreProductModal = true;
  }

  closeRestoreProductModal(): void {
    if (this.isRestoringProduct) return;
    this.showRestoreProductModal = false;
    this.selectedProductForRestore = null;
    this.restoreErrorMessage = '';
  }

  confirmRestoreProduct(): void {
    if (!this.selectedProductForRestore || this.isRestoringProduct) return;
    this.isRestoringProduct = true;
    this.restoreErrorMessage = '';
    const p = this.selectedProductForRestore;
    this.http.post<any>(`${environment.apiUrl}/admin/products/${p.id}/restore`, {}).subscribe({
      next: res => {
        this.isRestoringProduct = false;
        this.showRestoreProductModal = false;
        this.selectedProductForRestore = null;
        this.removeSuccessMessage = res?.message || `Product "${p.name}" restored to active catalog.`;
        setTimeout(() => this.removeSuccessMessage = '', 6000);
        this.fetchProducts();
      },
      error: err => {
        this.isRestoringProduct = false;
        this.restoreErrorMessage = err.error?.message || 'Failed to restore product. Please try again.';
      }
    });
  }

  fetchTaxConfigs(): void {
    this.isLoadingTax = true;
    this.http.get<any>(`${environment.apiUrl}/admin/tax/configurations`).subscribe({
      next: res => {
        this.isLoadingTax = false;
        if (res?.success && res.data) {
          this.taxConfigs = res.data;
        }
      },
      error: () => {
        this.isLoadingTax = false;
      }
    });
  }

  calculateTotalGst(cgst?: number | null, sgst?: number | null): string {
    const c = Number(cgst) || 0;
    const s = Number(sgst) || 0;
    return (c + s).toFixed(1);
  }

  toggleTaxStatus(tax: TaxConfigItem): void {
    this.http.patch<any>(`${environment.apiUrl}/admin/tax/configurations/${tax.id}/status`, {}).subscribe({
      next: res => {
        if (res?.success) {
          tax.isActive = !tax.isActive;
          this.taxSuccessMessage = `GST rate "${tax.taxName}" status updated to ${tax.isActive ? 'Active' : 'Inactive'}.`;
          setTimeout(() => { this.taxSuccessMessage = ''; }, 3500);
        }
      }
    });
  }

  startEditTax(tax: TaxConfigItem): void {
    this.editingTaxId = tax.id;
    this.editTaxModel = {
      id: tax.id,
      taxName: tax.taxName,
      hsnCode: tax.hsnCode,
      cgstRate: tax.cgstRate,
      sgstRate: tax.sgstRate,
      isActive: tax.isActive
    };
    this.taxErrorMessage = '';
  }

  cancelEditTax(): void {
    this.editingTaxId = null;
    this.editTaxModel = {};
    this.taxErrorMessage = '';
  }

  saveTaxConfig(id: number): void {
    if (!this.editTaxModel.taxName?.trim()) {
      this.taxErrorMessage = 'Tax description name cannot be blank.';
      return;
    }
    if (!this.editTaxModel.hsnCode?.trim()) {
      this.taxErrorMessage = 'HSN code cannot be blank.';
      return;
    }
    const cgst = Number(this.editTaxModel.cgstRate) || 0;
    const sgst = Number(this.editTaxModel.sgstRate) || 0;
    if (cgst < 0 || sgst < 0) {
      this.taxErrorMessage = 'Tax rates cannot be negative.';
      return;
    }

    this.isSavingTax = true;
    this.taxErrorMessage = '';

    const payload = {
      taxName: this.editTaxModel.taxName.trim(),
      hsnCode: this.editTaxModel.hsnCode.trim(),
      cgstRate: cgst,
      sgstRate: sgst,
      igstRate: cgst + sgst,
      isActive: this.editTaxModel.isActive
    };

    this.http.put<any>(`${environment.apiUrl}/admin/tax/configurations/${id}`, payload).subscribe({
      next: res => {
        this.isSavingTax = false;
        if (res?.success && res.data) {
          const index = this.taxConfigs.findIndex(t => t.id === id);
          if (index !== -1) {
            this.taxConfigs[index] = res.data;
          }
          this.editingTaxId = null;
          this.editTaxModel = {};
          this.taxSuccessMessage = `GST configuration "${res.data.taxName}" updated successfully.`;
          setTimeout(() => { this.taxSuccessMessage = ''; }, 3500);
        }
      },
      error: err => {
        this.isSavingTax = false;
        this.taxErrorMessage = err.error?.message || 'Failed to update GST configuration.';
      }
    });
  }

  openAddTaxModal(): void {
    this.newTaxModel = {
      taxName: '',
      hsnCode: '',
      cgstRate: 9,
      sgstRate: 9,
      isActive: true
    };
    this.taxErrorMessage = '';
    this.showAddTaxModal = true;
  }

  saveNewTaxConfig(): void {
    if (!this.newTaxModel.taxName?.trim()) {
      this.taxErrorMessage = 'Tax description name cannot be blank.';
      return;
    }
    if (!this.newTaxModel.hsnCode?.trim()) {
      this.taxErrorMessage = 'HSN code cannot be blank.';
      return;
    }
    const cgst = Number(this.newTaxModel.cgstRate) || 0;
    const sgst = Number(this.newTaxModel.sgstRate) || 0;

    this.isSavingTax = true;
    this.taxErrorMessage = '';

    const payload = {
      taxName: this.newTaxModel.taxName.trim(),
      hsnCode: this.newTaxModel.hsnCode.trim(),
      cgstRate: cgst,
      sgstRate: sgst,
      igstRate: cgst + sgst,
      isActive: this.newTaxModel.isActive ?? true
    };

    this.http.post<any>(`${environment.apiUrl}/admin/tax/configurations`, payload).subscribe({
      next: res => {
        this.isSavingTax = false;
        if (res?.success && res.data) {
          this.taxConfigs.push(res.data);
          this.showAddTaxModal = false;
          this.taxSuccessMessage = `New GST configuration "${res.data.taxName}" created successfully.`;
          setTimeout(() => { this.taxSuccessMessage = ''; }, 3500);
        }
      },
      error: err => {
        this.isSavingTax = false;
        this.taxErrorMessage = err.error?.message || 'Failed to create GST configuration.';
      }
    });
  }

  openEditProductModal(p: ProductItem, initialTab: 'basic' | 'pricing' | 'gallery' = 'basic'): void {
    this.editingProductTarget = p;
    this.selectedGalleryProduct = p;
    this.editProductTab = initialTab;
    this.showEditProductModal = true;
    this.isLoadingEditProduct = true;
    this.isSavingEditProduct = false;
    this.editProductError = '';
    this.editProductSuccess = '';
    this.galleryErrorMessage = '';
    this.gallerySuccessMessage = '';
    this.galleryAddUrl = '';
    this.galleryAddAlt = '';
    this.editingGalleryImageId = null;
    this.replaceImageUrl = '';

    // Pre-populate immediately from row data, then hydrate from backend
    this.applyProductToEditForm(p, [], false, []);

    this.http.get<any>(`${environment.apiUrl}/admin/products/${p.id}`).subscribe({
      next: (prodRes) => {
        const full = prodRes?.data || p;
        this.editingProductTarget = full;
        this.selectedGalleryProduct = full;
        this.galleryImages = Array.isArray(full.images) ? full.images : [];

        this.http.get<any>(`${environment.apiUrl}/admin/products/${p.id}/variants`).subscribe({
          next: (varRes) => {
            this.isLoadingEditProduct = false;
            const vd = varRes?.data;
            const attrs: VariantAttributeConfig[] = (vd?.attributes || []).map((a: any) => ({
              name: a.name || '',
              values: Array.isArray(a.values) ? a.values : [],
              draftValue: '',
            }));
            const rows: AdminVariantRow[] = (vd?.variants || []).map((v: any) => ({
              id: v.id,
              sku: v.sku || '',
              variantName: v.variantName || '',
              attributes: v.attributes || {},
              mrp: Number(v.mrp ?? v.sellingPrice ?? 0),
              sellingPrice: Number(v.sellingPrice ?? 0),
              stock: Number(v.stock ?? 0),
              imageUrl: v.imageUrl || null,
              isActive: v.isActive !== false,
              orderRefCount: Number(v.orderRefCount || 0),
              selected: false,
            }));
            this.applyProductToEditForm(full, attrs, Boolean(vd?.hasVariants), rows);
          },
          error: () => {
            this.isLoadingEditProduct = false;
            this.applyProductToEditForm(full, [], Boolean(full.hasVariants), []);
          },
        });
      },
      error: (err) => {
        this.isLoadingEditProduct = false;
        this.editProductError = err?.error?.message || 'Failed to load full product details.';
        this.fetchGalleryImages(p.id);
      },
    });
  }

  private applyProductToEditForm(
    p: any,
    attrs: VariantAttributeConfig[],
    hasVariants: boolean,
    variants: AdminVariantRow[]
  ): void {
    this.editProductForm = {
      name: p.name || '',
      sku: p.sku || '',
      description: p.description || '',
      brandId: p.brandId ?? (this.brands[0]?.id ?? null),
      categoryId: p.categoryId ?? (this.categories[0]?.id ?? null),
      petType: p.petType || 'Dog',
      lifeStage: p.lifeStage || 'Adult',
      productType: p.productType || 'Food',
      basePrice: Number(p.basePrice || 0),
      discountedPrice: p.discountedPrice !== undefined && p.discountedPrice !== null ? Number(p.discountedPrice) : null,
      isActive: p.isActive !== false,
      isFeatured: Boolean(p.isFeatured),
    };
    this.editHasVariants = hasVariants;
    this.editVariantAttributes = attrs;
    this.editVariants = variants;
    this.editProductBaselineSnapshot = this.buildEditSnapshot();
  }

  private buildEditSnapshot(): string {
    return JSON.stringify({
      form: this.editProductForm,
      variants: this.editVariants.map((v) => ({
        id: v.id,
        sku: v.sku,
        mrp: Number(v.mrp),
        sellingPrice: Number(v.sellingPrice),
        stock: Number(v.stock),
        imageUrl: v.imageUrl || null,
        isActive: Boolean(v.isActive),
      })),
    });
  }

  get hasUnsavedEditChanges(): boolean {
    if (!this.showEditProductModal || this.isLoadingEditProduct) return false;
    return this.buildEditSnapshot() !== this.editProductBaselineSnapshot;
  }

  get editSimpleDiscountPct(): number {
    const mrp = Number(this.editProductForm.basePrice || 0);
    const selling = Number(this.editProductForm.discountedPrice || 0);
    if (mrp <= 0 || selling <= 0 || selling >= mrp) return 0;
    return Math.round(((mrp - selling) / mrp) * 100);
  }

  closeEditProductModal(force = false): void {
    if (this.isSavingEditProduct) return;
    if (!force && this.hasUnsavedEditChanges) {
      if (!confirm('You have unsaved changes. Discard your changes and close the editor?')) {
        return;
      }
    }
    this.showEditProductModal = false;
    this.editingProductTarget = null;
    this.selectedGalleryProduct = null;
    this.editProductError = '';
    this.editProductSuccess = '';
    this.galleryErrorMessage = '';
    this.gallerySuccessMessage = '';
  }

  openVariantsWizardFromEditor(): void {
    const target = this.editingProductTarget;
    if (!target) return;
    if (this.hasUnsavedEditChanges) {
      if (!confirm('You have unsaved changes in the Product Editor. Close and open the Options & Combinations Wizard?')) {
        return;
      }
    }
    this.closeEditProductModal(true);
    this.openVariantsModal(target);
  }

  onEditVariantImageUpload(event: Event, row: AdminVariantRow): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const validationErr = this.validateImageFile(file);
    if (validationErr) {
      this.editProductError = validationErr;
      input.value = '';
      return;
    }
    const index = this.editVariants.indexOf(row);
    this.uploadingEditVariantIndex = index;
    this.editProductError = '';
    const formData = new FormData();
    formData.append('file', file);
    this.http.post<any>(`${environment.apiUrl}/admin/media/upload`, formData).subscribe({
      next: (res) => {
        this.uploadingEditVariantIndex = null;
        const url = res?.data?.url || res?.data?.imageUrl || res?.url;
        if (url && row) {
          row.imageUrl = url;
        }
        input.value = '';
      },
      error: (err) => {
        this.uploadingEditVariantIndex = null;
        this.editProductError = err?.error?.message || 'Failed to upload variant image.';
        input.value = '';
      },
    });
  }

  async saveUnifiedProduct(): Promise<void> {
    if (!this.editingProductTarget || this.isSavingEditProduct) return;
    this.editProductError = '';
    this.editProductSuccess = '';

    const trimmedName = (this.editProductForm.name || '').trim();
    const trimmedSku = (this.editProductForm.sku || '').trim();
    if (!trimmedName) {
      this.editProductError = 'Product name is required.';
      this.editProductTab = 'basic';
      return;
    }
    if (!trimmedSku) {
      this.editProductError = 'SKU is required.';
      this.editProductTab = 'basic';
      return;
    }

    const basePrice = Number(this.editProductForm.basePrice);
    const discountedPrice =
      this.editProductForm.discountedPrice !== null &&
      this.editProductForm.discountedPrice !== undefined &&
      String(this.editProductForm.discountedPrice) !== ''
        ? Number(this.editProductForm.discountedPrice)
        : null;

    if (!Number.isFinite(basePrice) || basePrice <= 0) {
      this.editProductError = 'MRP / Base price must be greater than zero.';
      this.editProductTab = 'pricing';
      return;
    }
    if (discountedPrice !== null && (!Number.isFinite(discountedPrice) || discountedPrice <= 0)) {
      this.editProductError = 'Selling price must be greater than zero.';
      this.editProductTab = 'pricing';
      return;
    }
    if (discountedPrice !== null && discountedPrice > basePrice) {
      this.editProductError = 'Selling price cannot be greater than MRP / Base price.';
      this.editProductTab = 'pricing';
      return;
    }

    if (this.editVariants.length > 0) {
      const skus = new Set<string>();
      for (let i = 0; i < this.editVariants.length; i++) {
        const v = this.editVariants[i];
        if (!v.sku.trim()) {
          this.editProductError = `Variant #${i + 1}: SKU is required.`;
          this.editProductTab = 'pricing';
          return;
        }
        const k = v.sku.trim().toUpperCase();
        if (skus.has(k)) {
          this.editProductError = `Duplicate variant SKU "${v.sku}".`;
          this.editProductTab = 'pricing';
          return;
        }
        skus.add(k);
        if (!(v.sellingPrice > 0) || !(v.mrp >= v.sellingPrice)) {
          this.editProductError = `Variant "${v.sku}": Selling price must be > 0 and MRP must be >= Selling price.`;
          this.editProductTab = 'pricing';
          return;
        }
        if (v.stock < 0 || !Number.isInteger(Number(v.stock))) {
          this.editProductError = `Variant "${v.sku}": Stock must be a non-negative integer.`;
          this.editProductTab = 'pricing';
          return;
        }
      }
    }

    this.isSavingEditProduct = true;
    const productId = this.editingProductTarget.id;

    try {
      await lastValueFrom(
        this.http.put<any>(`${environment.apiUrl}/admin/products/${productId}`, {
          name: trimmedName,
          sku: trimmedSku,
          description: this.editProductForm.description?.trim() || null,
          brandId: this.editProductForm.brandId,
          categoryId: this.editProductForm.categoryId,
          petType: this.editProductForm.petType || null,
          lifeStage: this.editProductForm.lifeStage || null,
          productType: this.editProductForm.productType || null,
          basePrice,
          discountedPrice,
          isActive: Boolean(this.editProductForm.isActive),
          isFeatured: Boolean(this.editProductForm.isFeatured),
        })
      );

      if (this.editHasVariants || this.editVariants.length > 0) {
        await lastValueFrom(
          this.http.put<any>(`${environment.apiUrl}/admin/products/${productId}/variants`, {
            hasVariants: this.editHasVariants,
            attributes: this.editVariantAttributes
              .filter((a) => a.name.trim() && a.values.length > 0)
              .map((a) => ({ name: a.name.trim(), values: a.values })),
            variants: this.editVariants.map((r, idx) => ({
              id: r.id || null,
              sku: r.sku.trim(),
              variantName:
                r.variantName?.trim() ||
                Object.values(r.attributes || {}).filter(Boolean).join(' / ') ||
                r.sku.trim(),
              attributes: r.attributes || {},
              mrp: Number(r.mrp),
              sellingPrice: Number(r.sellingPrice),
              stock: Number(r.stock),
              imageUrl: r.imageUrl || null,
              isActive: Boolean(r.isActive),
              sortOrder: idx,
            })),
          })
        );
      }

      this.isSavingEditProduct = false;
      this.editProductBaselineSnapshot = this.buildEditSnapshot();
      this.editProductSuccess = `"${trimmedName}" updated successfully!`;
      this.removeSuccessMessage = `Product "${trimmedName}" updated successfully.`;
      setTimeout(() => { this.removeSuccessMessage = ''; }, 4000);
      this.fetchProducts();
    } catch (err: any) {
      this.isSavingEditProduct = false;
      this.editProductError = err?.error?.message || 'Failed to save product changes. Please review your inputs.';
    }
  }

  toggleStatus(p: ProductItem): void {
    this.removeErrorMessage = '';
    const nextActive = !p.isActive;
    this.http.patch<any>(`${environment.apiUrl}/admin/products/${p.id}/status`, { isActive: nextActive }).subscribe({
      next: res => {
        if (res?.success) {
          p.isActive = res?.data?.isActive !== undefined ? Boolean(res.data.isActive) : nextActive;
          this.removeSuccessMessage = `Product "${p.name}" is now ${p.isActive ? 'Active' : 'Inactive'}.`;
          setTimeout(() => { this.removeSuccessMessage = ''; }, 3500);
        }
      },
      error: err => {
        this.removeErrorMessage = err?.error?.message || 'Failed to update product status.';
        setTimeout(() => { this.removeErrorMessage = ''; }, 5000);
      }
    });
  }

  openCreateModal(): void {
    if (!this.canCreateProduct) return;
    this.isEditing = false;
    this.editingId = null;
    this.customBrandName = '';
    this.customCategoryName = '';
    this.newProductImages = [];
    this.newImageUrlInput = '';
    this.newImageAltInput = '';
    this.productForm = {
      name: '',
      description: '',
      sku: 'SKU-' + Math.random().toString(36).substring(2, 7).toUpperCase(),
      barcode: '',
      petType: 'Dog',
      lifeStage: 'Adult',
      productType: 'Food',
      categoryId: this.categories[0]?.id || 1,
      brandId: this.brands[0]?.id || 1,
      basePrice: 499,
      discountedPrice: 449,
      initialStock: 15,
      isFeatured: false
    };
    this.modalErrorMessage = '';
    this.showModal = true;
  }

  // Image helpers for product creation
  addImageToNewProduct(): void {
    if (!this.newImageUrlInput.trim()) return;
    if (this.newProductImages.length >= 6) {
      this.modalErrorMessage = 'Maximum of 6 images allowed per product.';
      this.scrollToModalTop();
      return;
    }
    const alt = this.newImageAltInput.trim() ||
      (this.newProductImages.length === 0 ? 'Front View' : (this.newProductImages.length === 1 ? 'Back View' : `Image ${this.newProductImages.length + 1}`));
    this.newProductImages.push({ url: this.newImageUrlInput.trim(), altText: alt });
    this.newImageUrlInput = '';
    this.newImageAltInput = '';
    this.modalErrorMessage = '';
  }

  removeImageFromNewProduct(index: number): void {
    this.newProductImages.splice(index, 1);
  }

  scrollToModalTop(): void {
    setTimeout(() => {
      const modalCard = document.querySelector('.modal-card');
      if (modalCard) {
        modalCard.scrollTo({ top: 0, behavior: 'smooth' });
      }
      const alertEl = document.querySelector('.modal-card .alert-danger');
      if (alertEl) {
        alertEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 60);
  }

  scrollToGalleryTop(): void {
    setTimeout(() => {
      const galleryCard = document.querySelector('.gallery-modal-card');
      if (galleryCard) {
        galleryCard.scrollTo({ top: 0, behavior: 'smooth' });
      }
      const alertEl = document.querySelector('.gallery-modal-card .alert-danger');
      if (alertEl) {
        alertEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 60);
  }

  private validateImageFile(file: File): string | null {
    const maxBytes = 5 * 1024 * 1024;
    if (file.size <= 0 || file.size > maxBytes) {
      return `${file.name}: File size must be between 1 byte and 5 MB.`;
    }
    const allowedMime = new Set([
      'image/jpeg', 'image/jpg', 'image/pjpeg',
      'image/png', 'image/x-png',
      'image/webp', 'image/gif',
      'image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence',
    ]);
    const allowedExt = /\.(jpe?g|jfif|png|webp|gif|heic|heif)$/i;
    const typeOk = file.type ? allowedMime.has(file.type.toLowerCase()) : allowedExt.test(file.name);
    if (!typeOk && !allowedExt.test(file.name)) {
      return `${file.name}: Only JPG, PNG, WEBP, GIF, and HEIC/HEIF images are allowed.`;
    }
    return null;
  }

  private async uploadSingleFileWithProgress(
    file: File,
    onProgress: (pct: number) => void
  ): Promise<string> {
    const formData = new FormData();
    formData.append('file', file);
    const req = new HttpRequest('POST', `${environment.apiUrl}/admin/media/upload`, formData, {
      reportProgress: true
    });

    let uploadedUrl = '';
    await new Promise<void>((resolve, reject) => {
      this.http.request(req).subscribe({
        next: event => {
          if (event.type === HttpEventType.UploadProgress && event.total) {
            onProgress(Math.round((100 * event.loaded) / event.total));
          } else if (event.type === HttpEventType.Response) {
            const body = event.body as any;
            if (body?.success && body.data?.url) {
              uploadedUrl = body.data.url;
              resolve();
            } else {
              reject(new Error(body?.message || `Failed to upload ${file.name}`));
            }
          }
        },
        error: err => {
          reject(new Error(err?.error?.message || `Failed to upload ${file.name}`));
        }
      });
    });
    return uploadedUrl;
  }

  async onNewImageFileUpload(event: any): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = input?.files;
    if (!files || files.length === 0) return;

    const availableSlots = 6 - this.newProductImages.length;
    if (availableSlots <= 0) {
      this.modalErrorMessage = 'Maximum of 6 images allowed per product.';
      this.scrollToModalTop();
      input.value = '';
      return;
    }

    const filesToUpload = Array.from(files).slice(0, availableSlots);
    const failureErrors: string[] = [];
    if (files.length > availableSlots) {
      failureErrors.push(`Only ${availableSlots} image(s) could be added (maximum is 6 per product).`);
    }

    this.isUploadingNewImage = true;
    this.uploadProgressText = `Preparing ${filesToUpload.length} image(s)...`;

    try {
      for (let i = 0; i < filesToUpload.length; i++) {
        const file = filesToUpload[i];
        const validationErr = this.validateImageFile(file);
        if (validationErr) {
          failureErrors.push(validationErr);
          continue;
        }

        this.uploadProgressText = `Uploading ${i + 1} of ${filesToUpload.length} (0%)...`;
        try {
          const url = await this.uploadSingleFileWithProgress(file, pct => {
            this.uploadProgressText = `Uploading ${i + 1} of ${filesToUpload.length} (${pct}%)...`;
          });
          const currentCount = this.newProductImages.length;
          const alt = currentCount === 0 ? 'Front View' : (currentCount === 1 ? 'Back View' : `Image ${currentCount + 1}`);
          this.newProductImages.push({ url, altText: alt });
        } catch (uploadErr: any) {
          failureErrors.push(uploadErr?.message || `Failed to upload ${file.name}`);
        }
      }

      if (failureErrors.length > 0) {
        this.modalErrorMessage = failureErrors.join(' | ');
        this.scrollToModalTop();
      } else {
        this.modalErrorMessage = '';
      }
    } finally {
      this.isUploadingNewImage = false;
      this.uploadProgressText = '';
      input.value = '';
    }
  }

  async saveProduct(): Promise<void> {
    if (!this.productForm.name?.trim() || !this.productForm.basePrice) {
      this.modalErrorMessage = 'Please fill all required fields: Product Name and Base Price.';
      this.scrollToModalTop();
      return;
    }

    if (this.newProductImages.length < 2) {
      this.modalErrorMessage = 'Every product requires at least 2 images: Front View (Image 1) and Back View (Image 2).';
      this.scrollToModalTop();
      return;
    }

    if (this.newProductImages.length > 6) {
      this.modalErrorMessage = 'A maximum of 6 images is allowed per product.';
      this.scrollToModalTop();
      return;
    }

    try {
      // 1. Auto-create Brand if "+ Others" selected
      if (this.productForm.brandId === 'OTHER' || String(this.productForm.brandId) === 'OTHER') {
        if (!this.customBrandName.trim()) {
          this.modalErrorMessage = 'Please enter a name for the new brand.';
          this.scrollToModalTop();
          return;
        }
        const bPayload = {
          name: this.customBrandName.trim(),
          slug: this.customBrandName.trim().toLowerCase().replace(/[\s&]+/g, '-'),
          description: this.customBrandName.trim() + ' Products',
          isActive: true
        };
        const bRes: any = await this.http.post<any>(`${environment.apiUrl}/admin/brands`, bPayload).toPromise();
        if (bRes?.success && bRes.data?.id) {
          this.brands.push(bRes.data);
          this.productForm.brandId = bRes.data.id;
        } else {
          this.modalErrorMessage = 'Failed to create new brand.';
          this.scrollToModalTop();
          return;
        }
      }

      // 2. Auto-create Category if "+ Others" selected
      if (this.productForm.categoryId === 'OTHER' || String(this.productForm.categoryId) === 'OTHER') {
        if (!this.customCategoryName.trim()) {
          this.modalErrorMessage = 'Please enter a name for the new category.';
          this.scrollToModalTop();
          return;
        }
        const cPayload = {
          name: this.customCategoryName.trim(),
          slug: this.customCategoryName.trim().toLowerCase().replace(/[\s&]+/g, '-'),
          description: this.customCategoryName.trim(),
          parentId: null
        };
        const cRes: any = await this.http.post<any>(`${environment.apiUrl}/admin/categories`, cPayload).toPromise();
        if (cRes?.success && cRes.data?.id) {
          this.categories.push(cRes.data);
          this.productForm.categoryId = cRes.data.id;
        } else {
          this.modalErrorMessage = 'Failed to create new category.';
          this.scrollToModalTop();
          return;
        }
      }

      // 3. Save Product with validated gallery images
      const payload = {
        ...this.productForm,
        brandId: Number(this.productForm.brandId),
        categoryId: Number(this.productForm.categoryId),
        basePrice: Number(this.productForm.basePrice),
        discountedPrice: this.productForm.discountedPrice ? Number(this.productForm.discountedPrice) : Number(this.productForm.basePrice),
        imageUrls: this.newProductImages.map(img => img.url)
      };

      this.http.post<any>(`${environment.apiUrl}/admin/products`, payload).subscribe({
        next: res => {
          if (res?.success) {
            this.showModal = false;
            this.fetchProducts();
          }
        },
        error: err => {
          const details = Array.isArray(err.error?.errors) && err.error.errors.length > 0
            ? ': ' + err.error.errors.join(', ')
            : '';
          this.modalErrorMessage = (err.error?.message || 'Failed to save product.') + details;
          this.scrollToModalTop();
        }
      });
    } catch (e: any) {
      this.modalErrorMessage = e?.error?.message || e?.message || 'Error auto-creating brand or category';
      this.scrollToModalTop();
    }
  }

  // ========================================================
  // Gallery Management Modal for Existing Products
  // ========================================================
  openGalleryModal(p: ProductItem): void {
    this.selectedGalleryProduct = p;
    this.galleryImages = [];
    this.galleryErrorMessage = '';
    this.gallerySuccessMessage = '';
    this.galleryAddUrl = '';
    this.galleryAddAlt = '';
    this.editingGalleryImageId = null;
    this.replaceImageUrl = '';
    this.showGalleryModal = true;
    this.fetchGalleryImages(p.id);
  }

  fetchGalleryImages(productId: number): void {
    this.isLoadingGallery = true;
    this.http.get<any>(`${environment.apiUrl}/admin/products/${productId}/images`).subscribe({
      next: res => {
        this.isLoadingGallery = false;
        if (res?.success && res.data) {
          this.galleryImages = res.data;
        }
      },
      error: err => {
        this.isLoadingGallery = false;
        this.galleryErrorMessage = err.error?.message || 'Failed to load product images.';
      }
    });
  }

  addGalleryImage(): void {
    if (!this.selectedGalleryProduct || !this.galleryAddUrl.trim()) return;
    if (this.galleryImages.length >= 6) {
      this.galleryErrorMessage = 'Maximum 6 images allowed per product.';
      return;
    }

    const payload = {
      imageUrl: this.galleryAddUrl.trim(),
      altText: this.galleryAddAlt.trim() || 'Product Image',
      displayOrder: this.galleryImages.length,
      isPrimary: this.galleryImages.length === 0
    };

    this.http.post<any>(`${environment.apiUrl}/admin/products/${this.selectedGalleryProduct.id}/images`, payload).subscribe({
      next: res => {
        if (res?.success && res.data) {
          this.galleryAddUrl = '';
          this.galleryAddAlt = '';
          this.gallerySuccessMessage = 'Image added successfully!';
          setTimeout(() => { this.gallerySuccessMessage = ''; }, 3000);
          this.fetchGalleryImages(this.selectedGalleryProduct!.id);
          this.fetchProducts();
        }
      },
      error: err => {
        this.galleryErrorMessage = err.error?.message || 'Failed to add image.';
      }
    });
  }

  async onGalleryFileUpload(event: any): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = input?.files;
    if (!files || files.length === 0 || !this.selectedGalleryProduct) return;

    const availableSlots = 6 - this.galleryImages.length;
    if (availableSlots <= 0) {
      this.galleryErrorMessage = 'Maximum 6 images allowed per product.';
      this.scrollToGalleryTop();
      input.value = '';
      return;
    }

    const filesToUpload = Array.from(files).slice(0, availableSlots);
    this.isUploadingGalleryImage = true;
    this.galleryUploadProgressText = `Uploading 1 of ${filesToUpload.length}...`;
    this.galleryErrorMessage = '';
    const errs: string[] = [];

    try {
      for (let i = 0; i < filesToUpload.length; i++) {
        const file = filesToUpload[i];
        const validationErr = this.validateImageFile(file);
        if (validationErr) {
          errs.push(validationErr);
          continue;
        }
        this.galleryUploadProgressText = `Uploading ${i + 1} of ${filesToUpload.length} (0%)...`;

        try {
          const url = await this.uploadSingleFileWithProgress(file, pct => {
            this.galleryUploadProgressText = `Uploading ${i + 1} of ${filesToUpload.length} (${pct}%)...`;
          });
          await lastValueFrom(
            this.http.post<any>(`${environment.apiUrl}/admin/products/${this.selectedGalleryProduct.id}/images`, {
              imageUrl: url,
              altText: `Image ${this.galleryImages.length + i + 1}`,
              displayOrder: this.galleryImages.length + i,
              isPrimary: this.galleryImages.length === 0 && i === 0
            })
          );
        } catch (err: any) {
          errs.push(err?.error?.message || err?.message || `Failed to upload ${file.name}`);
        }
      }

      if (errs.length > 0) {
        this.galleryErrorMessage = errs.join(' | ');
        this.scrollToGalleryTop();
      }
      this.fetchGalleryImages(this.selectedGalleryProduct.id);
      this.fetchProducts();
    } finally {
      this.isUploadingGalleryImage = false;
      this.galleryUploadProgressText = '';
      input.value = '';
    }
  }

  async onReplaceGalleryFileUpload(event: any, imgId: number): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file || !this.selectedGalleryProduct) return;

    const validationErr = this.validateImageFile(file);
    if (validationErr) {
      this.galleryErrorMessage = validationErr;
      this.scrollToGalleryTop();
      input.value = '';
      return;
    }

    this.isUploadingGalleryImage = true;
    this.galleryUploadProgressText = 'Uploading replacement (0%)...';
    this.galleryErrorMessage = '';
    try {
      const url = await this.uploadSingleFileWithProgress(file, pct => {
        this.galleryUploadProgressText = `Uploading replacement (${pct}%)...`;
      });
      this.replaceImageUrl = url;
      this.saveReplaceGalleryImage(imgId);
    } catch (err: any) {
      this.galleryErrorMessage = err?.message || 'Failed to upload replacement image.';
      this.scrollToGalleryTop();
    } finally {
      this.isUploadingGalleryImage = false;
      this.galleryUploadProgressText = '';
      input.value = '';
    }
  }

  startReplaceGalleryImage(img: any): void {
    this.editingGalleryImageId = img.id;
    this.replaceImageUrl = img.imageUrl;
  }

  saveReplaceGalleryImage(imgId: number): void {
    if (!this.selectedGalleryProduct || !this.replaceImageUrl.trim()) return;

    this.http.put<any>(`${environment.apiUrl}/admin/products/${this.selectedGalleryProduct.id}/images/${imgId}/replace`, {
      imageUrl: this.replaceImageUrl.trim()
    }).subscribe({
      next: () => {
        this.editingGalleryImageId = null;
        this.replaceImageUrl = '';
        this.gallerySuccessMessage = 'Image replaced successfully!';
        setTimeout(() => { this.gallerySuccessMessage = ''; }, 3000);
        this.fetchGalleryImages(this.selectedGalleryProduct!.id);
        this.fetchProducts();
      },
      error: err => {
        this.galleryErrorMessage = err.error?.message || 'Failed to replace image.';
      }
    });
  }

  moveGalleryImageUp(index: number): void {
    if (index <= 0 || !this.selectedGalleryProduct) return;
    const temp = this.galleryImages[index];
    this.galleryImages[index] = this.galleryImages[index - 1];
    this.galleryImages[index - 1] = temp;
    this.saveGalleryReorder();
  }

  moveGalleryImageDown(index: number): void {
    if (index >= this.galleryImages.length - 1 || !this.selectedGalleryProduct) return;
    const temp = this.galleryImages[index];
    this.galleryImages[index] = this.galleryImages[index + 1];
    this.galleryImages[index + 1] = temp;
    this.saveGalleryReorder();
  }

  saveGalleryReorder(): void {
    if (!this.selectedGalleryProduct) return;
    const ids = this.galleryImages.map(img => img.id);

    this.http.put<any>(`${environment.apiUrl}/admin/products/${this.selectedGalleryProduct.id}/images/reorder`, ids).subscribe({
      next: res => {
        if (res?.success && res.data) {
          this.galleryImages = res.data;
          this.gallerySuccessMessage = 'Image order updated!';
          setTimeout(() => { this.gallerySuccessMessage = ''; }, 2500);
          this.fetchProducts();
        }
      },
      error: err => {
        this.galleryErrorMessage = err.error?.message || 'Failed to reorder images.';
      }
    });
  }

  deleteGalleryImage(imgId: number): void {
    if (!this.selectedGalleryProduct) return;
    if (this.galleryImages.length <= 2) {
      this.galleryErrorMessage = 'Cannot delete. Products must retain at least 2 images: Front View and Back View.';
      return;
    }

    if (!confirm('Are you sure you want to delete this product image?')) {
      return;
    }

    this.http.delete<any>(`${environment.apiUrl}/admin/products/${this.selectedGalleryProduct.id}/images/${imgId}`).subscribe({
      next: () => {
        this.gallerySuccessMessage = 'Image deleted successfully!';
        setTimeout(() => { this.gallerySuccessMessage = ''; }, 3000);
        this.fetchGalleryImages(this.selectedGalleryProduct!.id);
        this.fetchProducts();
      },
      error: err => {
        this.galleryErrorMessage = err.error?.message || 'Failed to delete image.';
      }
    });
  }

  // --- Product Variants & Options Management (5-Step Guided Wizard) ---
  openVariantsModal(p: ProductItem): void {
    this.selectedVariantsProduct = p;
    this.showVariantsModal = true;
    this.isLoadingVariants = true;
    this.variantsErrorMessage = '';
    this.variantsSuccessMessage = '';
    this.variantHasVariants = Boolean(p.hasVariants || (p.variants && p.variants.length > 0));
    this.variantAttributes = [];
    this.variantRows = [];
    this.combinationPreviews = [];
    this.excludedComboKeys.clear();
    this.showRegenChoiceModal = false;
    this.variantSearchQuery = '';
    this.variantSortBy = 'default';
    this.bulkSkuPrefix = p.sku || 'SKU';
    this.bulkConfirmPending = false;

    this.http.get<any>(`${environment.apiUrl}/admin/products/${p.id}/variants`).subscribe({
      next: (res) => {
        this.isLoadingVariants = false;
        const d = res?.data;
        if (d) {
          this.variantHasVariants = Boolean(d.hasVariants);
          this.variantAttributes = (d.attributes || []).map((a: any) => ({
            name: a.name || '',
            values: Array.isArray(a.values) ? a.values : [],
            draftValue: '',
          }));
          this.variantRows = (d.variants || []).map((v: any) => ({
            id: v.id,
            sku: v.sku || '',
            variantName: v.variantName || '',
            attributes: v.attributes || {},
            mrp: Number(v.mrp ?? v.sellingPrice ?? 0),
            sellingPrice: Number(v.sellingPrice ?? 0),
            stock: Number(v.stock ?? 0),
            imageUrl: v.imageUrl || null,
            isActive: v.isActive !== false,
            orderRefCount: Number(v.orderRefCount || 0),
            selected: false,
          }));
          this.refreshCombinationPreview();
        }
      },
      error: (err) => {
        this.isLoadingVariants = false;
        this.variantsErrorMessage = err?.error?.message || 'Failed to load variants.';
      },
    });
  }

  closeVariantsModal(): void {
    if (this.isSavingVariants) return;
    this.showVariantsModal = false;
    this.selectedVariantsProduct = null;
    this.variantsErrorMessage = '';
    this.variantsSuccessMessage = '';
    this.showRegenChoiceModal = false;
    this.bulkConfirmPending = false;
  }

  addVariantAttribute(): void {
    this.variantsErrorMessage = '';
    this.variantAttributes.push({ name: '', values: [], draftValue: '' });
  }

  applyPresetOptionName(idx: number, preset: string): void {
    this.variantsErrorMessage = '';
    const check = validateOptionName(this.variantAttributes, idx, preset);
    if (!check.ok) {
      this.variantsErrorMessage = check.error || 'Duplicate option name.';
      return;
    }
    this.variantAttributes[idx].name = check.normalized;
    this.refreshCombinationPreview();
  }

  onOptionNameBlur(idx: number): void {
    const attr = this.variantAttributes[idx];
    if (!attr) return;
    if (!attr.name.trim()) return;
    const check = validateOptionName(this.variantAttributes, idx, attr.name);
    if (!check.ok) {
      this.variantsErrorMessage = check.error || 'Duplicate option name.';
      attr.name = '';
      return;
    }
    this.variantsErrorMessage = '';
    attr.name = check.normalized;
    this.refreshCombinationPreview();
  }

  removeVariantAttribute(idx: number): void {
    this.variantAttributes.splice(idx, 1);
    this.variantsErrorMessage = '';
    this.refreshCombinationPreview();
  }

  addChoiceChip(attrIndex: number, event?: Event): void {
    if (event) event.preventDefault();
    const attr = this.variantAttributes[attrIndex];
    if (!attr) return;
    this.variantsErrorMessage = '';
    if (!attr.name.trim()) {
      this.variantsErrorMessage = 'Please enter an option name (e.g. Flavour or Quantity) before adding choices.';
      return;
    }
    const res = addOptionValueChip(attr, attr.draftValue || '');
    if (!res.ok) {
      this.variantsErrorMessage = res.error || 'Invalid choice value.';
      return;
    }
    attr.values = res.values;
    attr.draftValue = '';
    this.refreshCombinationPreview();
  }

  removeChoiceChip(attrIndex: number, valIndex: number): void {
    const attr = this.variantAttributes[attrIndex];
    if (!attr) return;
    attr.values.splice(valIndex, 1);
    this.refreshCombinationPreview();
  }

  get validWizardOptions(): VariantAttributeConfig[] {
    return this.variantAttributes.filter((o) => o.name.trim().length > 0 && o.values.length > 0);
  }

  get totalPossibleCombinations(): number {
    return computeTotalCombinationsCount(this.variantAttributes);
  }

  get includedPreviewCount(): number {
    return this.combinationPreviews.filter((p) => !p.excluded).length;
  }

  get excludedPreviewCount(): number {
    return this.combinationPreviews.filter((p) => p.excluded).length;
  }

  refreshCombinationPreview(): void {
    const res = buildCombinationPreviews(
      this.variantAttributes,
      this.variantRows,
      this.excludedComboKeys
    );
    this.combinationPreviews = res.combinations;
  }

  togglePreviewExclusion(preview: WizardCombinationPreview): void {
    if (this.excludedComboKeys.has(preview.key)) {
      this.excludedComboKeys.delete(preview.key);
      preview.excluded = false;
    } else {
      this.excludedComboKeys.add(preview.key);
      preview.excluded = true;
    }
  }

  restoreAllExcludedCombinations(): void {
    this.excludedComboKeys.clear();
    this.combinationPreviews.forEach((p) => (p.excluded = false));
  }

  requestGenerateCombinations(): void {
    this.variantsErrorMessage = '';
    if (this.totalPossibleCombinations === 0) {
      this.variantsErrorMessage = 'Add at least one option name and one choice value first.';
      return;
    }
    if (this.totalPossibleCombinations > this.maxVariantCombinations) {
      this.variantsErrorMessage = `Too many combinations (${this.totalPossibleCombinations}). Maximum allowed per batch is ${this.maxVariantCombinations}.`;
      return;
    }
    if (this.includedPreviewCount === 0) {
      this.variantsErrorMessage = 'All combinations are excluded. Restore at least one combination to generate.';
      return;
    }

    if (this.variantRows.length > 0) {
      this.showRegenChoiceModal = true;
      return;
    }
    this.applyGeneratedCombinations('preserve');
  }

  applyGeneratedCombinations(mode: 'preserve' | 'replace-unreferenced'): void {
    this.showRegenChoiceModal = false;
    this.variantHasVariants = true;
    const baseSelling = Number(this.selectedVariantsProduct?.discountedPrice ?? this.selectedVariantsProduct?.basePrice ?? 0);
    const baseMrp = Number(this.selectedVariantsProduct?.basePrice ?? baseSelling);
    const res = applyCombinationsToVariants({
      previews: this.combinationPreviews,
      existingVariants: this.variantRows,
      baseSku: this.selectedVariantsProduct?.sku || 'SKU',
      defaultMrp: baseMrp,
      defaultSellingPrice: baseSelling,
      mode,
    });
    this.variantRows = res.variants;
    this.refreshCombinationPreview();
    if (res.skippedReferencedCount > 0) {
      this.variantsSuccessMessage = `Updated combinations (${res.addedCount} added; ${res.skippedReferencedCount} existing order-referenced variant(s) preserved).`;
    } else if (res.addedCount > 0) {
      this.variantsSuccessMessage = `Added ${res.addedCount} new variant combination(s). Review pricing and stock below.`;
    } else {
      this.variantsSuccessMessage = 'All selected combinations are already in your variant list.';
    }
    setTimeout(() => (this.variantsSuccessMessage = ''), 4000);
  }

  get filteredAndSortedVariants(): AdminVariantRow[] {
    let list = [...this.variantRows];
    const q = this.variantSearchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (v) =>
          (v.variantName || '').toLowerCase().includes(q) ||
          (v.sku || '').toLowerCase().includes(q) ||
          Object.values(v.attributes || {}).some((val) => val.toLowerCase().includes(q))
      );
    }
    if (this.variantSortBy === 'name-asc') {
      list.sort((a, b) => (a.variantName || a.sku).localeCompare(b.variantName || b.sku));
    } else if (this.variantSortBy === 'price-asc') {
      list.sort((a, b) => a.sellingPrice - b.sellingPrice);
    } else if (this.variantSortBy === 'stock-asc') {
      list.sort((a, b) => a.stock - b.stock);
    }
    return list;
  }

  get selectedVariantCount(): number {
    return this.variantRows.filter((v) => v.selected).length;
  }

  get allVisibleVariantsSelected(): boolean {
    const visible = this.filteredAndSortedVariants;
    return visible.length > 0 && visible.every((v) => v.selected);
  }

  toggleSelectAllVisibleVariants(checked: boolean): void {
    this.filteredAndSortedVariants.forEach((v) => (v.selected = checked));
    this.bulkConfirmPending = false;
  }

  requestBulkEditApply(): void {
    this.variantsErrorMessage = '';
    if (this.selectedVariantCount === 0) {
      this.variantsErrorMessage = 'Select at least one variant to bulk edit.';
      return;
    }
    this.bulkConfirmPending = true;
  }

  confirmBulkEditApply(): void {
    this.bulkConfirmPending = false;
    this.variantsErrorMessage = '';
    let action: BulkEditAction;
    if (this.bulkActionType === 'SET_SELLING_PRICE') {
      action = { type: 'SET_SELLING_PRICE', value: Number(this.bulkNumericValue) };
    } else if (this.bulkActionType === 'SET_MRP') {
      action = { type: 'SET_MRP', value: Number(this.bulkNumericValue) };
    } else if (this.bulkActionType === 'SET_STOCK') {
      action = { type: 'SET_STOCK', value: Number(this.bulkNumericValue) };
    } else if (this.bulkActionType === 'ACTIVATE') {
      action = { type: 'SET_ACTIVE', value: true };
    } else if (this.bulkActionType === 'DEACTIVATE') {
      action = { type: 'SET_ACTIVE', value: false };
    } else {
      action = { type: 'GENERATE_SKUS', baseSku: this.bulkSkuPrefix || this.selectedVariantsProduct?.sku || 'SKU' };
    }

    const res = applyBulkEditToVariants(this.variantRows, action);
    if (!res.ok) {
      this.variantsErrorMessage = res.error || 'Bulk edit failed validation.';
      return;
    }
    this.variantRows = res.variants;
    this.variantsSuccessMessage = `Updated ${res.updatedCount} selected variant(s). Click "Save Variants & Options" to persist.`;
    setTimeout(() => (this.variantsSuccessMessage = ''), 4000);
  }

  addManualVariantRow(): void {
    this.variantHasVariants = true;
    const attrs: Record<string, string> = {};
    for (const a of this.variantAttributes) {
      if (a.name.trim()) attrs[a.name.trim()] = a.values[0] || '';
    }
    const parentSku = this.selectedVariantsProduct?.sku || 'SKU';
    const baseSelling = Number(this.selectedVariantsProduct?.discountedPrice ?? this.selectedVariantsProduct?.basePrice ?? 100);
    const baseMrp = Number(this.selectedVariantsProduct?.basePrice ?? baseSelling);
    this.variantRows.push({
      id: null,
      sku: `${parentSku}-V${this.variantRows.length + 1}`,
      variantName: Object.values(attrs).filter(Boolean).join(' / '),
      attributes: attrs,
      mrp: baseMrp > 0 ? baseMrp : 100,
      sellingPrice: baseSelling > 0 ? baseSelling : 100,
      stock: 0,
      imageUrl: null,
      isActive: true,
      orderRefCount: 0,
      selected: false,
    });
  }

  moveVariantRow(row: AdminVariantRow, delta: -1 | 1): void {
    const index = this.variantRows.indexOf(row);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= this.variantRows.length) return;
    const tmp = this.variantRows[index];
    this.variantRows[index] = this.variantRows[target];
    this.variantRows[target] = tmp;
  }

  removeVariantRow(row: AdminVariantRow): void {
    if (row?.orderRefCount && row.orderRefCount > 0) {
      this.variantsErrorMessage = `Variant "${row.sku}" has ${row.orderRefCount} historical order(s). Deactivate it instead of deleting.`;
      return;
    }
    const index = this.variantRows.indexOf(row);
    if (index >= 0) {
      this.variantRows.splice(index, 1);
      this.refreshCombinationPreview();
    }
  }

  onVariantImageUpload(event: Event, row: AdminVariantRow): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const index = this.variantRows.indexOf(row);
    this.uploadingVariantIndex = index;
    this.variantsErrorMessage = '';
    const formData = new FormData();
    formData.append('file', file);
    this.http.post<any>(`${environment.apiUrl}/admin/media/upload`, formData).subscribe({
      next: (res) => {
        this.uploadingVariantIndex = null;
        const url = res?.data?.url || res?.data?.imageUrl || res?.url;
        if (url && row) {
          row.imageUrl = url;
        }
        input.value = '';
      },
      error: (err) => {
        this.uploadingVariantIndex = null;
        this.variantsErrorMessage = err?.error?.message || 'Failed to upload variant image.';
        input.value = '';
      },
    });
  }

  private buildClientComboKey(attrs: Record<string, string>): string {
    return buildComboKey(attrs);
  }

  getVariantDiscountPct(v: AdminVariantRow): number {
    if (!v.mrp || v.mrp <= 0 || !v.sellingPrice || v.sellingPrice <= 0 || v.mrp <= v.sellingPrice) return 0;
    return Math.round(((v.mrp - v.sellingPrice) / v.mrp) * 100);
  }

  saveProductVariants(): void {
    if (!this.selectedVariantsProduct || this.isSavingVariants) return;
    this.variantsErrorMessage = '';
    this.variantsSuccessMessage = '';

    const cleanAttrs = this.variantAttributes
      .filter((a) => a.name.trim() && a.values.length > 0)
      .map((a) => ({ name: a.name.trim(), values: a.values }));

    if (this.variantHasVariants && this.variantRows.length === 0) {
      this.variantsErrorMessage = 'Add at least one variant or switch product type to Simple Product.';
      return;
    }

    const skus = new Set<string>();
    const combos = new Set<string>();
    for (let i = 0; i < this.variantRows.length; i++) {
      const r = this.variantRows[i];
      if (!r.sku.trim()) {
        this.variantsErrorMessage = `Variant #${i + 1}: SKU is required.`;
        return;
      }
      const skuKey = r.sku.trim().toUpperCase();
      if (skus.has(skuKey)) {
        this.variantsErrorMessage = `Duplicate SKU "${r.sku}" in variant list.`;
        return;
      }
      skus.add(skuKey);

      if (!(r.sellingPrice > 0) || !(r.mrp >= r.sellingPrice)) {
        this.variantsErrorMessage = `Variant "${r.sku}": Selling price must be > 0 and MRP must be >= Selling price.`;
        return;
      }
      if (r.stock < 0 || !Number.isInteger(Number(r.stock))) {
        this.variantsErrorMessage = `Variant "${r.sku}": Stock must be a non-negative integer.`;
        return;
      }
      const cKey = this.buildClientComboKey(r.attributes) || `name=${(r.variantName || '').trim().toLowerCase()}`;
      if (combos.has(cKey)) {
        this.variantsErrorMessage = `Duplicate attribute combination detected for "${r.sku}".`;
        return;
      }
      combos.add(cKey);
    }

    this.isSavingVariants = true;
    const payload = {
      hasVariants: this.variantHasVariants,
      attributes: cleanAttrs,
      variants: this.variantRows.map((r, idx) => ({
        id: r.id || null,
        sku: r.sku.trim(),
        variantName: r.variantName?.trim() || Object.values(r.attributes || {}).filter(Boolean).join(' / ') || r.sku.trim(),
        attributes: r.attributes || {},
        mrp: Number(r.mrp),
        sellingPrice: Number(r.sellingPrice),
        stock: Number(r.stock),
        imageUrl: r.imageUrl || null,
        isActive: Boolean(r.isActive),
        sortOrder: idx,
      })),
    };

    this.http
      .put<any>(`${environment.apiUrl}/admin/products/${this.selectedVariantsProduct.id}/variants`, payload)
      .subscribe({
        next: () => {
          this.isSavingVariants = false;
          this.variantsSuccessMessage = 'Product variants & options saved successfully!';
          this.fetchProducts();
          setTimeout(() => {
            this.variantsSuccessMessage = '';
          }, 3500);
        },
        error: (err) => {
          this.isSavingVariants = false;
          this.variantsErrorMessage = err?.error?.message || 'Failed to save product variants.';
        },
      });
  }
}
