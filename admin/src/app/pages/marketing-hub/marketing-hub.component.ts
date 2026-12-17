import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { AdminGrowthService } from '../../core/services/admin-growth.service';
import { AdminCouponService, AdminCoupon } from '../../core/services/admin-coupon.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';
import { CouponsComponent } from '../coupons/coupons.component';

@Component({
  selector: 'app-marketing-hub',
  standalone: true,
  imports: [CommonModule, FormsModule, BackButtonComponent, CouponsComponent],
  template: `
    <div class="admin-page">
      <div class="page-header">
        <div>
          <app-back-button></app-back-button>
          <h1>Marketing, Offers &amp; Coupons Hub</h1>
          <p class="subtitle">Manage promotional coupons, first-time welcome discounts, and the coupon-driven Offer of the Day.</p>
        </div>
      </div>

      <div *ngIf="successMsg" class="alert alert-success" role="status">{{ successMsg }}</div>
      <div *ngIf="errorMsg" class="alert alert-error" role="alert">{{ errorMsg }}</div>

      <div class="tabs-bar" role="tablist">
        <button type="button" role="tab" [class.active]="activeTab === 'welcome'" (click)="activeTab = 'welcome'">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 12 20 22 4 22 4 12"></polyline><rect x="2" y="7" width="20" height="5"></rect><line x1="12" y1="22" x2="12" y2="7"></line><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path></svg>
          <span>First-Time Welcome Offer</span>
        </button>
        <button type="button" role="tab" [class.active]="activeTab === 'daily'" (click)="activeTab = 'daily'; loadEligibleCoupons()">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
          <span>Offer of the Day</span>
        </button>
        <button type="button" role="tab" [class.active]="activeTab === 'coupons'" (click)="activeTab = 'coupons'">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"></path><path d="M13 5v2"></path><path d="M13 17v2"></path><path d="M13 11v2"></path></svg>
          <span>Promotions &amp; Coupons</span>
        </button>
      </div>

      <!-- TAB 1: WELCOME OFFER -->
      <section *ngIf="activeTab === 'welcome'" class="panel-card">
        <div class="panel-head">
          <div>
            <h2>First-Time Customer Welcome Offer</h2>
            <p class="hint">Percentage discount only • One-time per customer account • No minimum order • No max cap • All eligible products.</p>
          </div>
          <label class="switch-label">
            <input type="checkbox" [(ngModel)]="welcomeConfig.isEnabled" />
            <span>{{ welcomeConfig.isEnabled ? 'Enabled' : 'Disabled' }}</span>
          </label>
        </div>

        <form (ngSubmit)="saveWelcomeOffer()" class="form-grid">
          <div class="form-field">
            <label>Welcome Coupon Code *</label>
            <input type="text" [(ngModel)]="welcomeConfig.couponCode" name="couponCode" placeholder="WELCOME10" required />
          </div>
          <div class="form-field">
            <label>Discount Percentage (%) *</label>
            <input type="number" step="0.5" min="1" max="100" [(ngModel)]="welcomeConfig.discountPercentage" name="discountPercentage" required />
          </div>
          <div class="form-field full">
            <label>Popup Headline</label>
            <input type="text" [(ngModel)]="welcomeConfig.title" name="title" placeholder="WELCOME TO OUR STORE!" />
          </div>
          <div class="form-field full">
            <label>Customer Display Description</label>
            <textarea rows="2" [(ngModel)]="welcomeConfig.description" name="description" placeholder="Enjoy 10% OFF on your first order."></textarea>
          </div>
          <div class="form-field">
            <label>Valid From (Optional)</label>
            <input type="datetime-local" [(ngModel)]="welcomeValidFromInput" name="validFrom" />
          </div>
          <div class="form-field">
            <label>Valid Until (Optional)</label>
            <input type="datetime-local" [(ngModel)]="welcomeValidUntilInput" name="validUntil" />
          </div>
          <div class="form-actions full">
            <button type="submit" class="btn-primary" [disabled]="isSaving || !isWelcomeFormValid">Save Welcome Offer</button>
          </div>
        </form>

        <div class="stats-row" *ngIf="welcomeStats">
          <div class="stat-box">
            <span class="stat-label">Total Redemptions</span>
            <strong>{{ welcomeStats.totalRedemptions }}</strong>
          </div>
          <div class="stat-box">
            <span class="stat-label">Total Welcome Savings Given</span>
            <strong>₹{{ welcomeStats.totalDiscountGiven }}</strong>
          </div>
        </div>
      </section>

      <!-- TAB 2: OFFER OF THE DAY (SIMPLIFIED COUPON-DRIVEN) -->
      <section *ngIf="activeTab === 'daily'" class="panel-card">
        <div class="panel-head">
          <div>
            <h2>Offers of the Day (Customer Login Carousel)</h2>
            <p class="hint">Link active coupons from Promotions &amp; Coupons. All active offers are displayed in an animated sliding carousel on customer login; expired or disabled coupons are automatically hidden.</p>
          </div>
        </div>

        <form (ngSubmit)="saveDailyOffer()" class="form-grid">
          <div class="form-field">
            <label>Badge *</label>
            <input type="text" [(ngModel)]="dailyForm.badgeText" name="dBadge" required placeholder="TODAY'S SPECIAL" />
          </div>
          <div class="form-field">
            <label>Label *</label>
            <input type="text" [(ngModel)]="dailyForm.title" name="dTitle" required placeholder="Get 10% OFF on Your Order!" />
          </div>
          <div class="form-field full">
            <label>Description *</label>
            <input type="text" [(ngModel)]="dailyForm.description" name="dDesc" required placeholder="Enjoy 10% off on orders above ₹500." />
          </div>
          <div class="form-field full">
            <label>Coupon *</label>
            <select [(ngModel)]="dailyForm.couponId" name="dCouponId" required>
              <option [ngValue]="null" disabled>Select an eligible active coupon...</option>
              <option *ngFor="let cp of eligibleCoupons" [ngValue]="cp.id">
                {{ cp.code }} — {{ cp.discountType === 'PERCENTAGE' ? (cp.discountValue + '% OFF') : ('₹' + cp.discountValue + ' OFF') }}
                (Min ₹{{ cp.minOrderValue }}{{ cp.categoryName ? ' • ' + cp.categoryName : '' }})
              </option>
            </select>
            <small *ngIf="eligibleCoupons.length === 0" style="color: #DC2626; font-size: 0.78rem;">
              No active, non-expired coupons found. Create one in Promotions &amp; Coupons first.
            </small>
          </div>
          <div class="form-field checkbox-row">
            <label><input type="checkbox" [(ngModel)]="dailyForm.isActive" name="dActive" /> Active</label>
          </div>
          <div class="form-actions full">
            <button type="submit" class="btn-primary" [disabled]="isSaving || !isDailyFormValid">
              Publish Offer of the Day
            </button>
          </div>
        </form>

        <!-- Clean Login Offer Popup Live Preview -->
        <div class="dog-preview-box">
          <div class="preview-bubble">
            <span class="badge">{{ dailyForm.badgeText || "TODAY'S SPECIAL" }}</span>
            <strong>{{ dailyForm.title || 'Get 10% OFF on Your Order!' }}</strong>
            <p>{{ dailyForm.description || 'Enjoy 10% off on orders above ₹500.' }}</p>
            <small *ngIf="selectedDailyCoupon">Use Coupon: <code>{{ selectedDailyCoupon.code }}</code></small>
          </div>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Badge &amp; Label</th>
                <th>Coupon</th>
                <th>Discount</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let o of dailyOffers">
                <td>
                  <span class="status-pill">{{ o.badgeText || "TODAY'S SPECIAL" }}</span>
                  <strong style="margin-left:0.4rem;">{{ o.title }}</strong><br />
                  <small>{{ o.description }}</small>
                </td>
                <td>
                  <code>{{ o.couponCode || '—' }}</code>
                  <span *ngIf="o.categoryName" style="display:block; font-size:0.74rem; color:#64748B;">{{ o.categoryName }}</span>
                </td>
                <td>{{ o.discountValue }}{{ o.discountType === 'PERCENTAGE' ? '%' : '₹' }} (Min ₹{{ o.minPurchaseAmount || 0 }})</td>
                <td>
                  <span class="status-pill" [class.active]="o.isActive && o.couponActive !== false">
                    {{ (o.isActive && o.couponActive !== false) ? 'Active' : (o.isActive ? 'Coupon Inactive' : 'Disabled') }}
                  </span>
                </td>
                <td class="actions-cell">
                  <button type="button" class="btn-sm" (click)="toggleDailyOffer(o.id)">{{ o.isActive ? 'Disable' : 'Enable' }}</button>
                  <button type="button" class="btn-sm danger" (click)="deleteDailyOffer(o.id)">Delete</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- TAB 4: PROMOTIONS & COUPONS -->
      <section *ngIf="activeTab === 'coupons'" class="panel-card">
        <app-coupons [embedded]="true"></app-coupons>
      </section>
    </div>
  `,
  styles: [`
    .admin-page { padding: 0.5rem; max-width: 98%; margin: 0 auto; }
    .page-header { margin-bottom: 1.25rem; h1 { margin: 0.35rem 0 0.25rem; font-size: 1.55rem; color: #155C3B; } .subtitle { margin: 0; color: #64748B; font-size: 0.9rem; } }
    .alert { padding: 0.75rem 1rem; border-radius: 8px; margin-bottom: 1rem; font-weight: 600; font-size: 0.9rem; }
    .alert-success { background: #E7F5E9; color: #155C3B; border-left: 4px solid #248B58; }
    .alert-error { background: #FEE2E2; color: #991B1B; border-left: 4px solid #DC2626; }
    .tabs-bar { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1.25rem;
      button { display: inline-flex; align-items: center; gap: 0.45rem; border: 1px solid #CBD5E1; background: #FFFFFF; padding: 0.6rem 1rem; border-radius: 10px; font-weight: 700; cursor: pointer; color: #334155;
        &.active { background: #155C3B; color: #FFFFFF; border-color: #155C3B; } } }
    .panel-card { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 14px; padding: 1.25rem; box-shadow: 0 2px 8px rgba(0,0,0,0.03); }
    .panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.75rem; margin-bottom: 1rem;
      h2 { margin: 0; font-size: 1.15rem; color: #1E293B; } .hint { margin: 0.25rem 0 0; font-size: 0.82rem; color: #64748B; } }
    .switch-label { display: inline-flex; align-items: center; gap: 0.45rem; font-weight: 700; color: #155C3B; cursor: pointer; }
    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.9rem; margin-bottom: 1.25rem; }
    .form-field { display: flex; flex-direction: column; gap: 0.35rem;
      &.full { grid-column: 1 / -1; }
      &.checkbox-row { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 1rem; }
      label { font-size: 0.82rem; font-weight: 700; color: #334155; }
      input, select, textarea { padding: 0.55rem 0.75rem; border: 1px solid #CBD5E1; border-radius: 8px; font-size: 0.9rem; font-family: inherit; } }
    .form-actions { display: flex; gap: 0.75rem; flex-wrap: wrap; }
    .btn-primary { background: #248B58; color: #FFF; border: none; padding: 0.6rem 1.2rem; border-radius: 8px; font-weight: 700; cursor: pointer; &:hover:not(:disabled) { background: #155C3B; } &:disabled { opacity: 0.5; cursor: not-allowed; } }
    .btn-secondary { background: #F1F5F9; color: #1E293B; border: 1px solid #CBD5E1; padding: 0.55rem 1rem; border-radius: 8px; font-weight: 600; cursor: pointer; }
    .stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.85rem; margin-top: 1rem; }
    .stat-box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 0.9rem; .stat-label { display: block; font-size: 0.78rem; color: #64748B; } strong { font-size: 1.35rem; color: #155C3B; } }
    .dog-preview-box { display: flex; align-items: center; gap: 1rem; background: #FAF9F6; border: 1px dashed #CBD5E1; border-radius: 12px; padding: 0.9rem 1rem; margin-bottom: 1.25rem;
      .preview-dog { font-size: 2.2rem; } .preview-bubble { .badge { display: inline-block; background: #FEF3C7; color: #92400E; font-size: 0.7rem; font-weight: 700; padding: 0.12rem 0.5rem; border-radius: 999px; margin-bottom: 0.25rem; } strong { display: block; color: #155C3B; } p { margin: 0.15rem 0; font-size: 0.85rem; color: #475569; } } }
    .filter-bar { display: flex; flex-wrap: wrap; gap: 0.65rem; align-items: center; margin-bottom: 1rem;
      input[type="text"], select { padding: 0.5rem 0.7rem; border: 1px solid #CBD5E1; border-radius: 8px; } }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 0.85rem;
      th, td { text-align: left; padding: 0.65rem 0.75rem; border-bottom: 1px solid #E2E8F0; }
      th { background: #F8FAFC; color: #475569; font-weight: 700; } }
    .status-pill { padding: 0.18rem 0.55rem; border-radius: 999px; font-size: 0.75rem; font-weight: 700; background: #F1F5F9; color: #64748B; &.active { background: #DCFCE7; color: #166534; } }
    .actions-cell { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .btn-sm { padding: 0.3rem 0.6rem; border-radius: 6px; border: 1px solid #CBD5E1; background: #FFF; font-size: 0.78rem; font-weight: 600; cursor: pointer; &.danger { color: #DC2626; border-color: #FECACA; } }
  `]
})
export class MarketingHubComponent implements OnInit {
  activeTab: 'welcome' | 'daily' | 'coupons' = 'welcome';
  isSaving = false;
  successMsg = '';
  errorMsg = '';

  welcomeConfig: any = {
    isEnabled: false,
    discountPercentage: 10,
    couponCode: 'WELCOME10',
    title: 'WELCOME TO OUR STORE!',
    description: 'Enjoy 10% OFF on your first order.'
  };
  welcomeValidFromInput = '';
  welcomeValidUntilInput = '';
  welcomeStats: any = null;

  get isWelcomeFormValid(): boolean {
    const pct = Number(this.welcomeConfig.discountPercentage || 0);
    const code = String(this.welcomeConfig.couponCode || '').trim();
    return pct >= 1 && pct <= 100 && code.length >= 2;
  }

  dailyOffers: any[] = [];
  eligibleCoupons: AdminCoupon[] = [];
  dailyForm: {
    badgeText: string;
    title: string;
    description: string;
    couponId: number | null;
    isActive: boolean;
  } = {
    badgeText: "TODAY'S SPECIAL",
    title: '',
    description: '',
    couponId: null,
    isActive: true
  };

  constructor(
    private growthService: AdminGrowthService,
    private couponService: AdminCouponService,
    private route: ActivatedRoute
  ) { }

  ngOnInit(): void {
    const tabParam = this.route.snapshot.queryParamMap.get('tab') || this.route.snapshot.data['defaultTab'];
    if (tabParam === 'welcome' || tabParam === 'daily' || tabParam === 'coupons') {
      this.activeTab = tabParam;
    }
    this.loadWelcome();
    this.loadDailyOffers();
    this.loadEligibleCoupons();
  }

  private flash(msg: string, isError = false): void {
    if (isError) { this.errorMsg = msg; this.successMsg = ''; }
    else { this.successMsg = msg; this.errorMsg = ''; }
    setTimeout(() => { this.successMsg = ''; this.errorMsg = ''; }, 4000);
  }

  loadWelcome(): void {
    this.growthService.getWelcomeOffer().subscribe({
      next: res => {
        if (res?.data) {
          this.welcomeConfig = res.data;
          this.welcomeValidFromInput = res.data.validFrom ? res.data.validFrom.slice(0, 16) : '';
          this.welcomeValidUntilInput = res.data.validUntil ? res.data.validUntil.slice(0, 16) : '';
        }
      }
    });
    this.growthService.getWelcomeOfferStats().subscribe({
      next: res => { this.welcomeStats = res?.data || null; }
    });
  }

  saveWelcomeOffer(): void {
    this.isSaving = true;
    const payload = {
      ...this.welcomeConfig,
      validFrom: this.welcomeValidFromInput ? new Date(this.welcomeValidFromInput).toISOString() : null,
      validUntil: this.welcomeValidUntilInput ? new Date(this.welcomeValidUntilInput).toISOString() : null
    };
    this.growthService.updateWelcomeOffer(payload).subscribe({
      next: () => { this.isSaving = false; this.flash('Welcome offer configuration saved.'); this.loadWelcome(); },
      error: err => { this.isSaving = false; this.flash(err?.error?.message || 'Failed to save welcome offer', true); }
    });
  }

  loadDailyOffers(): void {
    this.growthService.getSimpleDailyOffers().subscribe({
      next: res => { this.dailyOffers = res?.data || []; }
    });
  }

  loadEligibleCoupons(): void {
    const nowMs = Date.now();
    this.couponService.getCoupons(0, 200).subscribe({
      next: res => {
        const list: AdminCoupon[] = Array.isArray(res?.data) ? res.data : (res?.data?.content || []);
        this.eligibleCoupons = list.filter(c => {
          if (!c.isActive) return false;
          if (c.startDate && new Date(c.startDate).getTime() > nowMs) return false;
          if (c.endDate && new Date(c.endDate).getTime() < nowMs) return false;
          if (c.usageLimit && (c.usageCount || 0) >= c.usageLimit) return false;
          return true;
        });
      }
    });
  }

  get selectedDailyCoupon(): AdminCoupon | null {
    return this.eligibleCoupons.find(c => c.id === this.dailyForm.couponId) || null;
  }

  get isDailyFormValid(): boolean {
    const badgeOk = String(this.dailyForm.badgeText ?? '').trim().length > 0;
    const titleOk = String(this.dailyForm.title ?? '').trim().length > 0;
    const descOk = String(this.dailyForm.description ?? '').trim().length > 0;
    return badgeOk && titleOk && descOk && !!this.dailyForm.couponId;
  }

  saveDailyOffer(): void {
    if (!this.isDailyFormValid || this.isSaving) return;
    this.isSaving = true;
    const coupon = this.selectedDailyCoupon;
    this.growthService.saveSimplifiedDailyOffer({
      badgeText: this.dailyForm.badgeText.trim(),
      title: this.dailyForm.title.trim(),
      description: this.dailyForm.description.trim(),
      couponId: this.dailyForm.couponId,
      couponCode: coupon?.code || null,
      isActive: Boolean(this.dailyForm.isActive)
    }).subscribe({
      next: () => {
        this.isSaving = false;
        this.flash('Offer of the Day saved and linked to coupon.');
        this.resetDailyForm();
        this.loadDailyOffers();
      },
      error: err => {
        this.isSaving = false;
        this.flash(err?.error?.message || 'Failed to save daily offer', true);
      }
    });
  }

  resetDailyForm(): void {
    this.dailyForm = {
      badgeText: "TODAY'S SPECIAL",
      title: '',
      description: '',
      couponId: null,
      isActive: true
    };
  }

  toggleDailyOffer(id: number): void {
    this.growthService.toggleDailyOffer(id).subscribe({ next: () => this.loadDailyOffers() });
  }

  deleteDailyOffer(id: number): void {
    if (!confirm('Delete this daily offer?')) return;
    this.growthService.deleteDailyOffer(id).subscribe({ next: () => this.loadDailyOffers() });
  }
}
