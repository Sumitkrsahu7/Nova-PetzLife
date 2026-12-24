import { Component, Input, Output, EventEmitter, OnInit, OnDestroy, HostListener, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
import { CartService } from '../../core/services/cart.service';
import { AuthService } from '../../core/services/auth.service';
import { StorefrontGrowthService } from '../../core/services/storefront-growth.service';
import { environment } from '../../../environments/environment';
import { resolveProductImageUrl } from '../../core/utils/image-url.util';

export interface ProductSuggestion {
  id: number;
  name: string;
  slug: string;
  brandName?: string;
  categoryName?: string;
  price?: number;
  imageUrl?: string;
  sku?: string;
}

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './header.component.html',
  styleUrls: ['./header.component.scss']
})
export class HeaderComponent implements OnInit, OnDestroy {
  @Input() cartCount: number = 0;
  @Output() searchSubmitted = new EventEmitter<string>();

  searchQuery: string = '';
  suggestions: ProductSuggestion[] = [];
  showSuggestions: boolean = false;
  isSearching: boolean = false;
  selectedSuggestionIndex: number = -1;

  isMobileMenuOpen: boolean = false;
  isHelpDropdownOpen: boolean = false;
  showLogoutConfirm: boolean = false;
  hasActiveDailyOffer: boolean = false;

  private searchSubject = new Subject<string>();
  private searchSub?: Subscription;

  constructor(
    private cartService: CartService,
    public authService: AuthService,
    private growthService: StorefrontGrowthService,
    private router: Router,
    private http: HttpClient,
    private elementRef: ElementRef
  ) {}

  ngOnInit(): void {
    this.growthService.getActiveDailyOffer().subscribe({
      next: res => {
        this.hasActiveDailyOffer = !!res?.data;
      },
      error: () => {
        this.hasActiveDailyOffer = false;
      }
    });
    this.cartService.cart$.subscribe(cart => {
      if (cart) {
        this.cartCount = cart.totalItems;
      }
    });

    // Debounced autocomplete search (300ms)
    this.searchSub = this.searchSubject.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(query => {
        if (!query || query.trim().length < 2) {
          this.suggestions = [];
          this.showSuggestions = false;
          this.isSearching = false;
          return [];
        }
        this.isSearching = true;
        return this.http.get<any>(`${environment.apiUrl}/products/suggestions?query=${encodeURIComponent(query.trim())}`);
      })
    ).subscribe({
      next: (res) => {
        this.isSearching = false;
        const rawList = res?.success && Array.isArray(res.data)
          ? res.data
          : (Array.isArray(res) ? res : null);
        if (rawList) {
          this.suggestions = rawList.map((item: ProductSuggestion) => ({
            ...item,
            imageUrl: resolveProductImageUrl(item.imageUrl),
          }));
          this.showSuggestions = this.suggestions.length > 0;
          this.selectedSuggestionIndex = -1;
        } else {
          this.suggestions = [];
          this.showSuggestions = false;
        }
      },
      error: () => {
        this.isSearching = false;
        this.suggestions = [];
        this.showSuggestions = false;
      }
    });
  }

  ngOnDestroy(): void {
    if (this.searchSub) {
      this.searchSub.unsubscribe();
    }
  }

  onSearchInput(): void {
    if (!this.searchQuery || this.searchQuery.trim().length < 2) {
      this.suggestions = [];
      this.showSuggestions = false;
    } else {
      this.searchSubject.next(this.searchQuery);
    }
  }

  clearSearch(): void {
    this.searchQuery = '';
    this.suggestions = [];
    this.showSuggestions = false;
    this.selectedSuggestionIndex = -1;
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (this.showSuggestions && this.selectedSuggestionIndex >= 0 && this.selectedSuggestionIndex < this.suggestions.length) {
        this.selectSuggestion(this.suggestions[this.selectedSuggestionIndex]);
      } else {
        this.onSearch(event);
      }
      return;
    }

    if (!this.showSuggestions || this.suggestions.length === 0) {
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.selectedSuggestionIndex = (this.selectedSuggestionIndex + 1) % this.suggestions.length;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.selectedSuggestionIndex = this.selectedSuggestionIndex <= 0
        ? this.suggestions.length - 1
        : this.selectedSuggestionIndex - 1;
    } else if (event.key === 'Escape') {
      this.showSuggestions = false;
    }
  }

  selectSuggestion(item: ProductSuggestion): void {
    this.showSuggestions = false;
    this.searchQuery = item.name;
    const target = item.slug || item.id;
    this.router.navigate(['/products', target]);
  }

  toggleMobileMenu(): void {
    this.isMobileMenuOpen = !this.isMobileMenuOpen;
  }

  closeMobileMenu(): void {
    this.isMobileMenuOpen = false;
    this.isHelpDropdownOpen = false;
    this.showSuggestions = false;
  }

  toggleHelpDropdown(event?: Event): void {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.isHelpDropdownOpen = !this.isHelpDropdownOpen;
  }

  closeHelpDropdown(): void {
    this.isHelpDropdownOpen = false;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;

    // If mobile menu is open, clicking anywhere outside the menu or hamburger button collapses it
    if (this.isMobileMenuOpen && target) {
      const clickedHamburger = target.closest('.hamburger-btn');
      const clickedNav = target.closest('.main-nav');
      if (!clickedHamburger && !clickedNav) {
        this.closeMobileMenu();
      }
    }

    if (target) {
      const clickedInside = this.elementRef.nativeElement.contains(target);
      if (!clickedInside) {
        this.isHelpDropdownOpen = false;
        this.showSuggestions = false;
      }
    }
  }

  @HostListener('document:keydown.escape')
  onEscapePress(): void {
    this.isHelpDropdownOpen = false;
    this.isMobileMenuOpen = false;
    this.showLogoutConfirm = false;
    this.showSuggestions = false;
  }

  requestLogout(): void {
    this.showLogoutConfirm = true;
  }

  cancelLogout(): void {
    this.showLogoutConfirm = false;
  }

  confirmLogout(): void {
    this.showLogoutConfirm = false;
    this.authService.logout();
    this.closeMobileMenu();
    this.router.navigate(['/login']);
  }

  logout(): void {
    this.requestLogout();
  }

  onSearch(event?: Event): void {
    if (event) {
      event.preventDefault();
    }
    const query = this.searchQuery?.trim();
    if (query) {
      this.showSuggestions = false;
      this.closeMobileMenu();

      // Dismiss mobile virtual keyboard
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      this.searchSubmitted.emit(query);
      this.router.navigate(['/shop'], { queryParams: { query } });
    }
  }

  reopenDailyOffer(): void {
    this.growthService.requestReopenDailyOffer();
    this.closeMobileMenu();
  }
}
