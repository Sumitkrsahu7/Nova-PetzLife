import { Component, OnInit, OnDestroy, HostListener, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { StorefrontGrowthService } from '../../core/services/storefront-growth.service';

@Component({
  selector: 'app-offer-dog-widget',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      #dockEl
      class="offer-dog-dock"
      *ngIf="offer && isDogVisible"
      [class.minimized]="isMinimized"
      [class.dragging]="isDragging"
      [ngStyle]="dockPositionStyle"
      (mouseenter)="isHovered = true"
      (mouseleave)="isHovered = false"
      (focusin)="isHovered = true"
      (focusout)="isHovered = false"
    >
      <!-- Speech Bubble (pops for 5s, hides for 20s, never permanently deletable) -->
      <div class="offer-bubble" *ngIf="!isMinimized" role="region" aria-label="Offer of the Day">
        <div class="bubble-top">
          <span class="offer-badge">{{ offer.badgeText || 'Offer of the Day' }}</span>
          <button type="button" class="icon-ctrl" (click)="minimizeNow()" aria-label="Minimize daily offer" title="Minimize">−</button>
        </div>
        <button type="button" class="bubble-body-btn" (click)="navigateToOffer()">
          <strong class="offer-title">{{ offer.title }}</strong>
          <p class="offer-desc">{{ offer.description }}</p>
          <span class="offer-cta" *ngIf="offer.couponCode">
            Code: <code>{{ offer.couponCode }}</code> · Shop now →
          </span>
          <span class="offer-cta" *ngIf="!offer.couponCode">Explore Deal →</span>
        </button>
      </div>

      <!-- Animated Draggable 3D Dog Mascot with Cross Button -->
      <div class="dog-mascot-wrap">
        <button
          type="button"
          class="dog-close-btn"
          (click)="closeDogNow($event)"
          aria-label="Hide Offer of the Day"
          title="Hide Offer of the Day"
        >×</button>
        <button
          type="button"
          class="dog-mascot-btn"
          (pointerdown)="onPointerDown($event)"
          (click)="onMascotClick()"
          [attr.aria-label]="isMinimized ? 'Show Offer of the Day (drag to move)' : offer.title + ' (drag to move)'"
          [title]="'Drag to move · Click for Offer of the Day'"
        >
          <span class="minimized-dot" *ngIf="isMinimized" aria-hidden="true">!</span>
          <img
            src="assets/images/shop/offer-dog-3d.jpg"
            alt="Offer of the Day Dog Mascot"
            class="dog-3d-img"
            draggable="false"
          />
        </button>
      </div>
    </div>
  `,
  styles: [`
    .offer-dog-dock {
      position: fixed;
      right: 20px;
      top: 112px;
      z-index: 1100;
      display: flex;
      align-items: flex-start;
      gap: 0.6rem;
      max-width: calc(100vw - 16px);
      pointer-events: none;
      user-select: none;
      animation: dogBoomIn 0.48s cubic-bezier(0.34, 1.56, 0.64, 1);

      &.dragging {
        cursor: grabbing;
      }

      > * {
        pointer-events: auto;
      }

      @media (max-width: 768px) {
        right: 12px;
        top: 122px;
      }

      @media (max-height: 500px) and (orientation: landscape) {
        top: 76px;
        right: 12px;
      }
    }

    .offer-bubble {
      background: #FFFFFF;
      border: 1.5px solid #D9E6DC;
      border-radius: 16px;
      box-shadow: 0 12px 28px rgba(21, 92, 59, 0.16);
      padding: 0.7rem 0.85rem;
      width: 245px;
      max-width: calc(100vw - 100px);
      animation: bubblePop 0.25s ease-out;

      @media (max-width: 480px) {
        width: 210px;
        padding: 0.55rem 0.7rem;
      }
    }

    .bubble-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 0.3rem;
    }

    .offer-badge {
      background: #FEF3C7;
      color: #92400E;
      font-size: 0.66rem;
      font-weight: 800;
      padding: 0.14rem 0.5rem;
      border-radius: 999px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }

    .bubble-controls {
      display: inline-flex;
      gap: 0.25rem;
    }

    .icon-ctrl {
      width: 22px;
      height: 22px;
      border-radius: 999px;
      border: none;
      background: #F1F5F9;
      color: #475569;
      font-size: 0.75rem;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;

      &:hover {
        background: #E2E8F0;
        color: #0F172A;
      }
    }

    .bubble-body-btn {
      background: transparent;
      border: none;
      padding: 0;
      text-align: left;
      cursor: pointer;
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }

    .offer-title {
      font-size: 0.85rem;
      font-weight: 800;
      color: #155C3B;
      line-height: 1.25;
    }

    .offer-desc {
      margin: 0;
      font-size: 0.74rem;
      color: #475569;
      line-height: 1.35;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .offer-cta {
      font-size: 0.73rem;
      font-weight: 700;
      color: #248B58;
      margin-top: 0.15rem;

      code {
        background: #E7F5E9;
        color: #155C3B;
        padding: 0.08rem 0.35rem;
        border-radius: 4px;
        font-weight: 800;
      }
    }

    .dog-mascot-btn {
      position: relative;
      width: 68px;
      height: 68px;
      border-radius: 999px;
      border: 3px solid #FFFFFF;
      background: #F6EFE2;
      box-shadow: 0 12px 26px rgba(21, 92, 59, 0.28), 0 0 0 2px rgba(36, 139, 88, 0.2);
      cursor: grab;
      touch-action: none;
      padding: 0;
      overflow: hidden;
      flex-shrink: 0;
      transition: transform 0.2s ease;
      animation: mascotFloat 2.2s ease-in-out infinite alternate;

      &:active {
        cursor: grabbing;
      }

      &:hover {
        transform: scale(1.07);
      }

      &:focus-visible {
        outline: 2px solid #155C3B;
        outline-offset: 3px;
      }

      @media (max-width: 480px) {
        width: 58px;
        height: 58px;
      }
    }

    .dog-mascot-wrap {
      position: relative;
      display: inline-flex;
      flex-shrink: 0;
    }

    .dog-close-btn {
      position: absolute;
      top: -6px;
      right: -6px;
      z-index: 5;
      width: 22px;
      height: 22px;
      border-radius: 999px;
      border: 1.5px solid #FFFFFF;
      background: #1E293B;
      color: #FFFFFF;
      font-size: 0.9rem;
      font-weight: 800;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 3px 8px rgba(0, 0, 0, 0.25);
      transition: background 0.15s ease, transform 0.15s ease;

      &:hover {
        background: #DC2626;
        transform: scale(1.08);
      }
    }

    .dog-3d-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 20%;
      display: block;
      pointer-events: none;
    }

    .minimized-dot {
      position: absolute;
      top: 2px;
      right: 2px;
      z-index: 2;
      width: 18px;
      height: 18px;
      border-radius: 999px;
      background: #D9483B;
      color: #FFFFFF;
      font-size: 0.7rem;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    @keyframes dogBoomIn {
      0% {
        opacity: 0;
        transform: scale(0.2) translateY(16px);
      }
      65% {
        opacity: 1;
        transform: scale(1.12) translateY(-4px);
      }
      85% {
        transform: scale(0.96) translateY(0);
      }
      100% {
        opacity: 1;
        transform: scale(1) translateY(0);
      }
    }

    @keyframes mascotFloat {
      from { transform: translateY(1px); }
      to { transform: translateY(-4px); }
    }

    @keyframes bubblePop {
      from { opacity: 0; transform: translateY(8px) scale(0.96); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    @media (prefers-reduced-motion: reduce) {
      .offer-dog-dock, .dog-mascot-btn, .offer-bubble {
        animation: none;
      }
    }
  `]
})
export class OfferDogWidgetComponent implements OnInit, OnDestroy {
  @ViewChild('dockEl') dockEl?: ElementRef<HTMLElement>;

  offer: any = null;
  isDogVisible = true;
  isMinimized = false;
  isHovered = false;
  isDragging = false;
  private isSuppressed = false;
  private dismissSub?: Subscription;
  private reopenSub?: Subscription;
  private hasCustomPosition = false;
  private posX = 0;
  private posY = 0;
  private dragStartX = 0;
  private dragStartY = 0;
  private originX = 0;
  private originY = 0;
  private movedDuringDrag = false;
  private cycleTimer: ReturnType<typeof setTimeout> | null = null;

  get dockPositionStyle(): { [key: string]: string } {
    if (!this.hasCustomPosition) {
      return {};
    }
    return {
      left: `${this.posX}px`,
      top: `${this.posY}px`,
      right: 'auto',
      bottom: 'auto'
    };
  }

  onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const el = this.dockEl?.nativeElement;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    this.originX = rect.left;
    this.originY = rect.top;
    this.dragStartX = event.clientX;
    this.dragStartY = event.clientY;
    this.isDragging = true;
    this.movedDuringDrag = false;
  }

  @HostListener('window:pointermove', ['$event'])
  onPointerMove(event: PointerEvent): void {
    if (!this.isDragging || typeof window === 'undefined') return;
    const dx = event.clientX - this.dragStartX;
    const dy = event.clientY - this.dragStartY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      this.movedDuringDrag = true;
    }
    if (!this.movedDuringDrag) return;

    this.posX = this.originX + dx;
    this.posY = this.originY + dy;
    this.hasCustomPosition = true;
    this.clampPositionToViewport();
  }

  @HostListener('window:pointerup')
  onPointerUp(): void {
    this.isDragging = false;
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.clampPositionToViewport();
  }

  private clampPositionToViewport(): void {
    if (!this.hasCustomPosition || typeof window === 'undefined') return;
    const el = this.dockEl?.nativeElement;
    const w = el ? el.offsetWidth : 280;
    const h = el ? el.offsetHeight : 140;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    this.posX = Math.max(8, Math.min(this.posX, maxX));
    this.posY = Math.max(8, Math.min(this.posY, maxY));
  }

  onMascotClick(): void {
    if (this.movedDuringDrag) {
      this.movedDuringDrag = false;
      return;
    }
    if (this.isMinimized) {
      this.showBubbleForFifteenSeconds();
    } else {
      this.navigateToOffer();
    }
  }

  constructor(
    private growthService: StorefrontGrowthService,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.dismissSub = this.growthService.dailyOfferDismissed$.subscribe(() => {
      if (this.offer && this.growthService.isDailyOfferDismissed(this.offer)) {
        this.stopDogForOffer();
      }
    });

    this.reopenSub = this.growthService.reopenDailyOffer$.subscribe(() => {
      if (this.offer) {
        this.isSuppressed = false;
        this.showBubbleForFifteenSeconds();
      } else {
        this.growthService.getActiveDailyOffer().subscribe({
          next: res => {
            this.offer = res?.data || null;
            if (this.offer) {
              this.isSuppressed = false;
              this.showBubbleForFifteenSeconds();
            }
          }
        });
      }
    });

    this.growthService.getActiveDailyOffer().subscribe({
      next: res => {
        this.offer = res?.data || null;
        if (this.offer) {
          if (this.growthService.isDailyOfferDismissed(this.offer)) {
            this.stopDogForOffer();
          } else {
            this.showBubbleForFifteenSeconds();
          }
        }
      },
      error: () => {
        this.offer = null;
      }
    });
  }

  ngOnDestroy(): void {
    this.clearCycleTimer();
    this.dismissSub?.unsubscribe();
    this.reopenSub?.unsubscribe();
  }

  minimizeNow(): void {
    if (this.isSuppressed) return;
    this.isMinimized = true;
  }

  closeDogNow(event: Event): void {
    event.stopPropagation();
    this.clearCycleTimer();
    this.isDogVisible = false;
    this.isMinimized = false;
  }

  private showBubbleForFifteenSeconds(): void {
    if (this.isSuppressed) return;
    this.clearCycleTimer();
    this.isDogVisible = true;
    this.isMinimized = false;
    setTimeout(() => this.clampPositionToViewport(), 0);
    this.cycleTimer = setTimeout(() => {
      if (this.isSuppressed) return;
      if (this.isHovered || this.isDragging) {
        this.showBubbleForFifteenSeconds();
        return;
      }
      this.isDogVisible = false;
      this.clearCycleTimer();
    }, 15000);
  }

  private clearCycleTimer(): void {
    if (this.cycleTimer) {
      clearTimeout(this.cycleTimer);
      this.cycleTimer = null;
    }
  }

  private stopDogForOffer(): void {
    this.isSuppressed = true;
    this.isDogVisible = false;
    this.isMinimized = false;
    this.clearCycleTimer();
  }

  navigateToOffer(): void {
    if (this.offer) {
      this.growthService.dismissDailyOffer(this.offer);
    }
    this.stopDogForOffer();
    const cats = (this.offer?.applicableCategorySlugs || '').split(',').map((s: string) => s.trim()).filter(Boolean);
    if (cats.length > 0) {
      this.router.navigate(['/shop'], { queryParams: { department: cats[0] } });
    } else {
      this.router.navigate(['/shop'], { queryParams: { view: 'all' } });
    }
  }
}
