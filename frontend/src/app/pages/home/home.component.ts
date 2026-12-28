import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { ProductCardComponent } from '../../components/product-card/product-card.component';
import { GoogleReviewsComponent } from '../../components/google-reviews/google-reviews.component';
import { ProductCardData, ProductVariant } from '../../models/product.model';
import { CartService } from '../../core/services/cart.service';
import { environment } from '../../../environments/environment';
import { resolveProductImageUrl } from '../../core/utils/image-url.util';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ProductCardComponent, GoogleReviewsComponent],
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.scss']
})
export class HomeComponent implements OnInit {
  constructor(
    private cartService: CartService,
    private http: HttpClient
  ) {}

  trackByProductId(_index: number, product: any): number {
    return product.id;
  }

  // Shop Location Details (Dynamically bound to environment.shopAddress)
  readonly shopCoordinates = {
    name: 'Petzlife (NOVA PETZLIFE)',
    lat: 8.528448,
    lng: 76.953268,
    address: environment.shopAddress,
    maxRadiusKm: 20
  };

  // Featured Products (Dynamic from API with fallback)
  featuredProducts: ProductCardData[] = [];
  whatsappUrl: string = '';
  storePhone: string = '';
  storePhoneTel: string = '';
  isLoadingContact: boolean = true;

  /**
   * Restrict initially displayed featured products to at most 2 rows (at most 8 items).
   */
  get displayedFeaturedProducts(): ProductCardData[] {
    return this.featuredProducts.slice(0, 8);
  }

  // Delivery Availability Checker
  customerPincodeOrArea: string = '';
  isCheckingDelivery: boolean = false;
  deliveryEligibilityResult: {
    checked: boolean;
    isEligible: boolean;
    message: string;
  } | null = null;

  // Known sample areas in Thiruvananthapuram with coordinates for geocoding
  knownTvmLocations: { [key: string]: { lat: number; lng: number; name: string } } = {
    'kuravankonam': { lat: 8.528448, lng: 76.953268, name: 'Kuravankonam' },
    'kowdiar': { lat: 8.524, lng: 76.965, name: 'Kowdiar' },
    'ambalamukku': { lat: 8.533, lng: 76.959, name: 'Ambalamukku' },
    'pattom': { lat: 8.526, lng: 76.942, name: 'Pattom' },
    'peroorkada': { lat: 8.539, lng: 76.974, name: 'Peroorkada' },
    'kesavadasapuram': { lat: 8.535, lng: 76.938, name: 'Kesavadasapuram' },
    'sasthamangalam': { lat: 8.512, lng: 76.969, name: 'Sasthamangalam' },
    'medical college': { lat: 8.523, lng: 76.928, name: 'Medical College' },
    'palayam': { lat: 8.503, lng: 76.951, name: 'Palayam' },
    'thampanoor': { lat: 8.488, lng: 76.953, name: 'Thampanoor' },
    'vazhuthacaud': { lat: 8.500, lng: 76.965, name: 'Vazhuthacaud' },
    'shangumugham': { lat: 8.479, lng: 76.911, name: 'Shangumugham' },
    'kazhakoottam': { lat: 8.568, lng: 76.871, name: 'Kazhakoottam' },
    'technopark': { lat: 8.558, lng: 76.881, name: 'Technopark' },
    'kovalam': { lat: 8.398, lng: 76.979, name: 'Kovalam' },
    'nedumangad': { lat: 8.601, lng: 77.001, name: 'Nedumangad' },
    'neyyattinkara': { lat: 8.401, lng: 77.086, name: 'Neyyattinkara' },
    'attingal': { lat: 8.696, lng: 76.814, name: 'Attingal' },
    '695003': { lat: 8.5284, lng: 76.9532, name: 'Kuravankonam / Kowdiar' },
    '695004': { lat: 8.526, lng: 76.942, name: 'Pattom' },
    '695001': { lat: 8.503, lng: 76.951, name: 'Palayam' },
    '695014': { lat: 8.500, lng: 76.965, name: 'Vazhuthacaud' },
    '695581': { lat: 8.558, lng: 76.881, name: 'Technopark' },
    '695121': { lat: 8.401, lng: 77.086, name: 'Neyyattinkara' }
  };

  ngOnInit(): void {
    this.loadFeaturedProducts();

    this.http.get<any>(`${environment.apiUrl}/support/whatsapp`).subscribe({
      next: res => {
        if (res?.success && res.data?.whatsappUrl) {
          this.whatsappUrl = res.data.whatsappUrl;
        }
      },
      error: () => {}
    });

    this.http.get<any>(`${environment.apiUrl}/support/store-info`).subscribe({
      next: res => {
        this.isLoadingContact = false;
        if (res?.success && res.data) {
          if (res.data.phone) {
            this.storePhone = res.data.phone;
            this.storePhoneTel = res.data.phone.replace(/[^0-9+]/g, '');
          }
        }
      },
      error: () => {
        this.isLoadingContact = false;
      }
    });
  }

  loadFeaturedProducts(): void {
    this.http.get<any>(`${environment.apiUrl}/products/featured`).subscribe({
      next: (res) => {
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          this.featuredProducts = res.data.map((p: any) => this.mapToCard(p));
        } else {
          this.fetchInitialProducts();
        }
      },
      error: () => {
        this.fetchInitialProducts();
      }
    });
  }

  private fetchInitialProducts(): void {
    this.http.get<any>(`${environment.apiUrl}/products?page=0&size=6`).subscribe({
      next: (res) => {
        const items = res?.data?.content || [];
        if (items.length > 0) {
          this.featuredProducts = items.map((p: any) => this.mapToCard(p));
        } else {
          this.featuredProducts = this.getFallbackFeaturedProducts();
        }
      },
      error: () => {
        this.featuredProducts = this.getFallbackFeaturedProducts();
      }
    });
  }

  private mapToCard(p: any): ProductCardData {
    return {
      id: p.id,
      name: p.name,
      brand: p.brandName || 'Nova Petzlife',
      category: p.categoryName || 'Pet Supplies',
      petType: (p.petType === 'Cat' || p.petType === 'Dog') ? p.petType : 'All Pets',
      price: p.basePrice || 0,
      discountedPrice: p.discountedPrice || p.basePrice,
      imageUrl: resolveProductImageUrl(p.primaryImageUrl),
      backImageUrl: p.images?.[1]?.imageUrl
        ? resolveProductImageUrl(p.images[1].imageUrl)
        : undefined,
      inStock: p.inStock !== false,
      stockQuantity: p.availableStock ?? 10,
      rating: Number(p.averageRating ?? p.rating ?? 0),
      reviewCount: Number(p.reviewCount ?? 0),
      isFeatured: p.isFeatured,
      returnAllowed: p.returnAllowed !== false,
      variants: p.variants?.map((v: any) => ({
        id: v.id,
        name: v.variantName,
        price: v.sellingPrice ?? v.price,
        discountedPrice: v.discountedPrice,
        inStock: v.inStock !== false
      }))
    };
  }

  selectLocality(areaKey: string): void {
    this.customerPincodeOrArea = areaKey;
    this.checkDeliveryArea();
  }

  useCurrentLocation(): void {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser.');
      return;
    }
    this.isCheckingDelivery = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.customerPincodeOrArea = 'Current Location';
        this.verifyDeliveryCoordinates(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        this.isCheckingDelivery = false;
        alert('Could not determine your GPS location. Please type your locality or pincode.');
      },
      { timeout: 10000 }
    );
  }

  checkDeliveryArea(): void {
    const input = this.customerPincodeOrArea.trim().toLowerCase();
    if (!input) return;

    let matched: { lat: number; lng: number; name: string } | null = null;
    for (const [key, loc] of Object.entries(this.knownTvmLocations)) {
      if (input.includes(key) || key.includes(input)) {
        matched = loc;
        break;
      }
    }

    if (matched) {
      this.verifyDeliveryCoordinates(matched.lat, matched.lng);
    } else {
      // Default to city center coordinates for Thiruvananthapuram
      this.verifyDeliveryCoordinates(8.503, 76.951, input);
    }
  }

  private verifyDeliveryCoordinates(lat: number, lng: number, postalCode?: string): void {
    this.isCheckingDelivery = true;
    const body = {
      latitude: lat,
      longitude: lng,
      postalCode: postalCode || null,
      orderSubtotal: 600
    };

    this.http.post<any>(`${environment.apiUrl}/delivery/check-eligibility`, body).subscribe({
      next: (res) => {
        this.isCheckingDelivery = false;
        if (res?.success && res.data) {
          const finalDist = res.data.distanceKm != null ? Number(res.data.distanceKm) : this.haversineDistance(this.shopCoordinates.lat, this.shopCoordinates.lng, lat, lng);
          const withinRadius = finalDist <= this.shopCoordinates.maxRadiusKm;
          const isEligible = withinRadius && (res.data.isEligible !== false || withinRadius);
          this.deliveryEligibilityResult = {
            checked: true,
            isEligible,
            message: isEligible
              ? (res.data.message && !res.data.message.includes('pending owner verification')
                  ? res.data.message
                  : `Delivery is available! Your location is ${finalDist.toFixed(1)} km from our Our Storefront (within the 20 km delivery radius).`)
              : `Sorry, location is ${finalDist.toFixed(1)} km away, exceeding our 20 km local delivery limit.`
          };
        }
      },
      error: () => {
        // Fallback local Geodesic computation if backend service is offline
        this.isCheckingDelivery = false;
        const dist = this.haversineDistance(
          this.shopCoordinates.lat,
          this.shopCoordinates.lng,
          lat,
          lng
        );
        const isEligible = dist <= this.shopCoordinates.maxRadiusKm;
        this.deliveryEligibilityResult = {
          checked: true,
          isEligible,
          message: isEligible
            ? `Delivery is available! Your location is approximately ${dist.toFixed(1)} km from our Our Storefront (within the 20 km delivery radius).`
            : `Sorry, location is approximately ${dist.toFixed(1)} km away, exceeding our 20 km local delivery limit.`
        };
      }
    });
  }

  private haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  handleAddToCart(event: { product: ProductCardData; variant?: ProductVariant }): void {
    const price = event.variant ? (event.variant.discountedPrice || event.variant.price) : (event.product.discountedPrice || event.product.price);
    this.cartService.addItem(event.product.id, event.variant?.id, 1, {
      productName: event.product.name,
      brandName: event.product.brand,
      primaryImageUrl: event.product.imageUrl,
      unitPrice: price,
      variantName: event.variant?.name,
      inStock: event.variant ? event.variant.inStock !== false : event.product.inStock,
      returnAllowed: event.product.returnAllowed ?? true,
      returnWindowDays: 7
    }).subscribe();
  }

  private getFallbackFeaturedProducts(): ProductCardData[] {
    // Do not substitute fake/demo products when the catalog API is empty or unavailable
    return [];
  }
}

