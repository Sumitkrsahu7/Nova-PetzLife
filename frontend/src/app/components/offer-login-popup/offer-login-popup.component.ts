import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, forkJoin, of } from 'rxjs';
import { catchError, filter } from 'rxjs/operators';
import { AuthService } from '../../core/services/auth.service';
import { StorefrontGrowthService } from '../../core/services/storefront-growth.service';

@Component({
  selector: 'app-offer-login-popup',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="offer-backdrop" *ngIf="isOpen && offers.length > 0" (click)="dismiss()" role="dialog" aria-modal="true" aria-labelledby="offerPopupTitle">
      <div
        class="offer-modal"
        (click)="$event.stopPropagation()"
        (mouseenter)="onMouseEnter()"
        (mouseleave)="onMouseLeave()"
        (focusin)="onMouseEnter()"
        (focusout)="onMouseLeave()">

        <div class="modal-top-bar">
          <div class="carousel-counter" *ngIf="offers.length > 1">
            <span>Offer {{ activeIndex + 1 }} of {{ offers.length }}</span>
            <button type="button" class="pause-btn" (click)="togglePause()" [attr.aria-label]="isPaused ? 'Resume auto-slide' : 'Pause auto-slide'">
              {{ isPaused ? '▶ Resume' : '⏸ Pause' }}
            </button>
          </div>
          <span *ngIf="offers.length <= 1"></span>
          <button type="button" class="close-x" (click)="dismiss()" aria-label="Close offer popup">&times;</button>
        </div>

        <div class="carousel-viewport" *ngIf="currentOffer as offer">
          <div class="offer-slide" [attr.data-slide-index]="activeIndex">
            <div class="offer-badges-row">
              <span class="offer-badge">{{ offer.badgeText || "TODAY'S SPECIAL" }}</span>
              <span class="offer-discount-pill" *ngIf="getDiscountLabel(offer)">{{ getDiscountLabel(offer) }}</span>
            </div>

            <h2 id="offerPopupTitle" class="offer-title">{{ offer.title }}</h2>
            <p class="offer-desc">{{ offer.description }}</p>

            <div class="coupon-pill-box" *ngIf="offer.couponCode">
              <span class="coupon-label">Use Coupon:</span>
              <code class="coupon-code">{{ offer.couponCode }}</code>
            </div>

            <div class="offer-meta">
              <span *ngIf="offer.minPurchaseAmount > 0">Min. eligible order: ₹{{ offer.minPurchaseAmount }}</span>
              <span *ngIf="!offer.minPurchaseAmount">No minimum order</span>
              <span *ngIf="offer.categoryName">• Eligible on {{ offer.categoryName }}</span>
              <span *ngIf="!offer.categoryName">• Valid on all eligible products</span>
            </div>

            <div class="offer-actions">
              <button type="button" class="btn-shop-now" (click)="shopNow(offer)">Shop Now →</button>
              <button type="button" class="btn-later" (click)="dismiss()">Maybe Later</button>
            </div>
          </div>
        </div>

        <div class="carousel-controls" *ngIf="offers.length > 1">
          <button type="button" class="nav-arrow prev-slide" (click)="prevSlide()" aria-label="Previous offer">‹</button>
          <div class="carousel-dots" role="tablist" aria-label="Offer slides">
            <button
              *ngFor="let o of offers; let i = index"
              type="button"
              class="dot-btn"
              [class.active]="i === activeIndex"
              (click)="goToSlide(i)"
              [attr.aria-label]="'Go to offer ' + (i + 1)"
              [attr.aria-selected]="i === activeIndex"></button>
          </div>
          <button type="button" class="nav-arrow next-slide" (click)="nextSlide()" aria-label="Next offer">›</button>
        </div>
      </div>
    </div>

    <!-- Persistent Compact Floating Offer Widget (after popup closed, while active & eligible) -->
    <div *ngIf="offers.length > 0 && !isOpen && !widgetMinimized && !hideWidgetOnRoute" class="floating-offer-widget" role="region" aria-label="Special Offer Available">
      <button type="button" class="widget-main-btn" (click)="reopenFromWidget()">
        <span class="widget-icon" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 12 20 22 4 22 4 12"></polyline>
            <rect x="2" y="7" width="20" height="5"></rect>
            <line x1="12" y1="22" x2="12" y2="7"></line>
            <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path>
            <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path>
          </svg>
        </span>
        <span class="widget-label">{{ offers.length > 1 ? ('Special Offers (' + offers.length + ')') : 'Special Offer Available' }}</span>
        <code class="widget-code" *ngIf="currentOffer?.couponCode">{{ currentOffer.couponCode }}</code>
      </button>
      <button type="button" class="widget-dismiss-btn" (click)="minimizeWidget($event)" aria-label="Minimize offer widget">&times;</button>
    </div>
  `,
  styles: [`
    .offer-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.56);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 1200;
      animation: fadeBackdrop 0.25s ease-out;
    }
    .offer-modal {
      position: relative;
      width: 100%;
      max-width: 470px;
      background: linear-gradient(160deg, #ffffff 0%, #f6fbf8 100%);
      border: 1.5px solid #c8ebd1;
      border-radius: 22px;
      padding: 1.25rem 1.5rem 1.45rem;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.25);
      text-align: center;
      animation: popIn 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      max-height: 92vh;
      overflow-y: auto;
    }
    .modal-top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 0.65rem;
      min-height: 32px;
    }
    .carousel-counter {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.76rem;
      font-weight: 700;
      color: #475569;
    }
    .pause-btn {
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #334155;
      border-radius: 999px;
      padding: 0.16rem 0.55rem;
      font-size: 0.72rem;
      font-weight: 700;
      cursor: pointer;
    }
    .pause-btn:hover { background: #f1f5f9; }
    .close-x {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #475569;
      font-size: 1.25rem;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .close-x:hover { background: #f1f5f9; color: #0f172a; }
    .offer-slide {
      animation: slideFade 0.28s ease-out;
    }
    .offer-badges-row {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 0.45rem;
      margin-bottom: 0.7rem;
    }
    .offer-badge {
      display: inline-block;
      background: #fef3c7;
      color: #92400e;
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      padding: 0.28rem 0.8rem;
      border-radius: 999px;
    }
    .offer-discount-pill {
      display: inline-block;
      background: #155c3b;
      color: #ffffff;
      font-size: 0.85rem;
      font-weight: 800;
      padding: 0.24rem 0.85rem;
      border-radius: 999px;
    }
    .offer-title {
      margin: 0 0 0.45rem;
      font-size: 1.4rem;
      font-weight: 800;
      color: #155c3b;
      line-height: 1.22;
    }
    .offer-desc {
      margin: 0 0 1rem;
      font-size: 0.93rem;
      color: #475569;
      line-height: 1.5;
    }
    .coupon-pill-box {
      display: inline-flex;
      align-items: center;
      gap: 0.55rem;
      background: #e7f5e9;
      border: 1.5px dashed #248b58;
      border-radius: 12px;
      padding: 0.55rem 1rem;
      margin-bottom: 0.7rem;
    }
    .coupon-label {
      font-size: 0.82rem;
      font-weight: 600;
      color: #155c3b;
    }
    .coupon-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 1.05rem;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: #0f3d26;
      background: #ffffff;
      padding: 0.18rem 0.55rem;
      border-radius: 6px;
    }
    .offer-meta {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.45rem;
      font-size: 0.78rem;
      color: #64748b;
      margin-bottom: 1.15rem;
    }
    .offer-actions {
      display: flex;
      gap: 0.65rem;
      flex-wrap: wrap;
    }
    .btn-shop-now {
      flex: 1 1 160px;
      background: #155c3b;
      color: #ffffff;
      border: none;
      border-radius: 12px;
      padding: 0.82rem 1.25rem;
      font-size: 0.92rem;
      font-weight: 700;
      letter-spacing: 0.03em;
      cursor: pointer;
      transition: transform 0.15s ease, background 0.15s ease;
    }
    .btn-shop-now:hover { background: #10492e; transform: translateY(-1px); }
    .btn-later {
      flex: 1 1 130px;
      background: #ffffff;
      color: #475569;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      padding: 0.82rem 1rem;
      font-size: 0.88rem;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-later:hover { background: #f8fafc; color: #0f172a; }
    .carousel-controls {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.9rem;
      margin-top: 1rem;
      padding-top: 0.85rem;
      border-top: 1px solid #e2e8f0;
    }
    .nav-arrow {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #155c3b;
      font-size: 1.3rem;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .nav-arrow:hover { background: #e7f5e9; border-color: #155c3b; }
    .carousel-dots {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
    }
    .dot-btn {
      width: 9px;
      height: 9px;
      border-radius: 999px;
      border: none;
      background: #cbd5e1;
      padding: 0;
      cursor: pointer;
      transition: width 0.2s ease, background 0.2s ease;
    }
    .dot-btn.active {
      width: 22px;
      background: #155c3b;
    }
    @keyframes fadeBackdrop {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @keyframes popIn {
      from { opacity: 0; transform: translateY(18px) scale(0.95); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes slideFade {
      from { opacity: 0.35; transform: translateX(10px); }
      to { opacity: 1; transform: translateX(0); }
    }
    .floating-offer-widget {
      position: fixed;
      left: 20px;
      bottom: 24px;
      z-index: 1050;
      display: inline-flex;
      align-items: center;
      background: #155c3b;
      color: #ffffff;
      border-radius: 999px;
      box-shadow: 0 10px 28px rgba(21, 92, 59, 0.34);
      border: 1.5px solid rgba(255, 255, 255, 0.2);
      padding: 0.25rem 0.4rem 0.25rem 0.35rem;
      gap: 0.25rem;
      max-width: calc(100vw - 24px);
      animation: widgetPulse 2.8s ease-in-out infinite;
    }
    .widget-main-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      background: transparent;
      border: none;
      color: #ffffff;
      cursor: pointer;
      padding: 0.35rem 0.45rem;
      font-size: 0.82rem;
      font-weight: 700;
      min-width: 0;
    }
    .widget-icon {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: #248b58;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .widget-label {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .widget-code {
      background: #fef3c7;
      color: #92400e;
      font-size: 0.74rem;
      font-weight: 800;
      padding: 0.14rem 0.5rem;
      border-radius: 999px;
      letter-spacing: 0.04em;
      flex-shrink: 0;
    }
    .widget-dismiss-btn {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      border: none;
      background: rgba(255, 255, 255, 0.16);
      color: #ffffff;
      font-size: 0.95rem;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .widget-dismiss-btn:hover { background: rgba(255, 255, 255, 0.28); }
    @media (max-width: 768px) {
      .offer-modal { padding: 1.05rem 1.05rem 1.2rem; }
      .offer-title { font-size: 1.22rem; }
      .floating-offer-widget {
        left: 12px;
        bottom: calc(74px + env(safe-area-inset-bottom, 0px));
        max-width: calc(100vw - 84px);
      }
      .widget-main-btn {
        font-size: 0.76rem;
        gap: 0.35rem;
        padding: 0.28rem 0.35rem;
      }
    }
    @keyframes widgetPulse {
      0%, 100% { box-shadow: 0 10px 28px rgba(21, 92, 59, 0.34); }
      50% { box-shadow: 0 10px 32px rgba(36, 139, 88, 0.52); }
    }
  `]
})
export class OfferLoginPopupComponent implements OnInit, OnDestroy {
  offers: any[] = [];
  activeIndex = 0;
  isOpen = false;
  isPaused = false;
  isHovered = false;
  widgetMinimized = false;
  hideWidgetOnRoute = false;
  private subs = new Subscription();
  private slideTimer: ReturnType<typeof setInterval> | null = null;

  get currentOffer(): any {
    if (this.offers.length === 0) return null;
    return this.offers[this.activeIndex % this.offers.length] || this.offers[0];
  }

  getDiscountLabel(offer: any): string {
    if (!offer) return '';
    if (offer.discountType === 'FIXED') {
      return `₹${offer.discountValue} OFF`;
    }
    const pct = offer.discountValue ?? offer.discountPercentage;
    return pct ? `${pct}% OFF` : '';
  }

  constructor(
    private authService: AuthService,
    private growthService: StorefrontGrowthService,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.updateRouteVisibility(this.router.url);
    this.subs.add(
      this.router.events
        .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
        .subscribe(e => this.updateRouteVisibility(e.urlAfterRedirects))
    );
    this.subs.add(
      this.growthService.loginOfferTrigger$.subscribe(() => {
        this.growthService.consumePendingLoginOffer();
        this.widgetMinimized = false;
        this.loadAndMaybeOpen(false);
      })
    );
    this.subs.add(
      this.growthService.reopenDailyOffer$.subscribe(() => {
        this.widgetMinimized = false;
        this.loadAndMaybeOpen(true);
      })
    );
    this.subs.add(
      this.authService.loggedOut$.subscribe(() => {
        this.stopAutoSlide();
        this.offers = [];
        this.activeIndex = 0;
        this.isOpen = false;
        this.widgetMinimized = false;
      })
    );
    if (this.authService.isAuthenticated()) {
      this.growthService.consumePendingLoginOffer();
      this.loadAndMaybeOpen(false);
    }
  }

  private updateRouteVisibility(url: string): void {
    const p = (url || '').split('?')[0];
    this.hideWidgetOnRoute = p.startsWith('/checkout') || p.startsWith('/cart') || p.startsWith('/login');
  }

  private loadAndMaybeOpen(force: boolean): void {
    if (!this.authService.isAuthenticated()) return;

    forkJoin({
      welcome: this.growthService.getWelcomeEligibility(0).pipe(catchError(() => of(null))),
      dailyList: this.growthService.getActiveDailyOffers().pipe(catchError(() => of(null)))
    }).subscribe(({ welcome, dailyList }) => {
      const combined: any[] = [];
      const seenCodes = new Set<string>();

      const w = welcome?.data;
      if (w?.eligible && w.couponCode) {
        const wCode = String(w.couponCode).toUpperCase();
        seenCodes.add(wCode);
        combined.push({
          id: 'welcome-offer',
          badgeText: 'FIRST-TIME WELCOME OFFER',
          title: w.title || 'WELCOME TO OUR STORE!',
          description: w.description || `Enjoy ${w.discountPercentage}% OFF on your first order.`,
          couponCode: wCode,
          discountType: 'PERCENTAGE',
          discountValue: w.discountPercentage,
          minPurchaseAmount: 0,
          categoryName: null,
          categorySlug: null,
        });
      }

      const dArr = Array.isArray(dailyList?.data) ? dailyList.data : [];
      for (const d of dArr) {
        if (!d?.couponCode) continue;
        const code = String(d.couponCode).toUpperCase();
        if (seenCodes.has(code)) continue;
        seenCodes.add(code);
        combined.push({ ...d, couponCode: code });
      }

      this.offers = combined;
      if (this.activeIndex >= this.offers.length) {
        this.activeIndex = 0;
      }

      if (this.offers.length === 0) {
        this.isOpen = false;
        this.stopAutoSlide();
        return;
      }

      const primary = this.offers[0];
      if (!force && this.growthService.isDailyOfferDismissed(primary)) {
        this.isOpen = false;
        this.stopAutoSlide();
        return;
      }

      this.isOpen = true;
      this.startAutoSlide();
    });
  }

  private startAutoSlide(): void {
    this.stopAutoSlide();
    if (!this.isOpen || this.offers.length <= 1 || this.isPaused || this.isHovered) return;
    this.slideTimer = setInterval(() => {
      if (this.offers.length > 1 && !this.isPaused && !this.isHovered) {
        this.activeIndex = (this.activeIndex + 1) % this.offers.length;
      }
    }, 5000);
  }

  private stopAutoSlide(): void {
    if (this.slideTimer) {
      clearInterval(this.slideTimer);
      this.slideTimer = null;
    }
  }

  onMouseEnter(): void {
    this.isHovered = true;
    this.stopAutoSlide();
  }

  onMouseLeave(): void {
    this.isHovered = false;
    this.startAutoSlide();
  }

  togglePause(): void {
    this.isPaused = !this.isPaused;
    if (this.isPaused) this.stopAutoSlide();
    else this.startAutoSlide();
  }

  prevSlide(): void {
    if (this.offers.length <= 1) return;
    this.activeIndex = (this.activeIndex - 1 + this.offers.length) % this.offers.length;
    this.startAutoSlide();
  }

  nextSlide(): void {
    if (this.offers.length <= 1) return;
    this.activeIndex = (this.activeIndex + 1) % this.offers.length;
    this.startAutoSlide();
  }

  goToSlide(idx: number): void {
    if (idx < 0 || idx >= this.offers.length) return;
    this.activeIndex = idx;
    this.startAutoSlide();
  }

  reopenFromWidget(): void {
    this.loadAndMaybeOpen(true);
  }

  minimizeWidget(ev: Event): void {
    ev.stopPropagation();
    this.widgetMinimized = true;
  }

  shopNow(offer?: any): void {
    const selected = offer || this.currentOffer;
    if (!selected) return;

    if (selected.couponCode) {
      this.growthService.setOfferCoupon(selected.couponCode);
    }
    const code = selected.couponCode || '';
    const catSlug = selected.categorySlug || null;
    const catName = selected.categoryName || null;
    this.growthService.dismissDailyOffer(this.offers[0] || selected);
    this.isOpen = false;
    this.stopAutoSlide();

    const queryParams: Record<string, string> = {};
    if (code) queryParams['offerCoupon'] = code;
    if (catSlug || catName) {
      queryParams['category'] = catSlug || catName;
      if (catName) queryParams['offerCategory'] = catName;
    } else {
      queryParams['view'] = 'all';
    }

    this.router.navigate(['/shop'], { queryParams });
  }

  dismiss(): void {
    if (this.offers.length > 0) {
      this.growthService.dismissDailyOffer(this.offers[0]);
    }
    this.isOpen = false;
    this.stopAutoSlide();
  }

  ngOnDestroy(): void {
    this.stopAutoSlide();
    this.subs.unsubscribe();
  }
}
