import { Component, Input, Output, EventEmitter, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { ProductCardData, ProductVariant } from '../../models/product.model';
import { CartItem, CartService } from '../../core/services/cart.service';

@Component({
  selector: 'app-product-card',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './product-card.component.html',
  styleUrls: ['./product-card.component.scss']
})
export class ProductCardComponent {
  @Input({ required: true }) product!: ProductCardData;
  @Output() addToCart = new EventEmitter<{ product: ProductCardData; variant?: ProductVariant }>();
  @Output() toggleWishlist = new EventEmitter<ProductCardData>();

  private cartService = inject(CartService);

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
    return !this.product.inStock || this.maxAvailableStock <= 0;
  }

  get isMaxStockReached(): boolean {
    return this.maxAvailableStock > 0 && this.cartQuantity >= this.maxAvailableStock;
  }

  get cartItem(): CartItem | null {
    const items = this.cartService.getCurrentCart()?.items || [];
    const targetVariantId = this.selectedVariant?.id ?? null;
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
      return this.product.backImageUrl;
    }
    return this.product.imageUrl;
  }

  get currentPrice(): number {
    if (this.selectedVariant) {
      return this.selectedVariant.discountedPrice || this.selectedVariant.price;
    }
    return this.product.discountedPrice || this.product.price;
  }

  get originalPrice(): number | undefined {
    if (this.selectedVariant && this.selectedVariant.discountedPrice) {
      return this.selectedVariant.price;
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
      variant: this.selectedVariant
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
