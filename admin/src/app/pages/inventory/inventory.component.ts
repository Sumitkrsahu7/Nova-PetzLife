import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';
import { PaginationComponent } from '../../components/pagination/pagination.component';
import {
  InventoryFilterableRecord,
  InventoryHealthFilter,
  InventorySortOption,
  InventoryStatusFilter,
  extractUniqueFilterOptions,
  filterAndSortInventory,
  normalizeFilterLabel
} from './inventory-filter.util';

export interface InventoryRecord extends InventoryFilterableRecord {
  petType: string;
  basePrice: number;
  discountedPrice?: number | null;
  isActive: boolean;
}

@Component({
  selector: 'app-inventory',
  standalone: true,
  imports: [CommonModule, FormsModule, BackButtonComponent, PaginationComponent],
  templateUrl: './inventory.component.html',
  styleUrls: ['./inventory.component.scss']
})
export class InventoryComponent implements OnInit {
  inventoryList: InventoryRecord[] = [];
  isLoading = false;
  loadError = '';
  showLowStockOnly = false;
  statusFilter: InventoryStatusFilter = 'ALL';
  healthFilter: InventoryHealthFilter = 'ALL';
  selectedBrand = 'ALL';
  selectedCategory = 'ALL';
  searchQuery = '';
  sortBy: InventorySortOption = 'stock-asc';

  // Pagination state
  currentPage = 0;
  pageSize = 10;

  // Memoized derived state (recomputed only on data/filter/pagination changes)
  availableBrands: string[] = [];
  availableCategories: string[] = [];
  displayedInventory: InventoryRecord[] = [];
  paginatedInventory: InventoryRecord[] = [];
  totalElements = 0;

  // Threshold modal state
  showThresholdModal = false;
  thresholdItem: InventoryRecord | null = null;
  minThresholdInput: string | number = 5;
  criticalThresholdInput: string | number = 2;
  thresholdError = '';
  isSavingThreshold = false;

  // Bulk Stock Update Modal & History State
  showBulkModal = false;
  bulkActiveTab: 'upload' | 'history' = 'upload';
  bulkFile: File | null = null;
  bulkFileName = '';
  bulkUploadDate = '';
  bulkIdempotencyKey = '';
  bulkError = '';
  isUploadingBulk = false;
  bulkResult: any = null;
  bulkHistory: any[] = [];
  bulkHistoryPage = 0;
  bulkHistorySize = 10;
  bulkHistoryTotal = 0;
  isLoadingBulkHistory = false;
  selectedBulkDetail: any = null;
  isLoadingBulkDetail = false;

  get hasActiveFilters(): boolean {
    return (
      this.statusFilter !== 'ALL' ||
      this.healthFilter !== 'ALL' ||
      this.selectedBrand !== 'ALL' ||
      this.selectedCategory !== 'ALL' ||
      this.searchQuery.trim().length > 0 ||
      this.showLowStockOnly
    );
  }

  private recomputeFilterOptions(): void {
    this.availableBrands = extractUniqueFilterOptions(this.inventoryList.map(i => i.brandName));
    this.availableCategories = extractUniqueFilterOptions(this.inventoryList.map(i => i.categoryName));
  }

  private recomputeDisplayedInventory(): void {
    this.displayedInventory = filterAndSortInventory(this.inventoryList, {
      statusFilter: this.statusFilter,
      healthFilter: this.healthFilter,
      selectedBrand: this.selectedBrand,
      selectedCategory: this.selectedCategory,
      searchQuery: this.searchQuery,
      showLowStockOnly: this.showLowStockOnly,
      sortBy: this.sortBy
    });
    this.totalElements = this.displayedInventory.length;
    this.updatePaginatedSlice();
  }

  private updatePaginatedSlice(): void {
    const start = this.currentPage * this.pageSize;
    this.paginatedInventory = this.displayedInventory.slice(start, start + this.pageSize);
  }

  onFilterChange(): void {
    this.currentPage = 0;
    this.recomputeDisplayedInventory();
  }

  clearSearch(): void {
    this.searchQuery = '';
    this.currentPage = 0;
    this.recomputeDisplayedInventory();
  }

  clearFilters(): void {
    this.statusFilter = 'ALL';
    this.healthFilter = 'ALL';
    this.selectedBrand = 'ALL';
    this.selectedCategory = 'ALL';
    this.searchQuery = '';
    this.showLowStockOnly = false;
    this.currentPage = 0;
    this.recomputeDisplayedInventory();
  }

  onPageChange(page: number): void {
    this.currentPage = page;
    this.updatePaginatedSlice();
  }

  onPageSizeChange(size: number): void {
    this.pageSize = size;
    this.currentPage = 0;
    this.updatePaginatedSlice();
  }

  trackByInventoryId(_index: number, item: InventoryRecord): number {
    return item.id;
  }

  trackByBatchId(_index: number, batch: any): number {
    return batch.id;
  }

  // Adjust Modal
  showModal = false;
  selectedItem: InventoryRecord | null = null;
  adjustDirection: 'INCREASE' | 'DECREASE' = 'INCREASE';
  adjustmentQty = 1;
  adjustmentInput = '1';
  adjustReason = 'Stock shipment arrival';
  modalErrorMessage = '';
  isSubmittingAdjustment = false;

  constructor(
    private http: HttpClient,
    private route: ActivatedRoute,
    private adminAuth: AdminAuthService
  ) { }

  get canAdjustInventory(): boolean {
    return (
      this.adminAuth.hasRole('ROLE_SUPER_ADMIN') ||
      this.adminAuth.hasPermission('INVENTORY_EDIT') ||
      this.adminAuth.hasPermission('MANAGE_INVENTORY')
    );
  }

  // Batch & Expiry Modal
  showBatchModal = false;
  batchItem: InventoryRecord | null = null;
  itemBatches: any[] = [];
  isLoadingBatches = false;
  isSavingBatch = false;
  batchError = '';
  batchForm = {
    batchNumber: '',
    mfgDate: '',
    receivedAt: '',
    expiryDate: '',
    quantity: 10,
    notes: ''
  };

  private destroyRef = inject(DestroyRef);
  private pendingProductId: number | null = null;
  private pendingAdjustAction = false;

  ngOnInit(): void {
    this.route.queryParams
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(params => {
        const h = String(params['health'] || '').toUpperCase();
        if (['LOW_STOCK', 'OUT_OF_STOCK', 'EXPIRING_SOON', 'EXPIRED', 'HEALTHY'].includes(h)) {
          this.healthFilter = h as InventoryHealthFilter;
        }
        if (params['productId'] && /^\d+$/.test(String(params['productId']))) {
          this.pendingProductId = Number(params['productId']);
        }
        if (params['action'] === 'adjust') {
          this.pendingAdjustAction = true;
          this.tryOpenPendingAdjustModal();
        }
        if (this.inventoryList.length > 0) {
          this.recomputeDisplayedInventory();
        }
      });
    this.fetchInventory();
  }

  fetchInventory(): void {
    this.isLoading = true;
    this.loadError = '';
    this.http.get<any>(`${environment.apiUrl}/admin/inventory`).subscribe({
      next: res => {
        this.isLoading = false;
        if (res?.success && res.data && res.data.length > 0) {
          this.inventoryList = res.data.map((item: any) => ({
            id: item.id,
            productId: item.productId,
            variantId: item.variantId ?? null,
            productName: item.productName || '',
            sku: item.sku || 'SKU-000',
            brandName: normalizeFilterLabel(item.brandName),
            categoryName: normalizeFilterLabel(item.categoryName),
            petType: item.petType || 'ALL',
            basePrice: Number(item.basePrice ?? 0),
            discountedPrice: item.discountedPrice ?? null,
            isActive: item.isActive !== undefined ? Boolean(item.isActive) : true,
            availableStock: Number(item.availableStock ?? 0),
            reservedStock: Number(item.reservedStock ?? 0),
            minThreshold: Number(item.minThreshold ?? 5),
            criticalThreshold: Number(item.criticalThreshold ?? 2),
            stockStatus: item.stockStatus || 'IN_STOCK',
            nearestExpiryDate: item.nearestExpiryDate ?? null,
            daysUntilExpiry: item.daysUntilExpiry ?? null,
            expiryStatus: item.expiryStatus ?? null,
            activeBatchCount: Number(item.activeBatchCount ?? 0),
            expiredBatchCount: Number(item.expiredBatchCount ?? 0),
            expiredUnits: Number(item.expiredUnits ?? 0),
            isLowStock:
              item.isLowStock !== undefined
                ? Boolean(item.isLowStock)
                : Number(item.availableStock ?? 0) <= Number(item.minThreshold ?? 5)
          }));
          if (this.pendingProductId !== null) {
            const matched = this.inventoryList.find(i => i.productId === this.pendingProductId);
            if (matched) {
              this.searchQuery = matched.variantId != null
                ? matched.productName.replace(/\s*\([^)]*\)\s*$/, '').trim()
                : matched.productName;
            }
            this.pendingProductId = null;
          }
          this.recomputeFilterOptions();
          this.recomputeDisplayedInventory();
          this.tryOpenPendingAdjustModal();
        } else {
          this.fallbackFetchLowStock();
        }
      },
      error: () => {
        this.loadError = 'Unable to load full inventory list. Showing available low-stock records.';
        this.fallbackFetchLowStock();
      }
    });
  }

  private fallbackFetchLowStock(): void {
    this.http.get<any>(`${environment.apiUrl}/admin/analytics/low-stock`).subscribe({
      next: res => {
        this.isLoading = false;
        if (res?.success && res.data && res.data.length > 0) {
          this.inventoryList = res.data.map((item: any) => ({
            id: item.inventoryId || item.id,
            productId: item.productId,
            productName: item.productName || '',
            sku: item.sku || 'SKU-000',
            brandName: normalizeFilterLabel(item.brandName),
            categoryName: normalizeFilterLabel(item.categoryName),
            petType: item.petType || 'ALL',
            basePrice: Number(item.basePrice ?? 0),
            discountedPrice: item.discountedPrice ?? null,
            isActive: item.isActive !== undefined ? Boolean(item.isActive) : true,
            availableStock: Number(item.availableStock ?? 0),
            reservedStock: Number(item.reservedStock ?? 0),
            minThreshold: Number(item.minThreshold ?? 5),
            isLowStock: Number(item.availableStock ?? 0) <= Number(item.minThreshold ?? 5)
          }));
          if (this.pendingProductId !== null) {
            const matched = this.inventoryList.find(i => i.productId === this.pendingProductId);
            if (matched) {
              this.searchQuery = matched.variantId != null
                ? matched.productName.replace(/\s*\([^)]*\)\s*$/, '').trim()
                : matched.productName;
            }
            this.pendingProductId = null;
          }
          this.recomputeFilterOptions();
          this.recomputeDisplayedInventory();
          this.tryOpenPendingAdjustModal();
        } else {
          this.inventoryList = [];
          this.recomputeFilterOptions();
          this.recomputeDisplayedInventory();
        }
      },
      error: () => {
        this.isLoading = false;
        this.inventoryList = [];
        this.recomputeFilterOptions();
        this.recomputeDisplayedInventory();
      }
    });
  }

  private tryOpenPendingAdjustModal(): void {
    if (this.pendingAdjustAction && this.canAdjustInventory && this.inventoryList.length > 0 && !this.showModal) {
      this.pendingAdjustAction = false;
      this.openAdjustModal(this.inventoryList[0]);
    }
  }

  openAdjustModal(item: InventoryRecord): void {
    if (!this.canAdjustInventory) return;
    this.selectedItem = item;
    this.adjustDirection = 'INCREASE';
    this.adjustmentQty = 1;
    this.adjustmentInput = '1';
    this.adjustReason = 'Stock shipment arrival at Kuravankonam';
    this.modalErrorMessage = '';
    this.isSubmittingAdjustment = false;
    this.showModal = true;
  }

  setAdjustDirection(dir: 'INCREASE' | 'DECREASE'): void {
    this.adjustDirection = dir;
    this.modalErrorMessage = '';
    if (dir === 'DECREASE' && this.selectedItem && this.selectedItem.availableStock <= 0) {
      this.modalErrorMessage = 'Product is out of stock. No units are available to reduce.';
    } else if (
      dir === 'DECREASE' &&
      this.selectedItem &&
      this.parsedAdjustmentQty !== null &&
      this.parsedAdjustmentQty > this.selectedItem.availableStock
    ) {
      this.modalErrorMessage = 'Insufficient stock. You cannot reduce more units than are currently available.';
    }
  }

  get parsedAdjustmentQty(): number | null {
    const trimmed = String(this.adjustmentInput ?? '').trim();
    if (!trimmed || !/^\d+$/.test(trimmed)) return null;
    const num = Number(trimmed);
    if (!Number.isInteger(num) || num <= 0) return null;
    return num;
  }

  get adjustmentValidationError(): string | null {
    if (!this.selectedItem) return null;
    const qty = this.parsedAdjustmentQty;
    if (qty === null) {
      return 'Please enter a valid whole number greater than 0.';
    }
    if (this.adjustDirection === 'DECREASE') {
      if (this.selectedItem.availableStock <= 0) {
        return 'Product is out of stock. No units are available to reduce.';
      }
      if (qty > this.selectedItem.availableStock) {
        return 'Insufficient stock. You cannot reduce more units than are currently available.';
      }
    }
    return null;
  }

  get projectedFinalStock(): number {
    if (!this.selectedItem) return 0;
    const qty = this.parsedAdjustmentQty ?? 0;
    return this.adjustDirection === 'INCREASE'
      ? this.selectedItem.availableStock + qty
      : Math.max(0, this.selectedItem.availableStock - qty);
  }

  incrementQty(): void {
    const base = this.parsedAdjustmentQty ?? 0;
    const next = base + 1;
    this.adjustmentQty = next;
    this.adjustmentInput = String(next);
    this.modalErrorMessage = this.adjustmentValidationError || '';
  }

  decrementQty(): void {
    const base = this.parsedAdjustmentQty ?? 1;
    if (base <= 1) return;
    const next = base - 1;
    this.adjustmentQty = next;
    this.adjustmentInput = String(next);
    this.modalErrorMessage = this.adjustmentValidationError || '';
  }

  onAdjustmentInputChange(val: string): void {
    this.adjustmentInput = val;
    const parsed = this.parsedAdjustmentQty;
    if (parsed !== null) {
      this.adjustmentQty = parsed;
    }
    this.modalErrorMessage = this.adjustmentValidationError || '';
  }

  saveAdjustment(): void {
    if (!this.selectedItem || this.isSubmittingAdjustment) return;

    const validationError = this.adjustmentValidationError;
    if (validationError) {
      this.modalErrorMessage = validationError;
      return;
    }
    const qty = this.parsedAdjustmentQty!;
    if (!this.adjustReason.trim()) {
      this.modalErrorMessage = 'Please provide an adjustment reason.';
      return;
    }

    this.modalErrorMessage = '';
    this.isSubmittingAdjustment = true;

    const payload = {
      inventoryId: this.selectedItem.id,
      productId: this.selectedItem.productId,
      direction: this.adjustDirection,
      quantity: qty,
      reason: this.adjustReason.trim()
    };

    this.http.post<any>(`${environment.apiUrl}/admin/inventory/adjust`, payload).subscribe({
      next: res => {
        this.isSubmittingAdjustment = false;
        if (res?.success) {
          this.showModal = false;
          this.fetchInventory();
        } else {
          this.modalErrorMessage = res?.message || 'Failed to adjust stock';
        }
      },
      error: err => {
        this.isSubmittingAdjustment = false;
        this.modalErrorMessage = err.error?.message || 'Failed to adjust stock';
      }
    });
  }

  openBatchModal(item: InventoryRecord): void {
    this.batchItem = item;
    this.showBatchModal = true;
    this.batchError = '';
    this.batchForm = {
      batchNumber: `B-${Date.now().toString().slice(-6)}`,
      mfgDate: '',
      receivedAt: new Date().toISOString().slice(0, 10),
      expiryDate: '',
      quantity: 10,
      notes: ''
    };
    this.loadBatchesForItem(item);
  }

  loadBatchesForItem(item: InventoryRecord): void {
    this.isLoadingBatches = true;
    const qs = item.variantId
      ? `productId=${item.productId}&variantId=${item.variantId}`
      : `productId=${item.productId}`;
    this.http.get<any>(`${environment.apiUrl}/admin/inventory/batches?${qs}`).subscribe({
      next: res => {
        this.isLoadingBatches = false;
        this.itemBatches = res?.success ? (res.data || []) : [];
      },
      error: () => {
        this.isLoadingBatches = false;
        this.batchError = 'Failed to load batches for this item.';
      }
    });
  }

  addBatch(): void {
    if (!this.batchItem || this.isSavingBatch) return;
    if (!this.batchForm.batchNumber.trim() || !this.batchForm.expiryDate) {
      this.batchError = 'Batch number and expiry date are required.';
      return;
    }
    this.isSavingBatch = true;
    this.batchError = '';
    this.http
      .post<any>(`${environment.apiUrl}/admin/inventory/batches`, {
        productId: this.batchItem.productId,
        variantId: this.batchItem.variantId ?? null,
        batchNumber: this.batchForm.batchNumber.trim(),
        mfgDate: this.batchForm.mfgDate || null,
        receivedAt: this.batchForm.receivedAt || null,
        expiryDate: this.batchForm.expiryDate,
        quantity: Number(this.batchForm.quantity),
        notes: this.batchForm.notes.trim() || null
      })
      .subscribe({
        next: () => {
          this.isSavingBatch = false;
          this.loadBatchesForItem(this.batchItem!);
          this.fetchInventory();
        },
        error: err => {
          this.isSavingBatch = false;
          this.batchError = err?.error?.message || 'Failed to add batch.';
        }
      });
  }

  deleteBatch(batch: any): void {
    if (!this.batchItem) return;
    this.http.delete<any>(`${environment.apiUrl}/admin/inventory/batches/${batch.id}`).subscribe({
      next: () => {
        this.loadBatchesForItem(this.batchItem!);
        this.fetchInventory();
      },
      error: err => {
        this.batchError = err?.error?.message || 'Failed to remove batch.';
      }
    });
  }

  openThresholdModal(item: InventoryRecord): void {
    this.thresholdItem = item;
    this.minThresholdInput = String(item.minThreshold ?? 5);
    this.criticalThresholdInput = String(item.criticalThreshold ?? 2);
    this.thresholdError = '';
    this.showThresholdModal = true;
  }

  saveThresholds(): void {
    if (!this.thresholdItem || this.isSavingThreshold) return;
    const rawMin = String(this.minThresholdInput ?? '').trim();
    const rawCrit = String(this.criticalThresholdInput ?? '').trim();
    if (!rawMin || !rawCrit) {
      this.thresholdError = 'Both low-stock and critical-stock thresholds are required.';
      return;
    }
    if (!/^\d+$/.test(rawMin) || !/^\d+$/.test(rawCrit)) {
      this.thresholdError = 'Thresholds must be whole numbers of 0 or more.';
      return;
    }
    const minT = Number(rawMin);
    const critT = Number(rawCrit);

    this.thresholdError = '';
    this.isSavingThreshold = true;
    this.http
      .post<any>(`${environment.apiUrl}/admin/inventory/adjust`, {
        inventoryId: this.thresholdItem.id,
        productId: this.thresholdItem.productId,
        minThreshold: minT,
        criticalThreshold: Math.min(minT, critT),
        reason: 'Threshold update from Inventory Control'
      })
      .subscribe({
        next: res => {
          this.isSavingThreshold = false;
          if (res?.success) {
            this.showThresholdModal = false;
            this.fetchInventory();
          } else {
            this.thresholdError = res?.message || 'Failed to update thresholds.';
          }
        },
        error: err => {
          this.isSavingThreshold = false;
          this.thresholdError = err?.error?.message || 'Failed to update thresholds.';
        }
      });
  }

  // =========================================================================
  // Bulk Stock Update Modal & Upload History
  // =========================================================================
  openBulkModal(tab: 'upload' | 'history' = 'upload'): void {
    this.bulkActiveTab = tab;
    this.bulkError = '';
    this.bulkResult = null;
    this.selectedBulkDetail = null;
    this.bulkFile = null;
    this.bulkFileName = '';
    this.bulkUploadDate = new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    this.bulkIdempotencyKey = this.generateIdempotencyKey();
    this.showBulkModal = true;
    this.fetchBulkHistory(0);
  }

  closeBulkModal(): void {
    if (this.isUploadingBulk) return;
    this.showBulkModal = false;
    this.selectedBulkDetail = null;
    this.bulkError = '';
  }

  switchBulkTab(tab: 'upload' | 'history'): void {
    this.bulkActiveTab = tab;
    this.bulkError = '';
    this.selectedBulkDetail = null;
    if (tab === 'history') {
      this.fetchBulkHistory(this.bulkHistoryPage);
    }
  }

  private generateIdempotencyKey(): string {
    return `bulk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  onBulkFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    this.bulkError = '';
    this.bulkResult = null;

    if (!file) {
      this.bulkFile = null;
      this.bulkFileName = '';
      return;
    }

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls') && !lower.endsWith('.csv')) {
      this.bulkError = 'Unsupported file format. Please choose an .xlsx, .xls, or .csv file.';
      this.bulkFile = null;
      this.bulkFileName = '';
      input.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      this.bulkError = 'File exceeds the maximum allowed size of 5 MB.';
      this.bulkFile = null;
      this.bulkFileName = '';
      input.value = '';
      return;
    }

    this.bulkFile = file;
    this.bulkFileName = file.name;
    this.bulkIdempotencyKey = this.generateIdempotencyKey();
  }

  startNewBulkUpload(): void {
    this.bulkFile = null;
    this.bulkFileName = '';
    this.bulkResult = null;
    this.bulkError = '';
    this.bulkIdempotencyKey = this.generateIdempotencyKey();
  }

  uploadBulkFile(): void {
    if (!this.bulkFile || this.isUploadingBulk) return;
    this.bulkError = '';
    this.isUploadingBulk = true;

    const formData = new FormData();
    formData.append('file', this.bulkFile);
    formData.append('fileName', (this.bulkFileName || this.bulkFile.name).trim());
    formData.append('idempotencyKey', this.bulkIdempotencyKey || this.generateIdempotencyKey());

    this.http.post<any>(`${environment.apiUrl}/admin/inventory/bulk-upload`, formData).subscribe({
      next: res => {
        this.isUploadingBulk = false;
        if (res?.success && res.data) {
          this.bulkResult = res.data;
          this.fetchInventory();
          this.fetchBulkHistory(0);
        } else {
          this.bulkError = res?.message || 'Bulk stock update failed.';
        }
      },
      error: err => {
        this.isUploadingBulk = false;
        this.bulkError = err?.error?.message || 'Bulk stock update failed. Please check the file and try again.';
        this.bulkIdempotencyKey = this.generateIdempotencyKey();
      }
    });
  }

  downloadBulkTemplate(format: 'xlsx' | 'csv' = 'xlsx'): void {
    this.bulkError = '';
    this.http
      .get(`${environment.apiUrl}/admin/inventory/bulk-upload/template?format=${format}`, {
        responseType: 'blob'
      })
      .subscribe({
        next: blob => this.triggerBlobDownload(blob, `bulk_stock_update_template.${format}`),
        error: () => {
          this.bulkError = 'Failed to download sample template.';
        }
      });
  }

  fetchBulkHistory(page = 0): void {
    this.isLoadingBulkHistory = true;
    this.bulkHistoryPage = page;
    this.http
      .get<any>(`${environment.apiUrl}/admin/inventory/bulk-uploads?page=${page}&size=${this.bulkHistorySize}`)
      .subscribe({
        next: res => {
          this.isLoadingBulkHistory = false;
          if (res?.success && res.data) {
            this.bulkHistory = res.data.content || [];
            this.bulkHistoryTotal = Number(res.data.totalElements || 0);
          }
        },
        error: () => {
          this.isLoadingBulkHistory = false;
        }
      });
  }

  viewBulkDetails(uploadId: number): void {
    this.isLoadingBulkDetail = true;
    this.selectedBulkDetail = null;
    this.bulkError = '';
    this.http.get<any>(`${environment.apiUrl}/admin/inventory/bulk-uploads/${uploadId}`).subscribe({
      next: res => {
        this.isLoadingBulkDetail = false;
        if (res?.success && res.data) {
          this.selectedBulkDetail = res.data;
        }
      },
      error: err => {
        this.isLoadingBulkDetail = false;
        this.bulkError = err?.error?.message || 'Failed to load upload details.';
      }
    });
  }

  downloadBulkErrorReport(uploadId: number, format: 'csv' | 'xlsx' = 'csv'): void {
    this.http
      .get(`${environment.apiUrl}/admin/inventory/bulk-uploads/${uploadId}/errors/export?format=${format}`, {
        responseType: 'blob'
      })
      .subscribe({
        next: blob => this.triggerBlobDownload(blob, `bulk_stock_errors_${uploadId}.${format}`),
        error: () => {
          this.bulkError = 'Failed to download error report.';
        }
      });
  }

  private triggerBlobDownload(blob: Blob, filename: string): void {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  }
}
