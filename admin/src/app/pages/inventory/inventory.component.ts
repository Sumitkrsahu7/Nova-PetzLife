import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';
import { PaginationComponent } from '../../components/pagination/pagination.component';

export interface InventoryRecord {
  id: number;
  productId: number;
  productName: string;
  sku: string;
  brandName: string;
  categoryName: string;
  petType: string;
  basePrice: number;
  discountedPrice?: number | null;
  isActive: boolean;
  availableStock: number;
  reservedStock: number;
  minThreshold: number;
  isLowStock: boolean;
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
  showLowStockOnly = false;
  statusFilter: 'ALL' | 'ACTIVE' | 'INACTIVE' = 'ALL';
  searchQuery = '';
  sortBy:
    | 'stock-asc'
    | 'stock-desc'
    | 'name-asc'
    | 'name-desc'
    | 'brand-asc'
    | 'brand-desc'
    | 'price-asc'
    | 'price-desc' = 'stock-asc';

  // Pagination state
  currentPage = 0;
  pageSize = 10;

  get displayedInventory(): InventoryRecord[] {
    let list = [...this.inventoryList];
    if (this.showLowStockOnly) {
      list = list.filter(i => i.isLowStock);
    }
    if (this.statusFilter === 'ACTIVE') {
      list = list.filter(i => i.isActive);
    } else if (this.statusFilter === 'INACTIVE') {
      list = list.filter(i => !i.isActive);
    }
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase().trim();
      list = list.filter(i =>
        (i.productName && i.productName.toLowerCase().includes(q)) ||
        (i.sku && i.sku.toLowerCase().includes(q)) ||
        (i.brandName && i.brandName.toLowerCase().includes(q)) ||
        (i.categoryName && i.categoryName.toLowerCase().includes(q))
      );
    }
    switch (this.sortBy) {
      case 'stock-asc':
        return list.sort((a, b) => a.availableStock - b.availableStock);
      case 'stock-desc':
        return list.sort((a, b) => b.availableStock - a.availableStock);
      case 'name-asc':
        return list.sort((a, b) => (a.productName || '').localeCompare(b.productName || ''));
      case 'name-desc':
        return list.sort((a, b) => (b.productName || '').localeCompare(a.productName || ''));
      case 'brand-asc':
        return list.sort((a, b) => (a.brandName || '').localeCompare(b.brandName || ''));
      case 'brand-desc':
        return list.sort((a, b) => (b.brandName || '').localeCompare(a.brandName || ''));
      case 'price-asc':
        return list.sort((a, b) => (a.discountedPrice ?? a.basePrice) - (b.discountedPrice ?? b.basePrice));
      case 'price-desc':
        return list.sort((a, b) => (b.discountedPrice ?? b.basePrice) - (a.discountedPrice ?? a.basePrice));
      default:
        return list;
    }
  }

  get paginatedInventory(): InventoryRecord[] {
    const start = this.currentPage * this.pageSize;
    return this.displayedInventory.slice(start, start + this.pageSize);
  }

  get totalElements(): number {
    return this.displayedInventory.length;
  }

  onPageChange(page: number): void {
    this.currentPage = page;
  }

  onPageSizeChange(size: number): void {
    this.pageSize = size;
    this.currentPage = 0;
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

  ngOnInit(): void {
    this.fetchInventory();
  }

  fetchInventory(): void {
    this.isLoading = true;
    this.http.get<any>(`${environment.apiUrl}/admin/inventory`).subscribe({
      next: res => {
        this.isLoading = false;
        if (res?.success && res.data && res.data.length > 0) {
          this.inventoryList = res.data.map((item: any) => ({
            id: item.id,
            productId: item.productId,
            productName: item.productName,
            sku: item.sku || 'SKU-000',
            brandName: item.brandName || 'Petzlife',
            categoryName: item.categoryName || 'Uncategorized',
            petType: item.petType || 'ALL',
            basePrice: Number(item.basePrice || 0),
            discountedPrice: item.discountedPrice ?? null,
            isActive: item.isActive !== undefined ? Boolean(item.isActive) : true,
            availableStock: item.availableStock,
            reservedStock: item.reservedStock || 0,
            minThreshold: item.minThreshold || 5,
            isLowStock: item.isLowStock !== undefined ? item.isLowStock : item.availableStock <= (item.minThreshold || 5)
          }));
          this.checkAdjustActionParam();
        } else {
          this.fallbackFetchLowStock();
        }
      },
      error: () => {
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
            productName: item.productName,
            sku: item.sku || 'SKU-000',
            brandName: item.brandName || 'Petzlife',
            categoryName: item.categoryName || 'Uncategorized',
            petType: item.petType || 'ALL',
            basePrice: Number(item.basePrice || 0),
            discountedPrice: item.discountedPrice ?? null,
            isActive: item.isActive !== undefined ? Boolean(item.isActive) : true,
            availableStock: item.availableStock,
            reservedStock: item.reservedStock || 0,
            minThreshold: item.minThreshold || 5,
            isLowStock: item.availableStock <= (item.minThreshold || 5)
          }));
          this.checkAdjustActionParam();
        } else {
          this.inventoryList = [];
        }
      },
      error: () => {
        this.isLoading = false;
        this.inventoryList = [];
      }
    });
  }

  private checkAdjustActionParam(): void {
    this.route.queryParams.subscribe(params => {
      if (params['action'] === 'adjust' && this.canAdjustInventory && this.inventoryList.length > 0 && !this.showModal) {
        this.openAdjustModal(this.inventoryList[0]);
      }
    });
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
}
