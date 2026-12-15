import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { ReviewService, ReviewDto, ReviewSummaryDto, CreateReviewRequest } from '../../core/services/review.service';
import { CartService } from '../../core/services/cart.service';
import { environment } from '../../../environments/environment';
import { BackButtonComponent } from '../../components/back-button/back-button.component';

export interface ProductDetail {
  id: number;
  name: string;
  slug: string;
  description: string;
  sku: string;
  brandName: string;
  categoryName: string;
  basePrice: number;
  discountedPrice?: number;
  petType: string;
  lifeStage: string;
  productType: string;
  images: { id: number; imageUrl: string; altText: string; isPrimary: boolean; viewType?: string }[];
  variants: { id: number; variantName: string; price: number; discountedPrice?: number; availableStock?: number }[];
  returnPolicy?: { returnAllowed: boolean; returnWindowDays: number; refundAllowed: boolean; customConditions?: string } | null;
  availableStock: number;
}

@Component({
  selector: 'app-product-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, BackButtonComponent],
  templateUrl: './product-detail.component.html',
  styleUrls: ['./product-detail.component.scss']
})
export class ProductDetailComponent implements OnInit {
  productId!: number;
  product: ProductDetail | null = null;
  selectedImageUrl: string = '';
  activeImageIndex: number = 0;
  selectedVariantId: number | null = null;
  quantity: number = 1;
  isLoading: boolean = true;
  isAddingToCart: boolean = false;
  cartMessage: string = '';
  cartError: boolean = false;

  // Reviews
  reviews: ReviewDto[] = [];
  summary: ReviewSummaryDto | null = null;
  isLoadingReviews: boolean = true;

  // New Review Form
  newRating: number = 5;
  newTitle: string = '';
  newComment: string = '';
  isSubmittingReview: boolean = false;
  reviewSuccessMessage: string = '';
  reviewErrorMessage: string = '';

  constructor(
    private route: ActivatedRoute,
    private http: HttpClient,
    private reviewService: ReviewService,
    private cartService: CartService
  ) {}

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      const idParam = params.get('id');
      if (idParam) {
        this.productId = +idParam;
        this.loadProduct();
        this.loadReviews();
      }
    });
  }

  loadProduct(): void {
    this.isLoading = true;
    this.http.get<{ success: boolean; data: ProductDetail }>(`${environment.apiUrl}/products/${this.productId}`)
      .subscribe({
        next: (res) => {
          this.product = res.data;
          this.isLoading = false;
          if (this.product.images && this.product.images.length > 0) {
            const primaryIdx = this.product.images.findIndex(img => img.isPrimary);
            this.activeImageIndex = primaryIdx >= 0 ? primaryIdx : 0;
            this.selectedImageUrl = this.product.images[this.activeImageIndex].imageUrl;
          } else {
            this.activeImageIndex = 0;
            this.selectedImageUrl = 'https://images.unsplash.com/photo-1583337130417-3346a1be7dee?auto=format&fit=crop&w=600&q=80';
          }
          if (this.product.variants && this.product.variants.length > 0) {
            const firstInStock = this.product.variants.find(v => (v.availableStock ?? 1) > 0);
            this.selectedVariantId = (firstInStock || this.product.variants[0]).id;
          }
        },
        error: (err) => {
          this.isLoading = false;
          console.error('Failed to load product details', err);
        }
      });
  }

  loadReviews(): void {
    this.isLoadingReviews = true;
    this.reviewService.getProductReviews(this.productId).subscribe({
      next: (list) => {
        this.reviews = list;
        this.isLoadingReviews = false;
      },
      error: () => {
        this.isLoadingReviews = false;
      }
    });

    this.reviewService.getProductReviewSummary(this.productId).subscribe({
      next: (sum) => {
        this.summary = sum;
      }
    });
  }

  selectImage(url: string): void {
    this.selectedImageUrl = url;
    if (this.product?.images) {
      const idx = this.product.images.findIndex(i => i.imageUrl === url);
      if (idx >= 0) this.activeImageIndex = idx;
    }
  }

  selectImageByIndex(idx: number): void {
    if (this.product?.images && idx >= 0 && idx < this.product.images.length) {
      this.activeImageIndex = idx;
      this.selectedImageUrl = this.product.images[idx].imageUrl;
    }
  }

  prevImage(): void {
    if (!this.product?.images || this.product.images.length <= 1) return;
    this.activeImageIndex = (this.activeImageIndex - 1 + this.product.images.length) % this.product.images.length;
    this.selectedImageUrl = this.product.images[this.activeImageIndex].imageUrl;
  }

  nextImage(): void {
    if (!this.product?.images || this.product.images.length <= 1) return;
    this.activeImageIndex = (this.activeImageIndex + 1) % this.product.images.length;
    this.selectedImageUrl = this.product.images[this.activeImageIndex].imageUrl;
  }

  get currentViewLabel(): string {
    return this.getViewLabelForIndex(this.activeImageIndex);
  }

  getViewLabelForIndex(idx: number): string {
    if (!this.product?.images || this.product.images.length === 0) return 'Product View';
    const img = this.product.images[idx];
    if (img?.viewType) {
      if (img.viewType.toUpperCase() === 'FRONT') return 'Front View';
      if (img.viewType.toUpperCase() === 'BACK') return 'Back View';
      return 'Additional View';
    }
    if (idx === 0) return 'Front View';
    if (idx === 1) return 'Back View';
    return 'Angle ' + (idx + 1);
  }

  selectVariant(variantId: number): void {
    this.selectedVariantId = variantId;
    this.quantity = 1;
    this.cartMessage = '';
    this.cartError = false;
  }

  get currentDisplayPrice(): number {
    if (!this.product) return 0;
    if (this.selectedVariantId && this.product.variants) {
      const v = this.product.variants.find(x => x.id === this.selectedVariantId);
      if (v) return v.discountedPrice || v.price;
    }
    return this.product.discountedPrice || this.product.basePrice || 0;
  }

  get currentOriginalPrice(): number | null {
    if (!this.product) return null;
    if (this.selectedVariantId && this.product.variants) {
      const v = this.product.variants.find(x => x.id === this.selectedVariantId);
      if (v) {
        return v.discountedPrice && v.discountedPrice < v.price ? v.price : null;
      }
    }
    return this.product.discountedPrice && this.product.discountedPrice < this.product.basePrice
      ? this.product.basePrice
      : null;
  }

  get activeVariant(): any {
    if (!this.product?.variants?.length) return null;
    return this.product.variants.find(v => v.id === this.selectedVariantId) || this.product.variants[0];
  }

  get maxAvailableStock(): number {
    const v = this.activeVariant;
    if (v && typeof (v.availableStock ?? v.stock) === 'number') {
      return Math.max(0, Number(v.availableStock ?? v.stock));
    }
    return Math.max(0, Number(this.product?.availableStock ?? 0));
  }

  get currentCartQty(): number {
    if (!this.product) return 0;
    const targetVarId = this.selectedVariantId ?? null;
    const item = (this.cartService.getCurrentCart()?.items || []).find(
      i => i.productId === this.product!.id && (i.variantId ?? null) === targetVarId
    );
    return item?.quantity || 0;
  }

  get remainingAddableStock(): number {
    return Math.max(0, this.maxAvailableStock - this.currentCartQty);
  }

  incrementQuantity(): void {
    const cap = Math.max(1, this.remainingAddableStock);
    if (this.quantity < cap) {
      this.quantity++;
    } else {
      this.cartMessage = 'Maximum available stock reached.';
      setTimeout(() => { this.cartMessage = ''; }, 2500);
    }
  }

  setRating(star: number): void {
    this.newRating = star;
  }

  addToCart(): void {
    if (!this.product || this.isAddingToCart) return;
    if (this.product.variants && this.product.variants.length > 0 && !this.selectedVariantId) {
      this.cartError = true;
      this.cartMessage = 'Please select a product option or variant before adding to cart.';
      setTimeout(() => { this.cartMessage = ''; this.cartError = false; }, 3500);
      return;
    }
    if (this.maxAvailableStock <= 0) {
      this.cartError = true;
      this.cartMessage = 'Out of Stock';
      setTimeout(() => { this.cartMessage = ''; this.cartError = false; }, 3000);
      return;
    }
    if (this.remainingAddableStock <= 0) {
      this.cartError = true;
      this.cartMessage = 'Maximum available stock reached.';
      setTimeout(() => { this.cartMessage = ''; this.cartError = false; }, 3000);
      return;
    }
    const qtyToAdd = Math.min(Math.max(1, this.quantity), this.remainingAddableStock);
    const variant = this.selectedVariantId && this.product.variants
      ? this.product.variants.find(v => v.id === this.selectedVariantId)
      : null;
    const price = variant ? (variant.discountedPrice || variant.price) : (this.product.discountedPrice || this.product.basePrice);
    this.isAddingToCart = true;
    this.cartError = false;
    this.cartService.addItem(this.product.id, this.selectedVariantId || undefined, qtyToAdd, {
      productName: this.product.name,
      brandName: this.product.brandName || 'Nova Petzlife',
      primaryImageUrl: this.product.images?.[0]?.imageUrl,
      unitPrice: price,
      variantName: variant?.variantName,
      availableStock: this.maxAvailableStock,
      returnAllowed: this.product.returnPolicy?.returnAllowed ?? true,
      returnWindowDays: this.product.returnPolicy?.returnWindowDays || 7
    }).subscribe((res) => {
      this.isAddingToCart = false;
      if (res && res.success === false) {
        this.cartError = true;
        this.cartMessage = res.message || 'Unable to add item to cart.';
      } else {
        this.cartError = false;
        this.cartMessage = `Added ${qtyToAdd} ${variant ? '(' + variant.variantName + ') ' : ''}to cart!`;
        this.quantity = 1;
      }
      setTimeout(() => { this.cartMessage = ''; this.cartError = false; }, 4500);
    });
  }

  submitReview(): void {
    if (!this.newComment.trim()) {
      this.reviewErrorMessage = 'Please enter a review comment.';
      return;
    }

    this.isSubmittingReview = true;
    this.reviewErrorMessage = '';
    this.reviewSuccessMessage = '';

    const req: CreateReviewRequest = {
      productId: this.productId,
      rating: this.newRating,
      title: this.newTitle.trim() || undefined,
      comment: this.newComment.trim()
    };

    this.reviewService.submitReview(req).subscribe({
      next: (savedReview) => {
        this.isSubmittingReview = false;
        this.reviewSuccessMessage = 'Thank you! Your review has been submitted and published.';
        this.newTitle = '';
        this.newComment = '';
        this.newRating = 5;
        this.loadReviews();
        setTimeout(() => { this.reviewSuccessMessage = ''; }, 5000);
      },
      error: (err) => {
        this.isSubmittingReview = false;
        this.reviewErrorMessage = err.error?.message || 'Failed to submit review. Please try again.';
      }
    });
  }
}
