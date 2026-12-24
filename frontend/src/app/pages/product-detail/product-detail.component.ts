import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { ReviewService, ReviewDto, ReviewSummaryDto, CreateReviewRequest } from '../../core/services/review.service';
import { CartService } from '../../core/services/cart.service';
import { AuthService } from '../../core/services/auth.service';
import { environment } from '../../../environments/environment';
import { BackButtonComponent } from '../../components/back-button/back-button.component';
import { resolveProductImageUrl } from '../../core/utils/image-url.util';

export interface ProductVariantOption {
  id: number;
  sku?: string;
  variantName: string;
  attributes?: Record<string, string>;
  price: number;
  mrp?: number;
  sellingPrice?: number;
  discountedPrice?: number | null;
  discountPercent?: number;
  imageUrl?: string | null;
  inStock?: boolean;
  lowStock?: boolean;
}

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
  hasVariants?: boolean;
  variantAttributes?: { name: string; values: string[] }[];
  petType: string;
  lifeStage: string;
  productType: string;
  images: { id: number; imageUrl: string; altText: string; isPrimary: boolean; viewType?: string }[];
  variants: ProductVariantOption[];
  returnPolicy?: { returnAllowed: boolean; returnWindowDays: number; refundAllowed: boolean; customConditions?: string } | null;
  inStock?: boolean;
  lowStock?: boolean;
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
  selectedAttributes: Record<string, string> = {};
  quantity: number = 1;
  isLoading: boolean = true;
  isAddingToCart: boolean = false;
  isBuyingNow: boolean = false;
  cartMessage: string = '';
  cartError: boolean = false;
  showMobileReviewForm: boolean = false;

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
    private router: Router,
    private http: HttpClient,
    private reviewService: ReviewService,
    private cartService: CartService,
    private authService: AuthService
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
          const raw = res.data;
          if (raw) {
            raw.images = (raw.images || []).map(img => ({
              ...img,
              imageUrl: resolveProductImageUrl(img.imageUrl),
            }));
            raw.variants = (raw.variants || []).map(v => ({
              ...v,
              imageUrl: v.imageUrl ? resolveProductImageUrl(v.imageUrl) : null,
            }));
          }
          this.product = raw;
          this.isLoading = false;
          if (this.product.images && this.product.images.length > 0) {
            const primaryIdx = this.product.images.findIndex(img => img.isPrimary);
            this.activeImageIndex = primaryIdx >= 0 ? primaryIdx : 0;
            this.selectedImageUrl = this.product.images[this.activeImageIndex].imageUrl;
          } else {
            this.activeImageIndex = 0;
            this.selectedImageUrl = resolveProductImageUrl(null);
          }
          if (this.product.variants && this.product.variants.length > 0) {
            const firstInStock = this.product.variants.find(v => v.inStock !== false);
            const initial = firstInStock || this.product.variants[0];
            this.applySelectedVariant(initial);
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
    const v = this.product?.variants?.find(x => x.id === variantId);
    if (v) {
      this.applySelectedVariant(v);
    } else {
      this.selectedVariantId = variantId;
    }
    this.quantity = 1;
    this.cartMessage = '';
    this.cartError = false;
  }

  private applySelectedVariant(v: ProductVariantOption): void {
    this.selectedVariantId = v.id;
    this.selectedAttributes = { ...(v.attributes || {}) };
    if (v.imageUrl) {
      this.selectedImageUrl = v.imageUrl;
    } else if (this.product?.images?.length) {
      const primaryIdx = this.product.images.findIndex(img => img.isPrimary);
      const idx = primaryIdx >= 0 ? primaryIdx : 0;
      this.activeImageIndex = idx;
      this.selectedImageUrl = this.product.images[idx].imageUrl;
    }
  }

  selectAttributeOption(attrName: string, value: string): void {
    if (!this.product?.variants?.length) return;
    const candidateAttrs = { ...this.selectedAttributes, [attrName]: value };

    // 1. Exact match with all other currently selected attributes
    let match = this.product.variants.find(v => {
      const attrs = v.attributes || {};
      return Object.entries(candidateAttrs).every(([k, val]) => attrs[k] === val);
    });

    // 2. Fallback to first valid variant with this attribute value (preferring in-stock)
    if (!match) {
      const matchingByAttr = this.product.variants.filter(v => (v.attributes || {})[attrName] === value);
      match = matchingByAttr.find(v => v.inStock !== false) || matchingByAttr[0];
    }

    if (match) {
      this.applySelectedVariant(match);
      this.quantity = 1;
      this.cartMessage = '';
      this.cartError = false;
    }
  }

  isAttributeValueAvailable(attrName: string, value: string): boolean {
    if (!this.product?.variants?.length) return false;
    return this.product.variants.some(v => (v.attributes || {})[attrName] === value);
  }

  isAttributeValueInStock(attrName: string, value: string): boolean {
    if (!this.product?.variants?.length) return false;
    return this.product.variants.some(
      v => (v.attributes || {})[attrName] === value && v.inStock !== false
    );
  }

  get currentDisplayPrice(): number {
    if (!this.product) return 0;
    const v = this.activeVariant;
    if (v) return v.sellingPrice ?? v.discountedPrice ?? v.price;
    return this.product.discountedPrice || this.product.basePrice || 0;
  }

  get currentOriginalPrice(): number | null {
    if (!this.product) return null;
    const v = this.activeVariant;
    if (v) {
      const mrp = v.mrp ?? v.price;
      const selling = v.sellingPrice ?? v.discountedPrice ?? v.price;
      return mrp > selling ? mrp : null;
    }
    return this.product.discountedPrice && this.product.discountedPrice < this.product.basePrice
      ? this.product.basePrice
      : null;
  }

  get currentDiscountPercent(): number {
    const orig = this.currentOriginalPrice;
    const curr = this.currentDisplayPrice;
    if (!orig || orig <= 0 || curr <= 0 || orig <= curr) return 0;
    return Math.round(((orig - curr) / orig) * 100);
  }

  get currentSku(): string {
    const v = this.activeVariant;
    return v?.sku || this.product?.sku || '';
  }

  get activeVariant(): any {
    if (!this.product?.variants?.length) return null;
    return this.product.variants.find(v => v.id === this.selectedVariantId) || this.product.variants[0];
  }

  get isCurrentInStock(): boolean {
    const v = this.activeVariant;
    if (v) return v.inStock !== false;
    return this.product?.inStock !== false;
  }

  get isCurrentLowStock(): boolean {
    const v = this.activeVariant;
    if (v) return Boolean(v.lowStock);
    return Boolean(this.product?.lowStock);
  }

  incrementQuantity(): void {
    if (this.quantity < 100) {
      this.quantity++;
    }
  }

  setRating(star: number): void {
    this.newRating = star;
  }

  addToCart(navigateToCheckout = false): void {
    if (!this.product || this.isAddingToCart || this.isBuyingNow) return;
    if (this.product.variants && this.product.variants.length > 0 && !this.selectedVariantId) {
      this.cartError = true;
      this.cartMessage = 'Please select a product option or variant before adding to cart.';
      setTimeout(() => { this.cartMessage = ''; this.cartError = false; }, 3500);
      return;
    }
    if (!this.isCurrentInStock) {
      this.cartError = true;
      this.cartMessage = 'Out of Stock';
      setTimeout(() => { this.cartMessage = ''; this.cartError = false; }, 3000);
      return;
    }
    const qtyToAdd = Math.max(1, Math.min(100, this.quantity));
    const variant = this.selectedVariantId && this.product.variants
      ? this.product.variants.find(v => v.id === this.selectedVariantId)
      : null;
    const price = variant ? (variant.sellingPrice ?? variant.discountedPrice ?? variant.price) : (this.product.discountedPrice || this.product.basePrice);
    if (navigateToCheckout) {
      this.isBuyingNow = true;
    } else {
      this.isAddingToCart = true;
    }
    this.cartError = false;
    this.cartService.addItem(this.product.id, this.selectedVariantId || undefined, qtyToAdd, {
      productName: this.product.name,
      brandName: this.product.brandName || 'Nova Petzlife',
      primaryImageUrl: variant?.imageUrl || this.product.images?.[0]?.imageUrl,
      unitPrice: price,
      variantName: variant?.variantName,
      inStock: variant ? variant.inStock !== false : this.product.inStock !== false,
      returnAllowed: this.product.returnPolicy?.returnAllowed ?? true,
      returnWindowDays: this.product.returnPolicy?.returnWindowDays || 7
    }).subscribe((res) => {
      this.isAddingToCart = false;
      this.isBuyingNow = false;
      if (res && res.success === false) {
        this.cartError = true;
        this.cartMessage = res.message || 'Unable to add item to cart.';
        setTimeout(() => { this.cartMessage = ''; this.cartError = false; }, 3500);
      } else {
        this.cartError = false;
        this.quantity = 1;
        if (navigateToCheckout) {
          this.cartMessage = '';
          this.router.navigate(['/cart']);
        } else {
          this.cartMessage = 'Added to cart!';
          setTimeout(() => { if (!this.cartError) this.cartMessage = ''; }, 3500);
        }
      }
    });
  }

  buyNow(): void {
    this.addToCart(true);
  }

  toggleMobileReviewForm(): void {
    this.showMobileReviewForm = !this.showMobileReviewForm;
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
