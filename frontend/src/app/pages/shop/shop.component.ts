import { Component, OnInit, OnDestroy, HostListener, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { ProductCardComponent } from '../../components/product-card/product-card.component';
import { ProductCardData, ProductVariant } from '../../models/product.model';
import { CartService } from '../../core/services/cart.service';
import { StorefrontGrowthService } from '../../core/services/storefront-growth.service';
import { AuthService } from '../../core/services/auth.service';
import { environment } from '../../../environments/environment';
import { resolveProductImageUrl } from '../../core/utils/image-url.util';

export interface HeroSlideItem {
  id: string;
  kind: 'main' | 'promo';
  themeClass: string;
  titleLine1: string;
  titleLine2: string;
  subtitle: string;
  imageUrl: string;
  mobileImageUrl?: string;
  imageAlt: string;
  primaryCtaLabel: string;
  primaryAction: 'all' | 'department';
  departmentId?: string;
  ctaDestination?: string;
  secondaryCtaText?: string;
  secondaryCtaDestination?: string;
}

export interface DepartmentItem {
  id: string;
  name: string;
  icon: string;
  subtitle: string;
  tags: string[];
  imageUrl: string;
  bgTint: string;
  petType?: string;
  categorySlug?: string;
  isCustom?: boolean;
}

@Component({
  selector: 'app-shop',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ProductCardComponent],
  templateUrl: './shop.component.html',
  styleUrls: ['./shop.component.scss']
})
export class ShopComponent implements OnInit, OnDestroy {
  products: ProductCardData[] = [];
  similarProducts: ProductCardData[] = [];
  isLoading: boolean = false;
  isLoadingSimilar: boolean = false;
  cartMessage: string = '';

  trackByProductId(_index: number, product: ProductCardData): number {
    return product.id;
  }

  // View state: true = inside a department view; false = 4 cards hub
  isDepartmentSelected: boolean = false;
  activeDepartmentId: string | null = null;
  activeDepartmentTitle: string = '';
  activeDepartmentSubtitle: string = '';
  activeDepartmentIcon: string = '';

  // Static 3-Card Hero Showcase (no dynamic banner API)
  heroSlides: HeroSlideItem[] = [];
  isLoadingBanners: boolean = false;
  bannersError: boolean = false;
  welcomeOffer: any = null;
  activeOfferCoupon: string | null = null;
  activeOfferCategory: string | null = null;
  quantityDiscountTiers: any[] = [];
  @ViewChild('heroCarousel') heroCarouselRef?: ElementRef<HTMLElement>;
  activeHeroSlideIndex: number = 0;
  private heroAutoScrollTimer: ReturnType<typeof setInterval> | null = null;
  private isHeroAutoScrollPaused: boolean = false;

  get mainHeroSlide(): HeroSlideItem {
    return this.heroSlides[0];
  }

  get promoHeroSlides(): HeroSlideItem[] {
    return this.heroSlides.slice(1);
  }

  // Bestsellers Hub State
  bestsellers: ProductCardData[] = [];
  bestsellerFilter: 'All' | 'Dog' | 'Cat' | 'Grooming' = 'All';
  isLoadingBestsellers: boolean = false;

  // Dynamic Department Cards (populated from categories that have active products)
  departmentCards: DepartmentItem[] = [
    {
      id: 'dog-food',
      name: 'Dog Food',
      icon: '',
      subtitle: 'Dry Kibble, Wet Gravy & Puppy Nutrition',
      tags: ['Dry Kibble', 'Wet Gravy', 'Puppy Nutrition'],
      imageUrl: 'assets/images/shop/cat-dog-food.jpg',
      bgTint: '#E9EFE6',
      petType: 'Dog',
      categorySlug: 'dog-food' },
    {
      id: 'cat-food',
      name: 'Cat Food',
      icon: '',
      subtitle: 'Kitten & Adult Kibble, Gravy Pouches & Treats',
      tags: ['Kitten Formula', 'Ocean Fish', 'Gravy Pouches'],
      imageUrl: 'assets/images/shop/cat-cat-food.jpg',
      bgTint: '#F9F3DB',
      petType: 'Cat',
      categorySlug: 'cat-food' },
    {
      id: 'all',
      name: 'Browse All Products',
      icon: '',
      subtitle: 'Complete verified catalog across all categories & brands',
      tags: ['Full Catalog', 'All Categories', 'Every Pet Item'],
      imageUrl: 'assets/images/shop/cat-all.jpg',
      bgTint: '#F1ECE4',
      petType: 'All Pets',
      categorySlug: 'all' }
  ];

  // Pagination State
  currentPage: number = 0;
  pageSize: number = 12;
  totalPages: number = 0;
  totalElements: number = 0;

  // Active Department Filter Controls
  searchQuery: string = '';
  selectedBrand: string = 'All';
  inStockOnly: boolean = false;
  sortBy: string = 'id,desc';

  // Available brands for the currently active department
  availableBrandsForDepartment: string[] = ['All'];

  // Global filters cache
  allCategories: string[] = ['All', 'Dog Food', 'Cat Food', 'Grooming', 'Hygiene', 'Accessories', 'Supplements'];
  allBrands: string[] = ['All', 'Royal Canin', 'Pedigree', 'Whiskas', 'Drools', 'Sheba', 'Himalaya', 'Farmina N&D'];

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private http: HttpClient,
    private cartService: CartService,
    private growthService: StorefrontGrowthService,
    private authService: AuthService
  ) {}

  ngOnInit(): void {
    this.updatePageSizeForViewport();
    this.loadHeroBanners();
    this.loadWelcomeAndQuantityPromos();
    this.loadCatalogFilters();
    this.loadBestsellers();

    this.route.queryParams.subscribe(params => {
      const offerC = params['offerCoupon'] || params['coupon'];
      if (offerC && String(offerC).trim()) {
        this.growthService.setOfferCoupon(String(offerC).trim().toUpperCase());
      }
      this.activeOfferCoupon = this.growthService.getOfferCoupon();
      this.activeOfferCategory = params['offerCategory'] || null;

      const dept = params['department'];
      const cat = params['category'];
      const query = params['query'];
      const brand = params['brand'];
      const view = params['view'];
      const inStock = params['inStock'];
      const sort = params['sort'];

      // Check if user has navigated into a specific department, search, or view
      if (dept || cat || query || brand || view === 'all') {
        this.isDepartmentSelected = true;

        if (dept) {
          this.activeDepartmentId = dept;
        } else if (cat) {
          // Map category param to department id
          this.activeDepartmentId = this.mapCategoryToDepartment(cat);
        } else if (view === 'all' || query || brand) {
          this.activeDepartmentId = 'all';
        }

        this.searchQuery = query || '';
        this.selectedBrand = brand || 'All';
        this.inStockOnly = inStock === 'true';
        if (sort) {
          this.sortBy = sort;
        }

        this.updateDepartmentMetadata();
        this.currentPage = 0;
        this.loadProducts();
      } else {
        // Landing on All Products Hub (4 medium-sized cards)
        this.isDepartmentSelected = false;
        this.activeDepartmentId = null;
        this.searchQuery = '';
        this.selectedBrand = 'All';
        this.inStockOnly = false;
      }
    });
  }

  ngOnDestroy(): void {
    this.stopHeroAutoScroll();
  }

  @HostListener('window:resize')
  onResize(): void {
    const prevSize = this.pageSize;
    this.updatePageSizeForViewport();
    if (prevSize !== this.pageSize && this.isDepartmentSelected) {
      this.currentPage = 0;
      this.loadProducts();
    }
    this.realignHeroCarouselOnResize();
  }

  @HostListener('window:orientationchange')
  onOrientationChange(): void {
    setTimeout(() => this.realignHeroCarouselOnResize(), 120);
  }

  private updatePageSizeForViewport(): void {
    if (typeof window !== 'undefined') {
      const width = window.innerWidth;
      if (width < 768) {
        this.pageSize = 6;
      } else if (width < 1024) {
        this.pageSize = 9;
      } else {
        this.pageSize = 12;
      }
    }
  }

  /**
   * Load categories & brands from backend API for search and filters.
   */
  loadCatalogFilters(): void {
    // Load only categories that actually have active products in the database
    this.http.get<any>(`${environment.apiUrl}/categories/with-products`).subscribe({
      next: res => {
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          const names = res.data.map((c: any) => c.name);
          this.allCategories = Array.from(new Set(['All', ...names]));

          const imageMap: Record<string, string> = {
            'dog-food': 'assets/images/shop/cat-dog-food.jpg',
            'dry-dog-food': 'assets/images/shop/cat-dog-food.jpg',
            'wet-dog-food': 'assets/images/shop/cat-dog-food.jpg',
            'puppy-food': 'assets/images/shop/cat-dog-food.jpg',
            'dog-care': 'assets/images/shop/cat-dog-care.jpg',
            'dog-grooming': 'assets/images/shop/cat-grooming.jpg',
            'dog-toys': 'assets/images/shop/cat-dog-care.jpg',
            'cat-food': 'assets/images/shop/cat-cat-food.jpg',
            'dry-cat-food': 'assets/images/shop/cat-cat-food.jpg',
            'wet-cat-food': 'assets/images/shop/cat-cat-food.jpg',
            'cat-care': 'assets/images/shop/cat-cat-care.jpg',
            'cat-litter': 'assets/images/shop/cat-cat-care.jpg',
            'cat-toys': 'assets/images/shop/cat-cat-care.jpg',
            'grooming': 'assets/images/shop/cat-grooming.jpg' };

          const dynamicCards: DepartmentItem[] = res.data
            .filter((c: any) => c.slug && c.slug.toLowerCase() !== 'dogs' && c.slug.toLowerCase() !== 'cats')
            .map((c: any) => {
              const slug = c.slug.toLowerCase();
              const isCat = slug.includes('cat');
              const isDog = slug.includes('dog') || slug.includes('puppy');
              return {
                id: slug,
                name: c.name,
                icon: isCat ? '' : (isDog ? '' : ''),
                subtitle: c.description || `Explore ${c.name} in stock at Nova Petzlife`,
                tags: [c.name],
                imageUrl: imageMap[slug] || this.sanitizeImageUrl(c.imageUrl),
                bgTint: isCat ? '#F9F3DB' : '#E9EFE6',
                petType: isCat ? 'Cat' : (isDog ? 'Dog' : 'All Pets'),
                categorySlug: c.slug,
                isCustom: true
              };
            });

          const allCard: DepartmentItem = {
            id: 'all',
            name: 'Browse All Products',
            icon: '',
            subtitle: 'Complete verified catalog across all categories & brands',
            tags: ['Full Catalog', 'All Categories', 'Every Pet Item'],
            imageUrl: 'assets/images/shop/cat-all.jpg',
            bgTint: '#F1ECE4',
            petType: 'All Pets',
            categorySlug: 'all' };

          this.departmentCards = [...dynamicCards, allCard];
        }
      },
      error: () => {
        // Keep initial core cards if API unavailable
      }
    });

    // Dynamic Brands
    this.http.get<any>(`${environment.apiUrl}/brands`).subscribe({
      next: res => {
        if (res?.success && Array.isArray(res.data)) {
          const names = res.data.map((b: any) => b.name);
          this.allBrands = Array.from(new Set(['All', 'Royal Canin', 'Pedigree', 'Whiskas', 'Drools', 'Sheba', 'Himalaya', 'Farmina N&D', ...names]));
        }
      }
    });
  }

  /**
   * Load featured / bestseller products for the Shop Hub view.
   */
  loadBestsellers(): void {
    this.isLoadingBestsellers = true;
    this.http.get<any>(`${environment.apiUrl}/products/bestsellers?limit=12`).subscribe({
      next: res => {
        this.isLoadingBestsellers = false;
        const items = Array.isArray(res?.data) ? res.data : (res?.data?.content || []);
        if (items.length > 0) {
          this.bestsellers = items.map((p: any) => this.mapToCard(p));
        } else {
          this.bestsellers = this.getFallbackCatalog().slice(0, 12);
        }
      },
      error: () => {
        this.isLoadingBestsellers = false;
        this.bestsellers = this.getFallbackCatalog().slice(0, 12);
      }
    });
  }

  setBestsellerFilter(filter: 'All' | 'Dog' | 'Cat' | 'Grooming'): void {
    this.bestsellerFilter = filter;
  }

  get filteredBestsellers(): ProductCardData[] {
    let list = this.bestsellers;
    if (this.bestsellerFilter === 'Dog') {
      list = list.filter(p => p.petType === 'Dog' || p.category?.toLowerCase().includes('dog'));
    } else if (this.bestsellerFilter === 'Cat') {
      list = list.filter(p => p.petType === 'Cat' || p.category?.toLowerCase().includes('cat'));
    } else if (this.bestsellerFilter === 'Grooming') {
      list = list.filter(p => p.category?.toLowerCase().includes('grooming') ||
        p.category?.toLowerCase().includes('hygiene')
      );
    }
    return list.slice(0, 4);
  }

  scrollToCategories(): void {
    if (typeof document !== 'undefined') {
      const el = document.getElementById('shop-categories');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  private sanitizeImageUrl(url?: string): string {
    return resolveProductImageUrl(url, 'assets/images/shop/cat-all.jpg');
  }

  loadHeroBanners(): void {
    this.isLoadingBanners = false;
    this.bannersError = false;
    this.heroSlides = [
      {
        id: 'static-main',
        kind: 'main',
        themeClass: 'slide-main',
        titleLine1: 'Happy pets,',
        titleLine2: 'happy life',
        subtitle: 'Food, toys, treats, and care essentials for every kind of companion.',
        imageUrl: 'assets/images/shop/hero-dog.jpg',
        mobileImageUrl: 'assets/images/shop/hero-dog-portrait.jpg',
        imageAlt: 'Happy dog with rope toy',
        primaryCtaLabel: 'Shop all',
        primaryAction: 'all',
        ctaDestination: '/shop?view=all',
        secondaryCtaText: 'Shop by species',
        secondaryCtaDestination: '#shop-categories'
      },
      {
        id: 'static-dogs',
        kind: 'promo',
        themeClass: 'promo-dogs',
        titleLine1: 'New arrivals',
        titleLine2: 'for dogs',
        subtitle: "Toys, treats & gear they'll love.",
        imageUrl: 'assets/images/shop/promo-dog.jpg',
        imageAlt: 'New arrivals for dogs',
        primaryCtaLabel: 'Shop Dogs',
        primaryAction: 'department',
        ctaDestination: '/shop?department=dog-food'
      },
      {
        id: 'static-cats',
        kind: 'promo',
        themeClass: 'promo-cats',
        titleLine1: 'Cozy picks',
        titleLine2: 'for cats',
        subtitle: 'Beds, treats & more for purr-fect days.',
        imageUrl: 'assets/images/shop/promo-cat.jpg',
        imageAlt: 'Cozy picks for cats',
        primaryCtaLabel: 'Shop Cats',
        primaryAction: 'department',
        ctaDestination: '/shop?department=cat-food'
      }
    ];
    this.activeHeroSlideIndex = 0;
  }

  loadWelcomeAndQuantityPromos(): void {
    if (this.authService.isAuthenticated()) {
      this.growthService.getWelcomeEligibility(0).subscribe({
        next: res => {
          if (res?.data?.eligible) {
            this.welcomeOffer = res.data;
          }
        }
      });
    } else {
      this.growthService.getPublicWelcomeOffer().subscribe({
        next: res => {
          if (res?.data?.isEnabled) {
            this.welcomeOffer = res.data;
          }
        }
      });
    }
    this.quantityDiscountTiers = [];
  }

  onHeroSlideAction(slide: HeroSlideItem): void {
    const dest = slide.ctaDestination;
    if (dest) {
      if (dest.startsWith('#')) {
        this.scrollToCategories();
        return;
      }
      if (dest.startsWith('/')) {
        this.router.navigateByUrl(dest);
        return;
      }
    }
    if (slide.primaryAction === 'all') {
      this.viewAllCatalog();
    } else if (slide.departmentId) {
      this.selectDepartment(slide.departmentId);
    }
  }

  onHeroCarouselScroll(event: Event): void {
    const el = event.target as HTMLElement | null;
    if (!el || el.clientWidth <= 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    this.activeHeroSlideIndex = Math.max(0, Math.min(idx, this.heroSlides.length - 1));
  }

  goToHeroSlide(index: number, container: HTMLElement): void {
    const clamped = Math.max(0, Math.min(index, this.heroSlides.length - 1));
    this.activeHeroSlideIndex = clamped;
    container.scrollTo({
      left: clamped * container.clientWidth,
      behavior: 'smooth' });
  }

  pauseHeroAutoScroll(): void {
    this.isHeroAutoScrollPaused = true;
  }

  resumeHeroAutoScroll(): void {
    this.isHeroAutoScrollPaused = false;
  }

  private startHeroAutoScroll(): void {
    if (typeof window === 'undefined' || this.heroSlides.length <= 1) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    this.stopHeroAutoScroll();
    this.heroAutoScrollTimer = setInterval(() => {
      if (this.isHeroAutoScrollPaused || this.isDepartmentSelected) return;
      const el = this.heroCarouselRef?.nativeElement;
      if (!el || el.clientWidth <= 0) return;

      const nextIndex = (this.activeHeroSlideIndex + 1) % this.heroSlides.length;
      this.goToHeroSlide(nextIndex, el);
    }, 4000);
  }

  private stopHeroAutoScroll(): void {
    if (this.heroAutoScrollTimer) {
      clearInterval(this.heroAutoScrollTimer);
      this.heroAutoScrollTimer = null;
    }
  }

  private realignHeroCarouselOnResize(): void {
    const el = this.heroCarouselRef?.nativeElement;
    if (!el || el.clientWidth <= 0) return;
    el.scrollTo({
      left: this.activeHeroSlideIndex * el.clientWidth,
      behavior: 'auto' });
  }

  onImageError(event: Event): void {
    const img = event.target as HTMLImageElement | null;
    if (img) {
      img.onerror = null;
      img.src = 'assets/images/shop/cat-all.jpg';
    }
  }

  /**
   * User selects one of the 6 curated department cards.
   * Navigates to dedicated department view or full catalog.
   */
  selectDepartment(deptId: string): void {
    if (deptId === 'all') {
      this.viewAllCatalog();
    } else {
      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { department: deptId },
        queryParamsHandling: '' });
    }
  }

  /**
   * Returns to the 4 cards Hub view.
   */
  backToDepartments(): void {
    this.isDepartmentSelected = false;
    this.activeDepartmentId = null;
    this.searchQuery = '';
    this.selectedBrand = 'All';
    this.inStockOnly = false;
    this.currentPage = 0;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {}
    });
  }

  /**
   * View full store catalog without department filter.
   */
  viewAllCatalog(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: 'all' }
    });
  }

  private mapCategoryToDepartment(cat: string): string {
    const lower = cat.toLowerCase();
    if (lower === 'dog-food' || lower === 'dogs' || lower.includes('dog food')) {
      return 'dog-food';
    } else if (lower === 'cat-food' || lower === 'cats' || lower.includes('cat food')) {
      return 'cat-food';
    } else if (lower.includes('grooming') || lower.includes('hygiene')) {
      return 'grooming';
    }
    return lower;
  }

  private updateDepartmentMetadata(): void {
    const card = this.departmentCards.find(d => d.id === this.activeDepartmentId);
    if (card) {
      this.activeDepartmentTitle = card.name;
      this.activeDepartmentIcon = card.icon;
      if (card.id === 'dog-food') {
        this.activeDepartmentSubtitle = 'Premium dry kibble, wet gravy pouches, puppy nutrition & treats in stock at our store.';
      } else if (card.id === 'dog-care') {
        this.activeDepartmentSubtitle = 'Shampoos, anti-tick care, grooming combs, hygiene pads, durable toys & health supplements.';
      } else if (card.id === 'cat-food') {
        this.activeDepartmentSubtitle = 'Kitten formulas, ocean fish wet pouches, adult crunchy kibble & delicious cat treats.';
      } else if (card.id === 'cat-care') {
        this.activeDepartmentSubtitle = 'Natural clumping wood litter, stain & odor neutralizers, scratchers & grooming brushes.';
      } else {
        this.activeDepartmentSubtitle = card.subtitle;
      }
    } else if (this.activeDepartmentId === 'all') {
      this.activeDepartmentTitle = 'Complete Store Catalog';
      this.activeDepartmentIcon = '';
      this.activeDepartmentSubtitle = 'Browsing all verified pet foods, grooming essentials & accessories in stock.';
    } else if (this.activeDepartmentId === 'grooming') {
      this.activeDepartmentTitle = 'Grooming & Hygiene';
      this.activeDepartmentIcon = '';
      this.activeDepartmentSubtitle = 'Herbal shampoos, tick treatments, de-shedding tools & sanitary pads.';
    } else {
      this.activeDepartmentTitle = this.activeOfferCategory || this.activeDepartmentId || 'Department Catalog';
      this.activeDepartmentIcon = '';
      this.activeDepartmentSubtitle = this.activeOfferCoupon && this.activeOfferCategory
        ? `Showing eligible ${this.activeOfferCategory} products for offer coupon ${this.activeOfferCoupon}.`
        : 'Verified products available for direct store dispatch in Thiruvananthapuram.';
    }
  }

  loadProducts(): void {
    this.isLoading = true;

    let url = `${environment.apiUrl}/products?page=${this.currentPage}&size=${this.pageSize}&sort=${this.sortBy}`;

    // Apply department constraints
    if (this.activeDepartmentId === 'dog-food') {
      url += `&petType=Dog&categorySlug=dog-food`;
    } else if (this.activeDepartmentId === 'cat-food') {
      url += `&petType=Cat&categorySlug=cat-food`;
    } else if (this.activeDepartmentId === 'dog-care') {
      url += `&petType=Dog`;
    } else if (this.activeDepartmentId === 'cat-care') {
      url += `&petType=Cat`;
    } else if (this.activeDepartmentId === 'grooming') {
      url += `&categorySlug=grooming`;
    } else if (this.activeDepartmentId && this.activeDepartmentId !== 'all') {
      url += `&categorySlug=${encodeURIComponent(this.activeDepartmentId)}`;
    }

    if (this.searchQuery.trim()) {
      url += `&query=${encodeURIComponent(this.searchQuery.trim())}`;
    }
    if (this.selectedBrand !== 'All') {
      const slug = this.selectedBrand.toLowerCase().replace(/[\s&]+/g, '-');
      url += `&brandSlug=${encodeURIComponent(slug)}`;
    }
    if (this.inStockOnly) {
      url += `&inStockOnly=true`;
    }

    this.http.get<{ success: boolean; data: { content: any[]; totalElements: number; totalPages: number; last: boolean } }>(url).subscribe({
      next: (res) => {
        const items = res?.data?.content || [];
        if (items.length > 0) {
          this.products = items.map(p => this.mapToCard(p));
          this.totalElements = res?.data?.totalElements ?? this.products.length;
          this.totalPages = res?.data?.totalPages ?? Math.ceil(this.totalElements / this.pageSize);
          this.populateAvailableBrands(this.products);
          this.similarProducts = [];
          this.isLoading = false;
        } else {
          // If backend returns empty, apply high-precision client fallback
          this.applyFallbackFilter();
        }
      },
      error: () => {
        this.applyFallbackFilter();
      }
    });
  }

  onFilterChange(): void {
    this.currentPage = 0;
    const queryParams: any = {};

    if (this.activeDepartmentId) {
      queryParams['department'] = this.activeDepartmentId;
    }
    if (this.searchQuery.trim()) {
      queryParams['query'] = this.searchQuery.trim();
    }
    if (this.selectedBrand !== 'All') {
      queryParams['brand'] = this.selectedBrand;
    }
    if (this.inStockOnly) {
      queryParams['inStock'] = 'true';
    }
    if (this.sortBy !== 'id,desc') {
      queryParams['sort'] = this.sortBy;
    }

    this.router.navigate([], {
      relativeTo: this.route,
      queryParams
    });

    this.loadProducts();
  }

  resetDepartmentFilters(): void {
    this.searchQuery = '';
    this.selectedBrand = 'All';
    this.inStockOnly = false;
    this.sortBy = 'id,desc';
    this.onFilterChange();
  }

  private populateAvailableBrands(items: ProductCardData[]): void {
    const brandsSet = new Set<string>();
    items.forEach(item => {
      if (item.brand) {
        brandsSet.add(item.brand);
      }
    });
    this.availableBrandsForDepartment = ['All', ...Array.from(brandsSet)];
  }

  private applyFallbackFilter(): void {
    let items = this.getFallbackCatalog();

    // 1. Department Filter
    if (this.activeDepartmentId === 'dog-food') {
      items = items.filter(p => p.petType === 'Dog' &&
        (p.category.toLowerCase().includes('food') ||
         p.name.toLowerCase().includes('food') ||
         p.name.toLowerCase().includes('kibble') ||
         p.name.toLowerCase().includes('rice') ||
         p.name.toLowerCase().includes('gravy'))
      );
    } else if (this.activeDepartmentId === 'dog-care') {
      items = items.filter(p => (p.petType === 'Dog' || p.petType === 'All Pets') &&
        (p.category === 'Grooming' || p.category === 'Hygiene' || p.category === 'Accessories' || p.category === 'Supplements') &&
        !p.name.toLowerCase().includes('cat')
      );
    } else if (this.activeDepartmentId === 'cat-food') {
      items = items.filter(p => p.petType === 'Cat' &&
        (p.category.toLowerCase().includes('food') ||
         p.name.toLowerCase().includes('food') ||
         p.name.toLowerCase().includes('gravy') ||
         p.name.toLowerCase().includes('pate') ||
         p.name.toLowerCase().includes('fish'))
      );
    } else if (this.activeDepartmentId === 'cat-care') {
      items = items.filter(p => (p.petType === 'Cat' || p.petType === 'All Pets') &&
        (p.category === 'Hygiene' || p.category === 'Grooming' || p.category === 'Accessories') &&
        !p.name.toLowerCase().includes('puppy') &&
        !p.name.toLowerCase().includes('dog')
      );
    } else if (this.activeDepartmentId === 'grooming') {
      items = items.filter(p => p.category === 'Grooming' || p.category === 'Hygiene');
    }

    // Populate available brands based on this department
    this.populateAvailableBrands(items);

    // 2. Search Query Filter
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.trim().toLowerCase();
      items = items.filter(p => p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    }

    // 3. Brand Filter
    if (this.selectedBrand !== 'All') {
      const b = this.selectedBrand.toLowerCase();
      items = items.filter(p => p.brand.toLowerCase() === b || p.brand.toLowerCase().includes(b));
    }

    // 4. In-Stock Filter
    if (this.inStockOnly) {
      items = items.filter(p => p.inStock);
    }

    // 5. Sort
    if (this.sortBy === 'basePrice,asc') {
      items.sort((a, b) => (a.discountedPrice ?? a.price) - (b.discountedPrice ?? b.price));
    } else if (this.sortBy === 'basePrice,desc') {
      items.sort((a, b) => (b.discountedPrice ?? b.price) - (a.discountedPrice ?? a.price));
    } else {
      items.sort((a, b) => b.id - a.id);
    }

    this.totalElements = items.length;
    this.totalPages = Math.ceil(this.totalElements / this.pageSize);

    // 6. Paginate
    const start = this.currentPage * this.pageSize;
    this.products = items.slice(start, start + this.pageSize);
    this.isLoading = false;

    if (this.products.length === 0 && this.searchQuery.trim()) {
      this.loadSimilarRecommendations();
    } else {
      this.similarProducts = [];
    }
  }

  loadSimilarRecommendations(): void {
    if (!this.searchQuery.trim()) {
      this.similarProducts = [];
      return;
    }
    this.isLoadingSimilar = true;
    const query = encodeURIComponent(this.searchQuery.trim());
    let url = `${environment.apiUrl}/products/recommendations/similar?query=${query}&limit=8`;
    if (this.activeDepartmentId === 'dog-food' || this.activeDepartmentId === 'dog-care') {
      url += `&petType=Dog`;
    } else if (this.activeDepartmentId === 'cat-food' || this.activeDepartmentId === 'cat-care') {
      url += `&petType=Cat`;
    }

    this.http.get<{ success: boolean; data: any[] }>(url).subscribe({
      next: res => {
        this.isLoadingSimilar = false;
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          this.similarProducts = res.data.map(p => this.mapToCard(p));
        } else {
          this.similarProducts = this.getFallbackSimilarProducts(this.searchQuery.trim());
        }
      },
      error: () => {
        this.isLoadingSimilar = false;
        this.similarProducts = this.getFallbackSimilarProducts(this.searchQuery.trim());
      }
    });
  }

  private getFallbackSimilarProducts(query: string): ProductCardData[] {
    const catalog = this.getFallbackCatalog();
    const q = query.toLowerCase();

    let petType: string | null = null;
    if (q.includes('dog') || q.includes('puppy') || q.includes('canine')) petType = 'Dog';
    else if (q.includes('cat') || q.includes('kitten') || q.includes('feline')) petType = 'Cat';

    let category: string | null = null;
    if (q.includes('food') || q.includes('kibble') || q.includes('gravy') || q.includes('biscuit')) category = 'Food';
    else if (q.includes('shampoo') || q.includes('groom') || q.includes('litter') || q.includes('soap')) category = 'Grooming';
    else if (q.includes('toy') || q.includes('chew') || q.includes('ball')) category = 'Accessories';

    let matches = catalog.filter(p => p.inStock);

    if (petType) {
      matches = matches.filter(p => p.petType === petType || p.petType === 'All Pets');
    }
    if (category) {
      const catMatches = matches.filter(p => p.category.toLowerCase().includes(category.toLowerCase()));
      if (catMatches.length > 0) {
        matches = catMatches;
      }
    }

    return matches.slice(0, 8);
  }

  // Page-based Pagination Controls
  goToPage(page: number): void {
    if (page >= 0 && page < this.totalPages && page !== this.currentPage) {
      this.currentPage = page;
      this.loadProducts();
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }

  nextPage(): void {
    if (this.currentPage < this.totalPages - 1) {
      this.goToPage(this.currentPage + 1);
    }
  }

  prevPage(): void {
    if (this.currentPage > 0) {
      this.goToPage(this.currentPage - 1);
    }
  }

  get pageNumbers(): number[] {
    const pages: number[] = [];
    const maxVisible = 5;
    let start = Math.max(0, this.currentPage - Math.floor(maxVisible / 2));
    let end = Math.min(this.totalPages - 1, start + maxVisible - 1);

    if (end - start + 1 < maxVisible) {
      start = Math.max(0, end - maxVisible + 1);
    }

    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  }

  private mapToCard(p: any): ProductCardData {
    const rawPet = (p.petType || '').toString().trim().toLowerCase();
    const normalizedPetType: 'Cat' | 'Dog' | 'All Pets' =
      rawPet === 'cat' ? 'Cat' : rawPet === 'dog' ? 'Dog' : 'All Pets';

    return {
      id: p.id,
      name: p.name,
      brand: p.brandName || 'Nova Petzlife',
      category: p.categoryName || 'Pet Supplies',
      petType: normalizedPetType,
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

  private getFallbackCatalog(): ProductCardData[] {
    return [];
  }
}
