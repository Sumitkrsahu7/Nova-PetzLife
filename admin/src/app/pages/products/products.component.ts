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
}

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

  // Price Editing Modal
  showPriceModal = false;
  selectedPriceProduct: ProductItem | null = null;
  editBasePrice = 0;
  editDiscountedPrice = 0;
  priceModalError = '';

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
    this.fetchArchivedProducts();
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

  fetchProducts(): void {
    this.isLoading = true;
    this.catalogPage = 0;
    const url = `${environment.apiUrl}/admin/products?archived=all&page=0&size=200`;

    this.http.get<any>(url).subscribe({
      next: res => {
        this.isLoading = false;
        if (res?.success && res.data?.content) {
          this.products = res.data.content;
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
        this.fetchArchivedProducts();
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
        this.fetchArchivedProducts();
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
        this.fetchArchivedProducts();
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

  openPriceModal(p: ProductItem): void {
    this.selectedPriceProduct = p;
    this.editBasePrice = p.basePrice;
    this.editDiscountedPrice = p.discountedPrice || p.basePrice;
    this.priceModalError = '';
    this.showPriceModal = true;
  }

  saveQuickPrice(): void {
    if (!this.selectedPriceProduct || this.editBasePrice <= 0) {
      this.priceModalError = 'Base price must be greater than zero.';
      return;
    }

    const payload = {
      basePrice: Number(this.editBasePrice),
      discountedPrice: Number(this.editDiscountedPrice)
    };

    // Update product via update endpoint preserving existing metadata
    this.http.put<any>(`${environment.apiUrl}/admin/products/${this.selectedPriceProduct.id}`, {
      name: this.selectedPriceProduct.name,
      sku: this.selectedPriceProduct.sku,
      brandId: this.selectedPriceProduct.brandId,
      categoryId: this.selectedPriceProduct.categoryId,
      basePrice: payload.basePrice,
      discountedPrice: payload.discountedPrice
    }).subscribe({
      next: res => {
        if (this.selectedPriceProduct) {
          this.selectedPriceProduct.basePrice = payload.basePrice;
          this.selectedPriceProduct.discountedPrice = payload.discountedPrice;
        }
        this.showPriceModal = false;
        this.fetchProducts();
      },
      error: err => {
        this.priceModalError = err.error?.message || 'Failed to update pricing.';
      }
    });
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
    const allowedMime = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/x-png', 'image/webp', 'image/gif']);
    const allowedExt = /\.(jpe?g|jfif|png|webp|gif)$/i;
    const typeOk = file.type ? allowedMime.has(file.type.toLowerCase()) : allowedExt.test(file.name);
    if (!typeOk && !allowedExt.test(file.name)) {
      return `${file.name}: Only JPG, PNG, WEBP, and GIF images are allowed.`;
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
      },
      error: err => {
        this.galleryErrorMessage = err.error?.message || 'Failed to delete image.';
      }
    });
  }
}
