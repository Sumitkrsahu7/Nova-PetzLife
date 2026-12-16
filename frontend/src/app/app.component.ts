import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, NavigationEnd, RouterOutlet } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { HeaderComponent } from './components/header/header.component';
import { FooterComponent } from './components/footer/footer.component';
import { OfferLoginPopupComponent } from './components/offer-login-popup/offer-login-popup.component';
import { IdleSessionService } from './core/services/idle-session.service';
import { CartService } from './core/services/cart.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, HeaderComponent, FooterComponent, OfferLoginPopupComponent],
  template: `
    <div class="app-layout">
      <app-header
        *ngIf="!isAuthOnlyRoute"
        [cartCount]="cartItemCount"
        (searchSubmitted)="handleSearch($event)"
      ></app-header>
      <main class="app-main">
        <router-outlet></router-outlet>
      </main>

      <!-- Minimal Add-to-Cart Action Pill -->
      <div *ngIf="addedToast && !isAuthOnlyRoute" class="cart-added-toast" role="status" aria-live="polite">
        <button type="button" class="btn-go-cart" (click)="goToCart()">Go to Cart →</button>
      </div>

      <app-offer-login-popup *ngIf="!isAuthOnlyRoute"></app-offer-login-popup>
      <app-footer *ngIf="!isAuthOnlyRoute"></app-footer>
    </div>
  `,
  styles: [`
    .app-layout {
      display: flex;
      flex-direction: column;
      min-height: 100vh;
      width: 100%;
      max-width: 100%;
      overflow-x: hidden;
    }
    .app-main {
      flex: 1;
      width: 100%;
      max-width: 100%;
      overflow-x: hidden;
    }
    .cart-added-toast {
      position: fixed;
      right: 20px;
      bottom: 84px;
      z-index: 1150;
      display: inline-flex;
      align-items: center;
      animation: slideToastUp 0.2s ease-out;
    }
    .btn-go-cart {
      background: #155C3B;
      color: #FFFFFF;
      border: 1.5px solid rgba(255, 255, 255, 0.22);
      border-radius: 999px;
      padding: 0.62rem 1.2rem;
      font-size: 0.86rem;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      box-shadow: 0 10px 26px rgba(21, 92, 59, 0.32);
      transition: background 0.15s ease, transform 0.15s ease;
    }
    .btn-go-cart:hover {
      background: #10492E;
      transform: translateY(-1px);
    }
    @media (max-width: 768px) {
      .cart-added-toast {
        right: 12px;
        bottom: calc(74px + env(safe-area-inset-bottom, 0px));
      }
    }
    @keyframes slideToastUp {
      from { opacity: 0; transform: translateY(12px); }
      to { opacity: 1; transform: translateY(0); }
    }
  `]
})
export class AppComponent implements OnInit, OnDestroy {
  title = 'NOVA PETZLIFE';
  cartItemCount = 0;
  isAuthOnlyRoute = false;
  addedToast: { productName: string; quantity: number; totalItems: number } | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private subs = new Subscription();
  private viewportResizeHandler?: () => void;
  private focusInHandler?: (e: FocusEvent) => void;
  private focusOutHandler?: (e: FocusEvent) => void;

  constructor(
    private router: Router,
    private idleSession: IdleSessionService,
    private cartService: CartService
  ) {
    this.idleSession.start();
    this.updateAuthRouteFlag(this.router.url);
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(e => this.updateAuthRouteFlag(e.urlAfterRedirects));
  }

  private updateAuthRouteFlag(url: string): void {
    const path = (url || '').split('?')[0];
    this.isAuthOnlyRoute = ['/login', '/register', '/forgot-password', '/reset-password'].includes(path);
  }

  ngOnInit(): void {
    this.subs.add(
      this.cartService.cart$.subscribe(c => {
        this.cartItemCount = c?.totalItems || 0;
      })
    );
    this.subs.add(
      this.cartService.itemAdded$.subscribe(info => {
        if (this.router.url.startsWith('/cart') || this.router.url.startsWith('/checkout')) {
          return;
        }
        this.addedToast = info;
        if (this.toastTimer) clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => {
          this.addedToast = null;
        }, 2000);
      })
    );
    if (typeof window !== 'undefined') {
      // 1. Instant keyboard detection on input focus/blur (synchronous, iOS Safari + Android compatible)
      this.focusInHandler = (e: FocusEvent) => {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
          const inputType = (target as HTMLInputElement).type;
          if (inputType !== 'checkbox' && inputType !== 'radio') {
            document.body.classList.add('keyboard-open');
          }
        }
      };

      this.focusOutHandler = () => {
        setTimeout(() => {
          const active = document.activeElement as HTMLElement | null;
          if (!active || !['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) {
            document.body.classList.remove('keyboard-open');
          }
        }, 80);
      };

      window.addEventListener('focusin', this.focusInHandler);
      window.addEventListener('focusout', this.focusOutHandler);

      // 2. Visual Viewport height change detection (handles accessory bar / virtual keyboard slide)
      if (window.visualViewport) {
        const vv = window.visualViewport;
        this.viewportResizeHandler = () => {
          const isKeyboardOpen = (window.innerHeight - vv.height > 120) ||
                                 (window.screen.height - vv.height > 200);
          if (isKeyboardOpen) {
            document.body.classList.add('keyboard-open');
          } else {
            const active = document.activeElement as HTMLElement | null;
            if (!active || !['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) {
              document.body.classList.remove('keyboard-open');
            }
          }
        };
        vv.addEventListener('resize', this.viewportResizeHandler);
        vv.addEventListener('scroll', this.viewportResizeHandler);
      }
    }
  }

  goToCart(): void {
    this.dismissAddedToast();
    this.router.navigate(['/cart']);
  }

  dismissAddedToast(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.addedToast = null;
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (typeof window !== 'undefined') {
      if (this.focusInHandler) window.removeEventListener('focusin', this.focusInHandler);
      if (this.focusOutHandler) window.removeEventListener('focusout', this.focusOutHandler);
      if (window.visualViewport && this.viewportResizeHandler) {
        window.visualViewport.removeEventListener('resize', this.viewportResizeHandler);
        window.visualViewport.removeEventListener('scroll', this.viewportResizeHandler);
      }
    }
  }

  handleSearch(query: string): void {
    console.log('Search initiated for:', query);
  }
}
