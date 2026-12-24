import { Component, Input, Output, EventEmitter, inject, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { ProductCardData, ProductVariant } from '../../models/product.model';
import { CartItem, CartService } from '../../core/services/cart.service';
import { resolveProductImageUrl } from '../../core/utils/image-url.util';

@Component({
  selector: 'app-product-card',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './product-card.component.html',
  styleUrls: ['./product-card.component.scss']
})
export class ProductCardComponent implements OnInit, OnDestroy {
  @Input({ required: true }) product!: ProductCardData;
  @Output() addToCart = new EventEmitter<{ product: ProductCardData; variant?: ProductVariant }>();
  @Output() toggleWishlist = new EventEmitter<ProductCardData>();

  private cartService = inject(CartService);
  private cdr = inject(ChangeDetectorRef);
  private cartSub?: Subscription;

  ngOnInit(): void {
    this.cartSub = this.cartService.cart$.subscribe(() => {
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this.cartSub?.unsubscribe();
  }

  selectedVariant?: ProductVariant;
  isWishlisted: boolean = false;
  addedFeedback: boolean = false;
  isHovered: boolean = false;
  stockLimitMessage: string = '';

  get activeVariant(): ProductVariant | undefined {
    return this.selectedVariant || (this.product.variants && this.product.variants.length > 0 ? this.product.variants[0] : undefined);
  }

  get maxAvailableStock(): number {
    const v = this.activeVariant as any;
    const variantStock = v?.availableStock ?? v?.stock;
    if (typeof variantStock === 'number') {
      return Math.max(0, variantStock);
    }
    const p = this.product as any;
    const prodStock = p?.availableStock ?? this.product.stockQuantity;
    if (typeof prodStock === 'number') {
      return Math.max(0, prodStock);
    }
    return this.product.inStock ? 99 : 0;
  }

  get isOutOfStock(): boolean {
    const v = this.activeVariant as any;
    if (v && typeof v.inStock === 'boolean') {
      return !v.inStock;
    }
    return !this.product.inStock;
  }

  get isMaxStockReached(): boolean {
    return false;
  }

  get cartItem(): CartItem | null {
    const items = this.cartService.getCurrentCart()?.items || [];
    const targetVariantId = this.activeVariant?.id ?? null;
    return items.find(
      (i: CartItem) => i.productId === this.product.id && (i.variantId ?? null) === targetVariantId
    ) || null;
  }

  get cartQuantity(): number {
    return this.cartItem?.quantity || 0;
  }

  incrementCart(): void {
    const item = this.cartItem;
    if (!item) {
      this.onAddToCart();
      return;
    }
    if (this.isMaxStockReached) {
      this.stockLimitMessage = 'Maximum available stock reached.';
      setTimeout(() => { this.stockLimitMessage = ''; }, 2500);
      return;
    }
    this.stockLimitMessage = '';
    this.cartService.updateQuantity(item.id, item.quantity + 1).subscribe({ error: () => {} });
  }

  decrementCart(): void {
    const item = this.cartItem;
    if (!item) return;
    if (item.quantity <= 1) {
      this.cartService.removeItem(item.id).subscribe({ error: () => {} });
    } else {
      this.cartService.updateQuantity(item.id, item.quantity - 1).subscribe({ error: () => {} });
    }
  }

  get displayImageUrl(): string {
    if (this.isHovered && this.product.backImageUrl) {
      return resolveProductImageUrl(this.product.backImageUrl);
    }
    return resolveProductImageUrl(this.product.imageUrl);
  }

  get hasMultipleVariantPrices(): boolean {
    const vars = this.product.variants || [];
    if (vars.length <= 1) return false;
    const prices = new Set(vars.map(v => v.discountedPrice || v.price));
    return prices.size > 1;
  }

  get currentPrice(): number {
    if (this.selectedVariant) {
      return this.selectedVariant.discountedPrice || this.selectedVariant.price;
    }
    if (this.product.variants && this.product.variants.length > 0) {
      return Math.min(...this.product.variants.map(v => v.discountedPrice || v.price));
    }
    return this.product.discountedPrice || this.product.price;
  }

  get originalPrice(): number | undefined {
    if (this.activeVariant) {
      return this.activeVariant.discountedPrice ? this.activeVariant.price : undefined;
    }
    return this.product.discountedPrice ? this.product.price : undefined;
  }

  get discountPercent(): number | null {
    if (this.originalPrice && this.originalPrice > this.currentPrice) {
      return Math.round(((this.originalPrice - this.currentPrice) / this.originalPrice) * 100);
    }
    return null;
  }

  selectVariant(variant: ProductVariant): void {
    this.selectedVariant = variant;
  }

  onAddToCart(): void {
    if (this.isOutOfStock) return;
    if (this.isMaxStockReached) {
      this.stockLimitMessage = 'Maximum available stock reached.';
      setTimeout(() => { this.stockLimitMessage = ''; }, 2500);
      return;
    }
    this.stockLimitMessage = '';
    this.addToCart.emit({
      product: this.product,
      variant: this.activeVariant
    });

    this.addedFeedback = true;
    setTimeout(() => {
      this.addedFeedback = false;
    }, 1200);
  }

  onToggleWishlist(): void {
    this.isWishlisted = !this.isWishlisted;
    this.toggleWishlist.emit(this.product);
  }
}
