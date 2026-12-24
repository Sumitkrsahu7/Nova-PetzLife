import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { CartService, Cart, CartItem } from '../../core/services/cart.service';
import { AuthService } from '../../core/services/auth.service';
import { StorefrontGrowthService } from '../../core/services/storefront-growth.service';
import { DeliveryService, DeliverySlot, DeliverySlotsMeta } from '../../core/services/delivery.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';

@Component({
  selector: 'app-cart',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, BackButtonComponent],
  templateUrl: './cart.component.html',
  styleUrls: ['./cart.component.scss']
})
export class CartComponent implements OnInit {
  cart: Cart | null = null;
  freeDeliveryThreshold = 500;
  standardDeliveryFee = 50;
  quantityDiscount = 0;
  couponDiscount = 0;
  welcomeDiscount = 0;
  taxAmount = 0;
  exclusiveTaxToAdd = 0;
  codFee = 0;
  codChargeEnabled = false;
  codLabel = 'Cash on Delivery Handling Fee';
  appliedQuantityRules: string[] = [];

  couponCodeInput = '';
  appliedCouponCode = '';
  couponMessage = '';
  couponValid = false;
  isApplyingCoupon = false;

  updatingItemIds = new Set<number>();
  deliverySlots: DeliverySlot[] = [];
  deliverySlotsMeta: DeliverySlotsMeta | null = null;
  deliveryWindowNotice = '';

  constructor(
    public cartService: CartService,
    public authService: AuthService,
    private growthService: StorefrontGrowthService,
    private deliveryService: DeliveryService,
    private router: Router
  ) {}

  get isGuest(): boolean {
    return !this.authService.isAuthenticated();
  }

  ngOnInit(): void {
    const preselectedCoupon = this.growthService.getOfferCoupon();
    if (preselectedCoupon) {
      this.couponCodeInput = preselectedCoupon;
      this.appliedCouponCode = preselectedCoupon;
    }

    this.cartService.cart$.subscribe(cart => {
      this.cart = cart;
      if (cart && cart.items.length > 0) {
        this.refreshPricingPreview();
      } else {
        this.quantityDiscount = 0;
        this.couponDiscount = 0;
        this.welcomeDiscount = 0;
        this.taxAmount = 0;
        this.exclusiveTaxToAdd = 0;
        this.appliedQuantityRules = [];
      }
    });

    this.cartService.loadCart().subscribe();
    this.deliveryService.getSlots().subscribe({
      next: res => {
        if (res?.success && res.data) {
          this.deliverySlots = res.data;
          this.deliverySlotsMeta = res.meta || null;
          if (res.meta?.allTodayExpired) {
            this.deliveryWindowNotice = "Today's delivery windows have ended. Your order will be scheduled for tomorrow (" + res.meta.tomorrowDate + ").";
          } else if (res.meta?.bannerMessage) {
            this.deliveryWindowNotice = res.meta.bannerMessage;
          }
        }
      },
      error: () => {}
    });
  }

  refreshPricingPreview(): void {
    const code = (this.appliedCouponCode || '').trim().toUpperCase() || undefined;
    this.growthService.getCartPricingPreview(this.cartService.getSessionToken(), code).subscribe({
      next: res => {
        this.isApplyingCoupon = false;
        const d = res?.data;
        if (d) {
          this.quantityDiscount = Number(d.quantityDiscount || 0);
          this.couponDiscount = Number(d.couponDiscount || 0);
          this.welcomeDiscount = Number(d.welcomeDiscount || 0);
          this.taxAmount = Number(d.taxAmount || 0);
          this.exclusiveTaxToAdd = Number(d.exclusiveTaxToAdd || 0);
          this.codFee = Number(d.selectedPaymentFee || 0);
          this.codChargeEnabled = Boolean(d.codChargeEnabled);
          this.codLabel = d.codLabel || 'Cash on Delivery Handling Fee';
          this.appliedQuantityRules = Array.isArray(d.appliedQuantityRules) ? d.appliedQuantityRules : [];
          if (code) {
            this.couponValid = Boolean(d.couponValid);
            this.couponMessage = d.couponMessage || '';
            if (!d.couponValid) {
              this.couponDiscount = 0;
            }
          } else {
            this.couponValid = false;
            this.couponMessage = '';
          }
          if (d.freeDeliveryThreshold !== undefined && d.freeDeliveryThreshold !== null) {
            this.freeDeliveryThreshold = Number(d.freeDeliveryThreshold);
          }
          if (d.deliveryCharge !== undefined && d.deliveryCharge !== null && this.cart && this.cart.subtotal < this.freeDeliveryThreshold) {
            this.standardDeliveryFee = Number(d.deliveryCharge);
          }
        }
      },
      error: () => {
        this.isApplyingCoupon = false;
      }
    });
  }

  applyCoupon(): void {
    const code = (this.couponCodeInput || '').trim().toUpperCase();
    if (!code) {
      this.couponMessage = 'Please enter a coupon code.';
      this.couponValid = false;
      return;
    }
    this.isApplyingCoupon = true;
    this.appliedCouponCode = code;
    this.growthService.setOfferCoupon(code);
    this.refreshPricingPreview();
  }

  removeCoupon(): void {
    this.appliedCouponCode = '';
    this.couponCodeInput = '';
    this.couponDiscount = 0;
    this.couponMessage = '';
    this.couponValid = false;
    this.growthService.setOfferCoupon(null);
    this.refreshPricingPreview();
  }

  get remainingForFreeDelivery(): number {
    if (!this.cart) return this.freeDeliveryThreshold;
    return Math.max(0, this.freeDeliveryThreshold - this.cart.subtotal);
  }

  get deliveryFee(): number {
    if (!this.cart || this.cart.subtotal === 0) return 0;
    return this.cart.subtotal >= this.freeDeliveryThreshold ? 0 : this.standardDeliveryFee;
  }

  get hasUnavailableItems(): boolean {
    return (this.cart?.items || []).some(i => i.inStock === false || i.canFulfillRequestedQty === false);
  }

  get totalPayable(): number {
    if (!this.cart) return 0;
    const discounted = Math.max(0, this.cart.subtotal - this.quantityDiscount - this.couponDiscount - this.welcomeDiscount);
    return Math.round((discounted + this.exclusiveTaxToAdd + this.deliveryFee + Number.EPSILON) * 100) / 100;
  }

  updateQuantity(item: CartItem, newQty: number): void {
    if (newQty < 0 || this.updatingItemIds.has(item.id)) return;
    this.updatingItemIds.add(item.id);
    this.cartService.updateQuantity(item.id, newQty).subscribe({
      next: () => this.updatingItemIds.delete(item.id),
      error: () => this.updatingItemIds.delete(item.id)
    });
  }

  removeItem(item: CartItem): void {
    if (this.updatingItemIds.has(item.id)) return;
    this.updatingItemIds.add(item.id);
    this.cartService.removeItem(item.id).subscribe({
      next: () => this.updatingItemIds.delete(item.id),
      error: () => this.updatingItemIds.delete(item.id)
    });
  }

  clearCart(): void {
    if (confirm('Are you sure you want to clear your shopping cart?')) {
      this.cartService.clearCart().subscribe();
    }
  }

  proceedToCheckout(): void {
    if (!this.cart || this.cart.items.length === 0 || this.hasUnavailableItems) {
      return;
    }
    if (!this.authService.isAuthenticated()) {
      this.router.navigate(['/login'], { queryParams: { returnUrl: '/checkout' } });
    } else {
      this.router.navigate(['/checkout']);
    }
  }
}
