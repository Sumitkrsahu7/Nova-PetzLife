import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { AdminGrowthService } from '../../core/services/admin-growth.service';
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
          <p class="subtitle">Manage promotional coupons, first-time welcome discounts, the Offer of the Day dog character, and pet-targeted WhatsApp/Push campaigns.</p>
        </div>
      </div>

      <div *ngIf="successMsg" class="alert alert-success" role="status">{{ successMsg }}</div>
      <div *ngIf="errorMsg" class="alert alert-error" role="alert">{{ errorMsg }}</div>

      <div class="tabs-bar" role="tablist">
        <button type="button" role="tab" [class.active]="activeTab === 'welcome'" (click)="activeTab = 'welcome'">
          🎁 First-Time Welcome Offer
        </button>
        <button type="button" role="tab" [class.active]="activeTab === 'daily'" (click)="activeTab = 'daily'">
          🐶 Offer of the Day
        </button>
        <button type="button" role="tab" [class.active]="activeTab === 'campaigns'" (click)="activeTab = 'campaigns'">
          📣 Pet Segments &amp; WhatsApp/Push
        </button>
        <button type="button" role="tab" [class.active]="activeTab === 'coupons'" (click)="activeTab = 'coupons'">
          🎟️ Promotions &amp; Coupons
        </button>
      </div>

      <!-- TAB 1: WELCOME OFFER -->
      <section *ngIf="activeTab === 'welcome'" class="panel-card">
        <div class="panel-head">
          <h2>First-Time Registration / Login Welcome Offer</h2>
          <label class="switch-label">
            <input type="checkbox" [(ngModel)]="welcomeConfig.isEnabled" />
            <span>{{ welcomeConfig.isEnabled ? 'Enabled' : 'Disabled' }}</span>
          </label>
        </div>

        <form (ngSubmit)="saveWelcomeOffer()" class="form-grid">
          <div class="form-field">
            <label>Offer Mode</label>
            <select [(ngModel)]="welcomeConfig.offerMode" name="offerMode">
              <option value="DIRECT_PERCENTAGE">Direct Automatic Percentage</option>
              <option value="COUPON">Promotional Coupon Code</option>
            </select>
          </div>
          <div class="form-field">
            <label>Discount Percentage (%)</label>
            <input type="number" step="0.5" min="1" max="100" [(ngModel)]="welcomeConfig.discountPercentage" name="discountPercentage" required />
          </div>
          <div class="form-field">
            <label>Coupon Code (when mode = COUPON)</label>
            <input type="text" [(ngModel)]="welcomeConfig.couponCode" name="couponCode" placeholder="WELCOME10" />
          </div>
          <div class="form-field">
            <label>Min Purchase Amount (₹)</label>
            <input type="number" min="0" [(ngModel)]="welcomeConfig.minPurchaseAmount" name="minPurchaseAmount" required />
          </div>
          <div class="form-field">
            <label>Max Discount Cap (₹)</label>
            <input type="number" min="0" [(ngModel)]="welcomeConfig.maxDiscountAmount" name="maxDiscountAmount" required />
          </div>
          <div class="form-field">
            <label>Offer Title</label>
            <input type="text" [(ngModel)]="welcomeConfig.title" name="title" required />
          </div>
          <div class="form-field full">
            <label>Customer Display Description</label>
            <textarea rows="2" [(ngModel)]="welcomeConfig.description" name="description" required></textarea>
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
            <button type="submit" class="btn-primary" [disabled]="isSaving || !isDailyFormValid">Save Welcome Offer</button>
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

      <!-- TAB 2: OFFER OF THE DAY -->
      <section *ngIf="activeTab === 'daily'" class="panel-card">
        <div class="panel-head">
          <div>
            <h2>Offer of the Day (Animated Dog Character)</h2>
            <p class="hint">Continuity rule: active offers continue automatically across days until replaced, disabled, or expired.</p>
          </div>
        </div>

        <form (ngSubmit)="saveDailyOffer()" class="form-grid">
          <div class="form-field">
            <label>Offer Title *</label>
            <input type="text" [(ngModel)]="dailyForm.title" name="dTitle" required placeholder="Paw-some Daily Deal: 12% Off!" />
          </div>
          <div class="form-field">
            <label>Badge Label</label>
            <input type="text" [(ngModel)]="dailyForm.badgeText" name="dBadge" placeholder="Offer of the Day" />
          </div>
          <div class="form-field full">
            <label>Speech Bubble Description *</label>
            <input type="text" [(ngModel)]="dailyForm.description" name="dDesc" required />
          </div>
          <div class="form-field">
            <label>Discount Type</label>
            <select [(ngModel)]="dailyForm.discountType" name="dType">
              <option value="PERCENTAGE">Percentage (%)</option>
              <option value="FIXED">Fixed Amount (₹)</option>
            </select>
          </div>
          <div class="form-field">
            <label>Discount Value *</label>
            <input type="number" step="0.5" min="1" [(ngModel)]="dailyForm.discountValue" name="dVal" required />
          </div>
          <div class="form-field">
            <label>Coupon Code</label>
            <input type="text" [(ngModel)]="dailyForm.couponCode" name="dCoupon" placeholder="PAWDAY12" />
          </div>
          <div class="form-field">
            <label>Min Purchase (₹)</label>
            <input type="number" min="0" [(ngModel)]="dailyForm.minPurchaseAmount" name="dMin" />
          </div>
          <div class="form-field">
            <label>Applicable Categories (comma slugs)</label>
            <input type="text" [(ngModel)]="dailyForm.applicableCategorySlugs" name="dCats" placeholder="dog-food,cat-food" />
          </div>
          <div class="form-field">
            <label>Expires At (Optional)</label>
            <input type="datetime-local" [(ngModel)]="dailyExpiresInput" name="dExp" />
          </div>
          <div class="form-field checkbox-row">
            <label><input type="checkbox" [(ngModel)]="dailyForm.isActive" name="dActive" /> Active</label>
            <label><input type="checkbox" [(ngModel)]="dailyForm.replacePreviousActive" name="dReplace" /> Replace previous active offer</label>
          </div>
          <div class="form-actions full">
            <button type="submit" class="btn-primary" [disabled]="isSaving || !isDailyFormValid">
              {{ editingDailyId ? 'Update Daily Offer' : 'Publish Daily Offer' }}
            </button>
            <button *ngIf="editingDailyId" type="button" class="btn-secondary" (click)="resetDailyForm()">Cancel Edit</button>
          </div>
        </form>

        <!-- Speech Bubble Live Preview -->
        <div class="dog-preview-box">
          <span class="preview-dog">🐶</span>
          <div class="preview-bubble">
            <span class="badge">{{ dailyForm.badgeText || 'Offer of the Day' }}</span>
            <strong>{{ dailyForm.title || 'Offer Title Preview' }}</strong>
            <p>{{ dailyForm.description || 'Description preview appears here...' }}</p>
            <small *ngIf="dailyForm.couponCode">Use code: <code>{{ dailyForm.couponCode }}</code></small>
          </div>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Discount</th>
                <th>Coupon</th>
                <th>Status</th>
                <th>Expires</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let o of dailyOffers">
                <td><strong>{{ o.title }}</strong><br /><small>{{ o.description }}</small></td>
                <td>{{ o.discountValue }}{{ o.discountType === 'PERCENTAGE' ? '%' : '₹' }}</td>
                <td>{{ o.couponCode || '—' }}</td>
                <td><span class="status-pill" [class.active]="o.isActive">{{ o.isActive ? 'Active' : 'Inactive' }}</span></td>
                <td>{{ o.expiresAt ? (o.expiresAt | date:'short') : 'Continuous' }}</td>
                <td class="actions-cell">
                  <button type="button" class="btn-sm" (click)="editDailyOffer(o)">Edit</button>
                  <button type="button" class="btn-sm" (click)="toggleDailyOffer(o.id)">{{ o.isActive ? 'Disable' : 'Enable' }}</button>
                  <button type="button" class="btn-sm danger" (click)="deleteDailyOffer(o.id)">Delete</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- TAB 3: PET SEGMENTS & CAMPAIGNS -->
      <section *ngIf="activeTab === 'campaigns'" class="panel-card">
        <div class="panel-head">
          <h2>Pet-Based Customer Segmentation &amp; Auto Alerts</h2>
          <button type="button" class="btn-secondary" (click)="cleanupPush()">🧹 Cleanup Expired Push Subs</button>
        </div>

        <div class="alert alert-success" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem;">
          <div>
            <strong>📲 Automatic Offer of the Day WhatsApp Broadcast Active:</strong>
            <span *ngIf="activeDailyOffer">
              Currently sending <strong>{{ activeDailyOffer.title }}</strong>
              <span *ngIf="activeDailyOffer.couponCode"> (Code: <code>{{ activeDailyOffer.couponCode }}</code>)</span>
              every day at 9:00 AM IST &amp; whenever you save an offer.
            </span>
            <span *ngIf="!activeDailyOffer">No active Offer of the Day set yet. Create one in the Offer of the Day tab.</span>
          </div>
          <button *ngIf="activeDailyOffer" type="button" class="btn-secondary" (click)="prefillFromActiveDailyOffer()">
            📥 Load Active Offer Below
          </button>
        </div>

        <div class="filter-bar">
          <select [(ngModel)]="segmentFilter.petType">
            <option value="">All Pet Types</option>
            <option value="Dog">Dog</option>
            <option value="Cat">Cat</option>
            <option value="Bird">Bird</option>
            <option value="Fish">Fish</option>
          </select>
          <input type="text" [(ngModel)]="segmentFilter.diet" placeholder="Dietary preference (e.g. grain-free)" />
          <label><input type="checkbox" [(ngModel)]="segmentFilter.whatsappOnly" /> WhatsApp Opt-In Only</label>
          <label><input type="checkbox" [(ngModel)]="segmentFilter.pushOnly" /> Push Opt-In Only</label>
          <button type="button" class="btn-primary" (click)="loadSegments()">Filter Segment ({{ segments.length }})</button>
        </div>

        <form (ngSubmit)="dispatchCampaign()" class="form-grid">
          <div class="form-field">
            <label>Campaign Title *</label>
            <input type="text" [(ngModel)]="campaignForm.title" name="cTitle" required placeholder="Special Dog Nutrition Deal" />
          </div>
          <div class="form-field">
            <label>Channel</label>
            <select [(ngModel)]="campaignForm.channel" name="cChannel">
              <option value="BOTH">WhatsApp + Push/In-App</option>
              <option value="WHATSAPP">WhatsApp Business API Only</option>
              <option value="PUSH">Pet Push / In-App Only</option>
            </select>
          </div>
          <div class="form-field full">
            <label>Message Template *</label>
            <textarea rows="3" [(ngModel)]="campaignForm.messageTemplate" name="cMsg" required placeholder="Write a personalized promotional message for pet parents..."></textarea>
          </div>
          <div class="form-actions full">
            <button type="submit" class="btn-primary" [disabled]="isSaving || !isDailyFormValid">
              {{ isSaving ? 'Sending...' : 'Send Consented Campaign' }}
            </button>
          </div>
        </form>

        <div class="table-wrap" *ngIf="segments.length > 0">
          <table>
            <thead>
              <tr>
                <th>Segment / Customer</th>
                <th>Details</th>
                <th>WhatsApp Consent</th>
                <th>Push Active</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let s of segments">
                <td>
                  <strong>{{ s.customerName || s.petType || 'Segment' }}</strong>
                  <br *ngIf="s.maskedEmail || s.maskedPhone" />
                  <small *ngIf="s.maskedEmail || s.maskedPhone">{{ s.maskedEmail }} • {{ s.maskedPhone }}</small>
                </td>
                <td>
                  <span *ngIf="s.petNames?.length">{{ s.petNames.join(', ') }} ({{ s.petTypes?.join(', ') }})</span>
                  <span *ngIf="!s.petNames?.length">{{ s.customerCount ?? 0 }} customer(s) • {{ s.petCount ?? 0 }} pet(s)</span>
                </td>
                <td>{{ s.whatsappOptIn ? '✓ Opted In' : (consentSummary ? consentSummary.whatsappOptedIn + ' opted in' : 'No') }}</td>
                <td>{{ s.pushOptIn ? ('✓ ' + s.activePushSubscriptions + ' device(s)') : (consentSummary ? consentSummary.pushOptedIn + ' opted in' : 'No') }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="table-wrap" *ngIf="campaigns.length > 0" style="margin-top: 1.25rem;">
          <h3 style="margin: 0 0 0.65rem; font-size: 1rem; color: #1E293B;">Recent Campaigns ({{ campaigns.length }})</h3>
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Channel</th>
                <th>Target Count</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let c of campaigns">
                <td><strong>{{ c.title }}</strong><br /><small>{{ c.messageTemplate || c.message_template }}</small></td>
                <td>{{ c.channel }}</td>
                <td>{{ c.targetCount ?? c.target_count ?? 0 }}</td>
                <td><span class="status-pill active">{{ c.status }}</span></td>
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
    .admin-page { padding: 1.5rem; max-width: 1280px; margin: 0 auto; }
    .page-header { margin-bottom: 1.25rem; h1 { margin: 0.35rem 0 0.25rem; font-size: 1.55rem; color: #155C3B; } .subtitle { margin: 0; color: #64748B; font-size: 0.9rem; } }
    .alert { padding: 0.75rem 1rem; border-radius: 8px; margin-bottom: 1rem; font-weight: 600; font-size: 0.9rem; }
    .alert-success { background: #E7F5E9; color: #155C3B; border-left: 4px solid #248B58; }
    .alert-error { background: #FEE2E2; color: #991B1B; border-left: 4px solid #DC2626; }
    .tabs-bar { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1.25rem;
      button { border: 1px solid #CBD5E1; background: #FFFFFF; padding: 0.6rem 1rem; border-radius: 10px; font-weight: 700; cursor: pointer; color: #334155;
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
  activeTab: 'welcome' | 'daily' | 'campaigns' | 'coupons' = 'welcome';
  isSaving = false;
  successMsg = '';
  errorMsg = '';

  welcomeConfig: any = {
    isEnabled: false, offerMode: 'DIRECT_PERCENTAGE', discountPercentage: 10,
    couponCode: 'WELCOME10', minPurchaseAmount: 499, maxDiscountAmount: 300,
    title: 'Welcome to Nova PetzLife!', description: ''
  };
  welcomeValidFromInput = '';
  welcomeValidUntilInput = '';
  welcomeStats: any = null;

  dailyOffers: any[] = [];
  editingDailyId: number | null = null;
  dailyExpiresInput = '';
  dailyForm: any = {
    title: '', description: '', badgeText: 'Offer of the Day', couponCode: '',
    discountType: 'PERCENTAGE', discountValue: 10, minPurchaseAmount: 0,
    applicableCategorySlugs: '', isActive: true, replacePreviousActive: true
  };

  segments: any[] = [];
  campaigns: any[] = [];
  consentSummary: any = null;
  segmentFilter = { petType: '', diet: '', whatsappOnly: false, pushOnly: false };
  campaignForm = {
    title: '', channel: 'BOTH',
    messageTemplate: "Your pet's favourite food is available with a special discount today!"
  };

  constructor(
    private growthService: AdminGrowthService,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    const tabParam = this.route.snapshot.queryParamMap.get('tab') || this.route.snapshot.data['defaultTab'];
    if (tabParam === 'welcome' || tabParam === 'daily' || tabParam === 'campaigns' || tabParam === 'coupons') {
      this.activeTab = tabParam;
    }
    this.loadWelcome();
    this.loadDailyOffers();
    this.loadSegments();
    this.loadCampaigns();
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
    this.growthService.getDailyOffers().subscribe({
      next: res => { this.dailyOffers = res?.data || []; }
    });
  }

  get isDailyFormValid(): boolean {
    const titleOk = String(this.dailyForm.title ?? '').trim().length > 0;
    const descOk = String(this.dailyForm.description ?? '').trim().length > 0;
    const discountVal = Number(this.dailyForm.discountValue);
    const discountOk = Number.isFinite(discountVal) && discountVal >= 1 &&
      (this.dailyForm.discountType !== 'PERCENTAGE' || discountVal <= 100);
    return titleOk && descOk && discountOk;
  }

  saveDailyOffer(): void {
    if (!this.isDailyFormValid || this.isSaving) return;
    this.isSaving = true;
    const payload = {
      ...this.dailyForm,
      expiresAt: this.dailyExpiresInput ? new Date(this.dailyExpiresInput).toISOString() : null
    };
    const req$ = this.editingDailyId
      ? this.growthService.updateDailyOffer(this.editingDailyId, payload)
      : this.growthService.createDailyOffer(payload);
    req$.subscribe({
      next: () => {
        this.isSaving = false;
        this.flash(this.editingDailyId ? 'Daily offer updated.' : 'Daily offer published.');
        this.resetDailyForm();
        this.loadDailyOffers();
      },
      error: err => { this.isSaving = false; this.flash(err?.error?.message || 'Failed to save daily offer', true); }
    });
  }

  editDailyOffer(o: any): void {
    this.editingDailyId = o.id;
    this.dailyForm = { ...o, replacePreviousActive: false };
    this.dailyExpiresInput = o.expiresAt ? o.expiresAt.slice(0, 16) : '';
  }

  resetDailyForm(): void {
    this.editingDailyId = null;
    this.dailyExpiresInput = '';
    this.dailyForm = {
      title: '', description: '', badgeText: 'Offer of the Day', couponCode: '',
      discountType: 'PERCENTAGE', discountValue: 10, minPurchaseAmount: 0,
      applicableCategorySlugs: '', isActive: true, replacePreviousActive: true
    };
  }

  toggleDailyOffer(id: number): void {
    this.growthService.toggleDailyOffer(id).subscribe({ next: () => this.loadDailyOffers() });
  }

  deleteDailyOffer(id: number): void {
    if (!confirm('Delete this daily offer?')) return;
    this.growthService.deleteDailyOffer(id).subscribe({ next: () => this.loadDailyOffers() });
  }

  get activeDailyOffer(): any {
    return this.dailyOffers.find(o => o.isActive) || null;
  }

  prefillFromActiveDailyOffer(): void {
    const offer = this.activeDailyOffer;
    if (!offer) return;
    const codePart = offer.couponCode ? ` Use code ${offer.couponCode}.` : '';
    const cat = (offer.applicableCategorySlugs || '').split(',').map((s: string) => s.trim()).filter(Boolean)[0];
    const path = cat ? `/shop?department=${encodeURIComponent(cat)}` : '/shop?view=all';
    const link = `${window.location.origin.replace(':4201', ':4200')}${path}${offer.couponCode ? '&coupon=' + encodeURIComponent(offer.couponCode) : ''}`;
    this.campaignForm.title = offer.title;
    this.campaignForm.messageTemplate = `Special Offer of the Day: ${offer.title} — ${offer.description}.${codePart} View offer: ${link}`;
  }

  loadSegments(): void {
    this.growthService.getSegments(
      this.segmentFilter.petType || undefined,
      this.segmentFilter.diet || undefined,
      this.segmentFilter.whatsappOnly,
      this.segmentFilter.pushOnly
    ).subscribe({
      next: res => {
        const data = res?.data;
        if (Array.isArray(data)) {
          this.segments = data;
          this.consentSummary = null;
        } else if (data && typeof data === 'object') {
          this.segments = Array.isArray(data.petSegments) ? data.petSegments : [];
          this.consentSummary = data.consentSummary || null;
        } else {
          this.segments = [];
          this.consentSummary = null;
        }
      }
    });
  }

  loadCampaigns(): void {
    this.growthService.getCampaigns().subscribe({
      next: res => {
        this.campaigns = Array.isArray(res?.data) ? res.data : [];
      }
    });
  }

  dispatchCampaign(): void {
    if (!this.campaignForm.title.trim() || !this.campaignForm.messageTemplate.trim()) {
      this.flash('Campaign title and message are required.', true);
      return;
    }
    this.isSaving = true;
    this.growthService.sendCampaign({
      title: this.campaignForm.title.trim(),
      channel: this.campaignForm.channel,
      messageTemplate: this.campaignForm.messageTemplate.trim(),
      targetPetType: this.segmentFilter.petType || null
    }).subscribe({
      next: res => {
        this.isSaving = false;
        const c = res?.data;
        this.flash(`Campaign "${c?.title || this.campaignForm.title}" queued for ${c?.targetCount ?? 0} consented customers.`);
        this.campaignForm.title = '';
        this.loadCampaigns();
      },
      error: err => { this.isSaving = false; this.flash(err?.error?.message || 'Campaign failed', true); }
    });
  }

  cleanupPush(): void {
    this.growthService.cleanupExpiredPush().subscribe({
      next: res => this.flash(`Cleaned up ${res?.data?.removedCount || 0} expired/inactive push subscriptions.`)
    });
  }
}
