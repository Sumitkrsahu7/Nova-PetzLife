import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { CartService, Cart, CartItem } from '../../core/services/cart.service';
import { AuthService } from '../../core/services/auth.service';
import { StorefrontGrowthService } from '../../core/services/storefront-growth.service';
import { DeliveryService, DeliverySlot, DeliverySlotsMeta } from '../../core/services/delivery.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';

@Component({
  selector: 'app-cart',
  standalone: true,
  imports: [CommonModule, RouterModule, BackButtonComponent],
  templateUrl: './cart.component.html',
  styleUrls: ['./cart.component.scss']
})
export class CartComponent implements OnInit {
  cart: Cart | null = null;
  freeDeliveryThreshold = 500;
  standardDeliveryFee = 50;
  quantityDiscount = 0;
  welcomeDiscount = 0;
  appliedQuantityRules: string[] = [];
  deliverySlots: DeliverySlot[] = [];
  deliverySlotsMeta: DeliverySlotsMeta | null = null;
  deliveryWindowNotice = '';

  constructor(
    public cartService: CartService,
    private authService: AuthService,
    private growthService: StorefrontGrowthService,
    private deliveryService: DeliveryService,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.cartService.cart$.subscribe(cart => {
      this.cart = cart;
      if (cart && cart.items.length > 0) {
        this.refreshPricingPreview();
      } else {
        this.quantityDiscount = 0;
        this.welcomeDiscount = 0;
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
    this.growthService.getCartPricingPreview(this.cartService.getSessionToken()).subscribe({
      next: res => {
        const d = res?.data;
        if (d) {
          this.quantityDiscount = Number(d.quantityDiscount || 0);
          this.welcomeDiscount = Number(d.welcomeDiscount || 0);
          this.appliedQuantityRules = Array.isArray(d.appliedQuantityRules) ? d.appliedQuantityRules : [];
          if (d.freeDeliveryThreshold !== undefined && d.freeDeliveryThreshold !== null) {
            this.freeDeliveryThreshold = Number(d.freeDeliveryThreshold);
          }
          if (d.deliveryCharge !== undefined && d.deliveryCharge !== null && this.cart && this.cart.subtotal < this.freeDeliveryThreshold) {
            this.standardDeliveryFee = Number(d.deliveryCharge);
          }
        }
      },
      error: () => {}
    });
  }

  get remainingForFreeDelivery(): number {
    if (!this.cart) return this.freeDeliveryThreshold;
    return Math.max(0, this.freeDeliveryThreshold - this.cart.subtotal);
  }

  get deliveryFee(): number {
    if (!this.cart || this.cart.subtotal === 0) return 0;
    return this.cart.subtotal >= this.freeDeliveryThreshold ? 0 : this.standardDeliveryFee;
  }

  get totalPayable(): number {
    if (!this.cart) return 0;
    return Math.max(0, this.cart.subtotal - this.quantityDiscount - this.welcomeDiscount + this.deliveryFee);
  }

  updateQuantity(item: CartItem, newQty: number): void {
    if (newQty < 0) return;
    this.cartService.updateQuantity(item.id, newQty).subscribe();
  }

  removeItem(item: CartItem): void {
    this.cartService.removeItem(item.id).subscribe();
  }

  clearCart(): void {
    if (confirm('Are you sure you want to clear your shopping cart?')) {
      this.cartService.clearCart().subscribe();
    }
  }

  proceedToCheckout(): void {
    if (!this.cart || this.cart.items.length === 0) {
      return;
    }
    if (!this.authService.isAuthenticated()) {
      this.router.navigate(['/login'], { queryParams: { returnUrl: '/checkout' } });
    } else {
      this.router.navigate(['/checkout']);
    }
  }
}
