import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminGrowthService } from '../../core/services/admin-growth.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';

@Component({
  selector: 'app-discount-payment-rules',
  standalone: true,
  imports: [CommonModule, FormsModule, BackButtonComponent],
  template: `
    <div class="admin-page">
      <div class="page-header">
        <div>
          <app-back-button></app-back-button>
          <h1>Quantity Discounts &amp; COD / UPI Pricing</h1>
          <p class="subtitle">Configure tiered quantity discounts and Cash-on-Delivery vs UPI checkout pricing.</p>
        </div>
      </div>

      <div *ngIf="successMsg" class="alert alert-success">{{ successMsg }}</div>
      <div *ngIf="errorMsg" class="alert alert-error">{{ errorMsg }}</div>

      <!-- SECTION 1: QUANTITY DISCOUNTS -->
      <section class="panel-card">
        <h2>Quantity-Based Product Discount Rules</h2>
        <form (ngSubmit)="saveRule()" class="form-grid">
          <div class="form-field">
            <label>Rule Name *</label>
            <input type="text" [(ngModel)]="ruleForm.name" name="rName" required placeholder="Bundle Saver (3+)" />
          </div>
          <div class="form-field">
            <label>Min Product Quantity *</label>
            <input type="number" min="1" [(ngModel)]="ruleForm.minQuantity" name="rQty" required />
          </div>
          <div class="form-field">
            <label>Discount Type</label>
            <select [(ngModel)]="ruleForm.discountType" name="rType">
              <option value="PERCENTAGE">Percentage (%)</option>
              <option value="FIXED">Fixed Amount (₹)</option>
            </select>
          </div>
          <div class="form-field">
            <label>Discount Value *</label>
            <input type="number" step="0.5" min="0.01" [(ngModel)]="ruleForm.discountValue" name="rVal" required />
          </div>
          <div class="form-field">
            <label>Min Order Value (₹)</label>
            <input type="number" min="0" [(ngModel)]="ruleForm.minOrderValue" name="rMinOrder" />
          </div>
          <div class="form-field">
            <label>Max Discount Cap (₹)</label>
            <input type="number" min="0" [(ngModel)]="ruleForm.maxDiscountAmount" name="rMax" />
          </div>
          <div class="form-field">
            <label>Eligible Category Slugs (csv)</label>
            <input type="text" [(ngModel)]="ruleForm.eligibleCategorySlugs" name="rEligCats" placeholder="dog-food,cat-food" />
          </div>
          <div class="form-field">
            <label>Excluded Product IDs (csv)</label>
            <input type="text" [(ngModel)]="ruleForm.excludedProductIds" name="rExclIds" placeholder="e.g. 12,15" />
          </div>
          <div class="form-field checkbox-row">
            <label><input type="checkbox" [(ngModel)]="ruleForm.isActive" name="rActive" /> Active</label>
            <label><input type="checkbox" [(ngModel)]="ruleForm.isStackable" name="rStack" /> Stackable</label>
          </div>
          <div class="form-actions full">
            <button type="submit" class="btn-primary">{{ editingRuleId ? 'Update Rule' : 'Add Discount Tier' }}</button>
            <button *ngIf="editingRuleId" type="button" class="btn-secondary" (click)="resetRuleForm()">Cancel</button>
          </div>
        </form>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Rule</th>
                <th>Min Qty</th>
                <th>Discount</th>
                <th>Stackable</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let r of rules">
                <td><strong>{{ r.name }}</strong><br /><small>{{ r.eligibleCategorySlugs || 'All Categories' }}</small></td>
                <td>{{ r.minQuantity }}+</td>
                <td>{{ r.discountValue }}{{ r.discountType === 'PERCENTAGE' ? '%' : '₹' }}</td>
                <td>{{ r.isStackable ? 'Yes' : 'No (Best Tier)' }}</td>
                <td><span class="status-pill" [class.active]="r.isActive">{{ r.isActive ? 'Active' : 'Disabled' }}</span></td>
                <td class="actions-cell">
                  <button type="button" class="btn-sm" (click)="editRule(r)">Edit</button>
                  <button type="button" class="btn-sm" (click)="toggleRule(r.id)">{{ r.isActive ? 'Disable' : 'Enable' }}</button>
                  <button type="button" class="btn-sm danger" (click)="deleteRule(r.id)">Delete</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- SECTION 2: COD VS UPI PAYMENT PRICING -->
      <section class="panel-card" style="margin-top: 1.5rem;">
        <div class="panel-head">
          <h2>COD vs UPI Payment Pricing Configuration</h2>
          <label class="switch-label">
            <input type="checkbox" [(ngModel)]="pricing.codChargeEnabled" />
            <span>{{ pricing.codChargeEnabled ? 'COD Surcharge Active' : 'COD Surcharge Disabled' }}</span>
          </label>
        </div>

        <form (ngSubmit)="savePricing()" class="form-grid">
          <div class="form-field">
            <label>COD Fee Type</label>
            <select [(ngModel)]="pricing.codChargeType" name="pType">
              <option value="FIXED">Fixed Additional Fee (₹)</option>
              <option value="PERCENTAGE">Percentage-Based Fee (%)</option>
            </select>
          </div>
          <div class="form-field">
            <label>Fixed COD Fee (₹)</label>
            <input type="number" min="0" [(ngModel)]="pricing.codFixedFee" name="pFixed" />
          </div>
          <div class="form-field">
            <label>Percentage COD Fee (%)</label>
            <input type="number" step="0.1" min="0" max="50" [(ngModel)]="pricing.codPercentageFee" name="pPct" />
          </div>
          <div class="form-field">
            <label>Min Fee (₹)</label>
            <input type="number" min="0" [(ngModel)]="pricing.codMinFee" name="pMin" />
          </div>
          <div class="form-field">
            <label>Max Fee Cap (₹)</label>
            <input type="number" min="0" [(ngModel)]="pricing.codMaxFee" name="pMax" />
          </div>
          <div class="form-field">
            <label>Free COD Above (₹, optional)</label>
            <input type="number" min="0" [(ngModel)]="pricing.codFreeAboveAmount" name="pFree" />
          </div>
          <div class="form-field full">
            <label>Checkout Display Label</label>
            <input type="text" [(ngModel)]="pricing.codLabel" name="pLabel" required />
          </div>
          <div class="form-actions full">
            <button type="submit" class="btn-primary">Save Payment Pricing</button>
          </div>
        </form>

        <div class="preview-strip" *ngIf="previewData">
          <div>
            <span>Sample Order:</span>
            <input type="number" [(ngModel)]="previewAmount" (change)="refreshPreview()" style="width: 110px; margin-left: 0.5rem;" />
          </div>
          <div>UPI Total: <strong>₹{{ previewData.upiPayableAmount }}</strong></div>
          <div>COD Fee: <strong>+₹{{ previewData.codFee }}</strong></div>
          <div>COD Total: <strong>₹{{ previewData.codPayableAmount }}</strong></div>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .admin-page { padding: 1.5rem; max-width: 1280px; margin: 0 auto; }
    .page-header { margin-bottom: 1.25rem; h1 { margin: 0.35rem 0 0.25rem; font-size: 1.55rem; color: #155C3B; } .subtitle { margin: 0; color: #64748B; font-size: 0.9rem; } }
    .alert { padding: 0.75rem 1rem; border-radius: 8px; margin-bottom: 1rem; font-weight: 600; }
    .alert-success { background: #E7F5E9; color: #155C3B; }
    .alert-error { background: #FEE2E2; color: #991B1B; }
    .panel-card { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 14px; padding: 1.25rem; h2 { margin: 0 0 1rem; font-size: 1.1rem; } }
    .panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.75rem; margin-bottom: 1rem; h2 { margin: 0; } }
    .switch-label { display: inline-flex; align-items: center; gap: 0.45rem; font-weight: 700; color: #155C3B; }
    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0.85rem; margin-bottom: 1.25rem; }
    .form-field { display: flex; flex-direction: column; gap: 0.35rem; &.full { grid-column: 1 / -1; } &.checkbox-row { flex-direction: row; align-items: center; gap: 1rem; }
      label { font-size: 0.82rem; font-weight: 700; color: #334155; }
      input, select { padding: 0.55rem 0.75rem; border: 1px solid #CBD5E1; border-radius: 8px; } }
    .form-actions { display: flex; gap: 0.75rem; }
    .btn-primary { background: #248B58; color: #FFF; border: none; padding: 0.6rem 1.2rem; border-radius: 8px; font-weight: 700; cursor: pointer; }
    .btn-secondary { background: #F1F5F9; color: #1E293B; border: 1px solid #CBD5E1; padding: 0.6rem 1rem; border-radius: 8px; font-weight: 600; cursor: pointer; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 0.86rem;
      th, td { text-align: left; padding: 0.65rem 0.75rem; border-bottom: 1px solid #E2E8F0; }
      th { background: #F8FAFC; color: #475569; } }
    .status-pill { padding: 0.18rem 0.55rem; border-radius: 999px; font-size: 0.75rem; font-weight: 700; background: #F1F5F9; color: #64748B; &.active { background: #DCFCE7; color: #166534; } }
    .actions-cell { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .btn-sm { padding: 0.3rem 0.6rem; border-radius: 6px; border: 1px solid #CBD5E1; background: #FFF; font-size: 0.78rem; font-weight: 600; cursor: pointer; &.danger { color: #DC2626; border-color: #FECACA; } }
    .preview-strip { display: flex; flex-wrap: wrap; gap: 1.5rem; align-items: center; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 0.85rem 1rem; margin-top: 1rem; strong { color: #155C3B; } }
  `]
})
export class DiscountPaymentRulesComponent implements OnInit {
  rules: any[] = [];
  editingRuleId: number | null = null;
  ruleForm: any = {
    name: '', minQuantity: 3, discountType: 'PERCENTAGE', discountValue: 15,
    minOrderValue: 0, maxDiscountAmount: null, eligibleCategorySlugs: '',
    excludedProductIds: '', isActive: true, isStackable: false, priority: 1
  };

  pricing: any = {
    codChargeEnabled: false, codChargeType: 'FIXED', codFixedFee: 30,
    codPercentageFee: 2, codMinFee: 0, codMaxFee: 150,
    codFreeAboveAmount: null, codLabel: 'Cash on Delivery Handling Fee'
  };
  previewAmount = 1000;
  previewData: any = null;
  successMsg = '';
  errorMsg = '';

  constructor(private growthService: AdminGrowthService) {}

  ngOnInit(): void {
    this.loadRules();
    this.loadPricing();
  }

  loadRules(): void {
    this.growthService.getQuantityDiscounts().subscribe({ next: res => { this.rules = res?.data || []; } });
  }

  saveRule(): void {
    const req$ = this.editingRuleId
      ? this.growthService.updateQuantityDiscount(this.editingRuleId, this.ruleForm)
      : this.growthService.createQuantityDiscount(this.ruleForm);
    req$.subscribe({
      next: () => { this.successMsg = 'Quantity discount rule saved.'; this.resetRuleForm(); this.loadRules(); },
      error: err => { this.errorMsg = err?.error?.message || 'Failed to save rule'; }
    });
  }

  editRule(r: any): void {
    this.editingRuleId = r.id;
    this.ruleForm = { ...r };
  }

  resetRuleForm(): void {
    this.editingRuleId = null;
    this.ruleForm = {
      name: '', minQuantity: 3, discountType: 'PERCENTAGE', discountValue: 15,
      minOrderValue: 0, maxDiscountAmount: null, eligibleCategorySlugs: '',
      excludedProductIds: '', isActive: true, isStackable: false, priority: 1
    };
  }

  toggleRule(id: number): void {
    this.growthService.toggleQuantityDiscount(id).subscribe({ next: () => this.loadRules() });
  }

  deleteRule(id: number): void {
    if (!confirm('Delete this discount rule?')) return;
    this.growthService.deleteQuantityDiscount(id).subscribe({ next: () => this.loadRules() });
  }

  loadPricing(): void {
    this.growthService.getPaymentPricing().subscribe({
      next: res => { if (res?.data) this.pricing = res.data; this.refreshPreview(); }
    });
  }

  savePricing(): void {
    this.growthService.updatePaymentPricing(this.pricing).subscribe({
      next: () => { this.successMsg = 'Payment pricing updated.'; this.refreshPreview(); },
      error: err => { this.errorMsg = err?.error?.message || 'Failed to save payment pricing'; }
    });
  }

  refreshPreview(): void {
    this.growthService.previewPaymentPricing(this.previewAmount || 0).subscribe({
      next: res => { this.previewData = res?.data || null; }
    });
  }
}
