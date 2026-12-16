import { Component, Input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { AdminCouponService, AdminCoupon, CreateCouponPayload } from '../../core/services/admin-coupon.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';
import { PaginationComponent } from '../../components/pagination/pagination.component';

@Component({
  selector: 'app-coupons',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, BackButtonComponent, PaginationComponent],
  templateUrl: './coupons.component.html',
  styleUrls: ['./coupons.component.scss']
})
export class CouponsComponent implements OnInit {
  @Input() embedded = false;
  coupons: AdminCoupon[] = [];
  categories: Array<{ id: number; name: string }> = [];
  editingCouponId: number | null = null;
  isLoading = false;
  isSaving = false;
  showCreateModal = false;
  successMessage = '';
  errorMessage = '';
  modalErrorMessage = '';

  // Pagination state
  currentPage = 0;
  pageSize = 10;

  get paginatedCoupons(): AdminCoupon[] {
    const start = this.currentPage * this.pageSize;
    return this.coupons.slice(start, start + this.pageSize);
  }

  get totalElements(): number {
    return this.coupons.length;
  }

  onPageChange(page: number): void {
    this.currentPage = page;
  }

  onPageSizeChange(size: number): void {
    this.pageSize = size;
    this.currentPage = 0;
  }

  newCoupon = {
    code: '',
    description: '',
    discountType: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED',
    discountValue: 10,
    minOrderValue: 500,
    maxDiscountAmount: 200 as number | null | undefined,
    categoryId: null as number | null,
    firstOrderOnly: false,
    validFrom: new Date().toISOString().split('T')[0],
    validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    isActive: true,
    totalUsageLimit: 100 as number | null | undefined,
    perCustomerUsageLimit: 1
  };

  constructor(private adminCouponService: AdminCouponService) {}

  ngOnInit(): void {
    this.fetchCategories();
    this.fetchCoupons();
  }

  fetchCategories(): void {
    this.adminCouponService.getCategories().subscribe({
      next: res => {
        if (res?.success && Array.isArray(res.data)) {
          this.categories = res.data;
        }
      }
    });
  }

  fetchCoupons(): void {
    this.isLoading = true;
    this.errorMessage = '';
    this.adminCouponService.getCoupons().subscribe({
      next: res => {
        this.isLoading = false;
        if (res?.success && Array.isArray(res.data)) {
          this.coupons = res.data;
        } else if (res?.success && res.data?.content) {
          this.coupons = res.data.content;
        } else {
          this.coupons = [];
        }
      },
      error: err => {
        this.isLoading = false;
        this.coupons = [];
        this.errorMessage = err?.error?.message || 'Failed to load promotional coupons from server.';
      }
    });
  }

  openCreateModal(): void {
    this.editingCouponId = null;
    this.newCoupon = {
      code: '',
      description: '',
      discountType: 'PERCENTAGE',
      discountValue: 10,
      minOrderValue: 500,
      maxDiscountAmount: 200,
      categoryId: null,
      firstOrderOnly: false,
      validFrom: new Date().toISOString().split('T')[0],
      validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      isActive: true,
      totalUsageLimit: 100,
      perCustomerUsageLimit: 1
    };
    this.showCreateModal = true;
    this.errorMessage = '';
    this.modalErrorMessage = '';
    this.successMessage = '';
  }

  openEditModal(c: AdminCoupon): void {
    this.editingCouponId = c.id;
    this.newCoupon = {
      code: c.code,
      description: c.description || '',
      discountType: c.discountType,
      discountValue: c.discountValue,
      minOrderValue: c.minOrderValue,
      maxDiscountAmount: c.maxDiscountAmount ?? null,
      categoryId: c.categoryId ?? null,
      firstOrderOnly: Boolean(c.firstOrderOnly),
      validFrom: c.startDate ? String(c.startDate).slice(0, 10) : '',
      validUntil: c.endDate ? String(c.endDate).slice(0, 10) : '',
      isActive: c.isActive,
      totalUsageLimit: c.usageLimit ?? null,
      perCustomerUsageLimit: c.perCustomerUsageLimit ?? 1
    };
    this.showCreateModal = true;
    this.errorMessage = '';
    this.modalErrorMessage = '';
    this.successMessage = '';
  }

  closeModal(): void {
    this.showCreateModal = false;
    this.modalErrorMessage = '';
  }

  saveCoupon(): void {
    this.modalErrorMessage = '';

    if (!this.newCoupon.code.trim() || !this.newCoupon.description.trim()) {
      this.modalErrorMessage = 'Coupon code and description are required.';
      return;
    }

    const discountVal = Number(this.newCoupon.discountValue);
    if (!Number.isFinite(discountVal) || discountVal <= 0) {
      this.modalErrorMessage = 'Discount value must be greater than zero.';
      return;
    }

    if (this.newCoupon.discountType === 'PERCENTAGE' && discountVal > 100) {
      this.modalErrorMessage = 'Percentage discount cannot exceed 100%.';
      return;
    }

    const minOrderVal = Number(this.newCoupon.minOrderValue ?? 0);
    if (!Number.isFinite(minOrderVal) || minOrderVal < 0) {
      this.modalErrorMessage = 'Minimum order value cannot be negative.';
      return;
    }

    if (this.newCoupon.validFrom && this.newCoupon.validUntil && this.newCoupon.validFrom > this.newCoupon.validUntil) {
      this.modalErrorMessage = 'Valid From date cannot be after Valid Until date.';
      return;
    }

    const code = this.newCoupon.code.trim().toUpperCase();
    this.newCoupon.code = code;

    const payload: CreateCouponPayload = {
      code,
      description: this.newCoupon.description.trim(),
      discountType: this.newCoupon.discountType,
      discountValue: discountVal,
      minOrderValue: minOrderVal,
      maxDiscountAmount: this.newCoupon.maxDiscountAmount && Number(this.newCoupon.maxDiscountAmount) > 0
        ? Number(this.newCoupon.maxDiscountAmount)
        : null,
      categoryId: this.newCoupon.categoryId ? Number(this.newCoupon.categoryId) : null,
      firstOrderOnly: Boolean(this.newCoupon.firstOrderOnly),
      perCustomerUsageLimit: this.newCoupon.perCustomerUsageLimit && Number(this.newCoupon.perCustomerUsageLimit) > 0
        ? Number(this.newCoupon.perCustomerUsageLimit)
        : 1,
      usageLimit: this.newCoupon.totalUsageLimit && Number(this.newCoupon.totalUsageLimit) > 0
        ? Number(this.newCoupon.totalUsageLimit)
        : null,
      startDate: this.newCoupon.validFrom ? new Date(`${this.newCoupon.validFrom}T00:00:00Z`).toISOString() : undefined,
      endDate: this.newCoupon.validUntil ? new Date(`${this.newCoupon.validUntil}T23:59:59Z`).toISOString() : undefined,
      isActive: this.newCoupon.isActive ?? true
    };

    this.isSaving = true;

    const req$ = this.editingCouponId
      ? this.adminCouponService.updateCoupon(this.editingCouponId, payload)
      : this.adminCouponService.createCoupon(payload);

    req$.subscribe({
      next: () => {
        const verb = this.editingCouponId ? 'updated' : 'created';
        this.isSaving = false;
        this.showCreateModal = false;
        this.editingCouponId = null;
        this.modalErrorMessage = '';
        this.successMessage = `Coupon "${code}" ${verb} successfully!`;
        this.fetchCoupons();
        setTimeout(() => this.successMessage = '', 4000);
      },
      error: err => {
        this.isSaving = false;
        const details = Array.isArray(err.error?.errors) && err.error.errors.length > 0
          ? `: ${err.error.errors.join(', ')}`
          : '';
        this.modalErrorMessage = (err.error?.message || 'Failed to create coupon code.') + details;
      }
    });
  }

  toggleActive(coupon: AdminCoupon): void {
    this.adminCouponService.toggleCoupon(coupon.id).subscribe({
      next: res => {
        coupon.isActive = !coupon.isActive;
        this.successMessage = `Coupon "${coupon.code}" status updated to ${coupon.isActive ? 'ACTIVE' : 'INACTIVE'}.`;
        setTimeout(() => this.successMessage = '', 3000);
      },
      error: err => {
        this.errorMessage = err.error?.message || 'Failed to toggle coupon status.';
      }
    });
  }

  deleteCoupon(coupon: AdminCoupon): void {
    if (!confirm(`Are you sure you want to permanently delete coupon "${coupon.code}"?`)) {
      return;
    }

    this.adminCouponService.deleteCoupon(coupon.id).subscribe({
      next: () => {
        this.successMessage = `Coupon "${coupon.code}" deleted.`;
        this.fetchCoupons();
        setTimeout(() => this.successMessage = '', 3000);
      },
      error: err => {
        this.errorMessage = err.error?.message || 'Failed to delete coupon.';
      }
    });
  }
}
