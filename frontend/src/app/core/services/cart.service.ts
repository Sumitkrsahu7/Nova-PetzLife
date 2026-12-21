import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { BehaviorSubject, Observable, Subject, tap, catchError, of, switchMap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

export interface CartItem {
  id: number;
  productId: number;
  productName: string;
  productSlug: string;
  brandName: string;
  variantId?: number;
  variantName?: string;
  primaryImageUrl?: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  availableStock?: number;
  inStock?: boolean;
  lowStock?: boolean;
  canFulfillRequestedQty?: boolean;
  returnAllowed: boolean;
  returnWindowDays: number;
}

export interface Cart {
  id: number;
  sessionToken: string;
  items: CartItem[];
  totalItems: number;
  subtotal: number;
  currency: string;
}

@Injectable({
  providedIn: 'root'
})
export class CartService {
  private apiUrl = `${environment.apiUrl}/cart`;
  private cartSubject = new BehaviorSubject<Cart | null>(null);
  public cart$ = this.cartSubject.asObservable();

  private cartErrorSubject = new BehaviorSubject<string | null>(null);
  public cartError$ = this.cartErrorSubject.asObservable();

  private itemAddedSubject = new Subject<{ productName: string; quantity: number; totalItems: number }>();
  public itemAdded$ = this.itemAddedSubject.asObservable();

  /**
   * Serialized per-item quantity update queue to prevent out-of-order PUT responses
   * from overwriting newer rapid increment/decrement clicks.
   */
  private pendingItemQty = new Map<number, number>();
  private inFlightItems = new Set<number>();
  private tempItemPendingQty = new Map<string, number>();
  private inFlightAddKeys = new Set<string>();
  private mutationEpoch = 0;

  private sessionTokenKey = 'nova_petzlife_session_token';
  private localCartStorageKey = 'nova_petzlife_local_cart_data';

  constructor(private http: HttpClient, private authService: AuthService) {
    this.initSessionToken();
    const cached = this.loadLocalCartFromStorage();
    if (cached) {
      this.cartSubject.next(cached);
    }
    this.loadCart().subscribe();

    this.authService.loggedOut$.subscribe(() => {
      this.resetGuestSessionOnLogout();
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (ev: StorageEvent) => {
        if (ev.key === this.localCartStorageKey) {
          const synced = this.loadLocalCartFromStorage();
          this.cartSubject.next(synced);
        }
      });
    }
  }

  private itemKey(productId: number, variantId?: number | null): string {
    return `${productId}:${variantId ?? 'base'}`;
  }

  private resetGuestSessionOnLogout(): void {
    this.mutationEpoch++;
    this.pendingItemQty.clear();
    this.inFlightItems.clear();
    this.tempItemPendingQty.clear();
    this.inFlightAddKeys.clear();
    try {
      localStorage.removeItem(this.localCartStorageKey);
      const freshToken = 'npz_guest_' + Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
      localStorage.setItem(this.sessionTokenKey, freshToken);
    } catch {}
    this.cartSubject.next(null);
  }

  public getSessionToken(): string {
    let token = localStorage.getItem(this.sessionTokenKey);
    if (!token) {
      token = 'npz_guest_' + Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
      localStorage.setItem(this.sessionTokenKey, token);
    }
    return token;
  }

  private initSessionToken(): void {
    this.getSessionToken();
  }

  private loadLocalCartFromStorage(): Cart | null {
    try {
      const data = localStorage.getItem(this.localCartStorageKey);
      if (data) {
        return JSON.parse(data);
      }
    } catch {
      // Ignore JSON parse errors
    }
    return null;
  }

  private saveLocalCart(cart: Cart | null): void {
    try {
      if (cart) {
        localStorage.setItem(this.localCartStorageKey, JSON.stringify(cart));
      } else {
        localStorage.removeItem(this.localCartStorageKey);
      }
    } catch {
      // Ignore storage errors
    }
  }

  private getHeaders(): HttpHeaders {
    return new HttpHeaders({
      'X-Session-Token': this.getSessionToken()
    });
  }

  public loadCart(): Observable<any> {
    const epochAtStart = this.mutationEpoch;
    return this.http.get<{ success: boolean; data: Cart }>(this.apiUrl, { headers: this.getHeaders() })
      .pipe(
        tap(res => {
          if (res?.success && res.data) {
            // Discard stale GET response if a cart mutation occurred while GET was in flight
            if (this.mutationEpoch !== epochAtStart && this.cartSubject.value !== null) {
              return;
            }
            this.applyServerCartSafely(res.data);
          }
        }),
        catchError(() => {
          const cached = this.loadLocalCartFromStorage();
          if (cached && !this.cartSubject.value) {
            this.cartSubject.next(cached);
          }
          return of({ success: true, data: this.cartSubject.value });
        })
      );
  }

  private applyLocalAddItem(productId: number, variantId?: number, quantity: number = 1, details?: Partial<CartItem>): Cart {
    let current = this.cartSubject.value || this.loadLocalCartFromStorage();
    if (!current) {
      current = {
        id: Date.now(),
        sessionToken: this.getSessionToken(),
        items: [],
        totalItems: 0,
        subtotal: 0,
        currency: 'INR'
      };
    }

    const items = [...current.items];
    const targetVar = variantId ?? null;
    const existingIndex = items.findIndex(i =>
      i.productId === productId && (i.variantId ?? null) === targetVar
    );

    const unitPrice = details?.unitPrice ?? (existingIndex >= 0 ? items[existingIndex].unitPrice : 0);

    if (existingIndex >= 0) {
      const existing = items[existingIndex];
      const maxStock = typeof details?.availableStock === 'number'
        ? details.availableStock
        : existing.availableStock;
      const rawNewQty = existing.quantity + quantity;
      const newQty = typeof maxStock === 'number' && maxStock >= 0
        ? Math.min(rawNewQty, maxStock)
        : rawNewQty;
      items[existingIndex] = {
        ...existing,
        availableStock: typeof maxStock === 'number' ? maxStock : existing.availableStock,
        quantity: newQty,
        totalPrice: newQty * existing.unitPrice
      };
    } else {
      const maxStock = typeof details?.availableStock === 'number' ? details.availableStock : undefined;
      const clampedQty = maxStock !== undefined && maxStock >= 0 ? Math.min(quantity, maxStock) : quantity;
      if (clampedQty <= 0) {
        return current;
      }
      const newItem: CartItem = {
        id: -(Date.now() + Math.floor(Math.random() * 1000)),
        productId,
        variantId,
        productName: details?.productName || `Product #${productId}`,
        productSlug: details?.productSlug || '',
        brandName: details?.brandName || 'Nova Petzlife',
        variantName: details?.variantName,
        primaryImageUrl: details?.primaryImageUrl || 'https://images.unsplash.com/photo-1583337130417-3346a1be7dee?w=150&auto=format&fit=crop&q=80',
        quantity: clampedQty,
        unitPrice,
        totalPrice: unitPrice * clampedQty,
        inStock: details?.inStock ?? true,
        returnAllowed: details?.returnAllowed ?? true,
        returnWindowDays: details?.returnWindowDays || 7
      };
      items.push(newItem);
    }

    const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = items.reduce((sum, item) => sum + item.totalPrice, 0);

    const updatedCart: Cart = {
      ...current,
      items,
      totalItems,
      subtotal
    };

    this.saveLocalCart(updatedCart);
    this.cartSubject.next(updatedCart);
    return updatedCart;
  }

  public clearCartError(): void {
    this.cartErrorSubject.next(null);
  }

  private applyServerCartSafely(serverCart: Cart): void {
    const current = this.cartSubject.value;
    if (!current || (this.pendingItemQty.size === 0 && this.inFlightItems.size === 0)) {
      this.saveLocalCart(serverCart);
      this.cartSubject.next(serverCart);
      return;
    }

    // Preserve optimistic state for any item currently queued or in-flight
    const activeIds = new Set<number>([
      ...this.pendingItemQty.keys(),
      ...this.inFlightItems.values()
    ]);

    const mergedItems = serverCart.items.map(serverItem => {
      if (activeIds.has(serverItem.id)) {
        const localItem = current.items.find(i => i.id === serverItem.id);
        if (localItem) {
          return localItem;
        }
      }
      return serverItem;
    });

    const totalItems = mergedItems.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = mergedItems.reduce((sum, item) => sum + item.totalPrice, 0);
    const merged: Cart = { ...serverCart, items: mergedItems, totalItems, subtotal };
    this.saveLocalCart(merged);
    this.cartSubject.next(merged);
  }

  public addItem(productId: number, variantId?: number, quantity: number = 1, details?: Partial<CartItem>): Observable<any> {
    this.cartErrorSubject.next(null);
    this.mutationEpoch++;
    const prevCart = this.cartSubject.value || this.loadLocalCartFromStorage();
    const targetVar = variantId ?? null;
    const existingItem = prevCart?.items.find(i =>
      i.productId === productId && (i.variantId ?? null) === targetVar
    );
    const maxStock = typeof details?.availableStock === 'number'
      ? details.availableStock
      : existingItem?.availableStock;

    if (typeof maxStock === 'number') {
      if (maxStock <= 0) {
        const msg = 'Out of Stock';
        this.cartErrorSubject.next(msg);
        return of({ success: false, message: msg, data: prevCart });
      }
      const existingQty = existingItem?.quantity || 0;
      if (existingQty + quantity > maxStock) {
        const msg = 'Maximum available stock reached.';
        this.cartErrorSubject.next(msg);
        return of({ success: false, message: msg, data: prevCart });
      }
    }

    const addKey = this.itemKey(productId, targetVar);
    this.inFlightAddKeys.add(addKey);

    // Immediately show optimistic state while persisting to backend
    this.applyLocalAddItem(productId, variantId, quantity, details);

    const body = {
      productId,
      variantId: targetVar,
      quantity,
      sessionToken: this.getSessionToken()
    };

    return this.http.post<{ success: boolean; data: Cart }>(`${this.apiUrl}/items`, body, { headers: this.getHeaders() })
      .pipe(
        tap(res => {
          this.inFlightAddKeys.delete(addKey);
          if (res?.success && res.data) {
            this.applyServerCartSafely(res.data);
            const pendingQty = this.tempItemPendingQty.get(addKey);
            if (pendingQty !== undefined) {
              this.tempItemPendingQty.delete(addKey);
              const serverLine = res.data.items.find(
                i => i.productId === productId && (i.variantId ?? null) === targetVar
              );
              if (serverLine && serverLine.quantity !== pendingQty) {
                this.updateQuantity(serverLine.id, pendingQty).subscribe();
              }
            }
            this.itemAddedSubject.next({
              productName: details?.productName || 'Product',
              quantity,
              totalItems: res.data.totalItems
            });
          } else {
            this.saveLocalCart(prevCart || null);
            this.cartSubject.next(prevCart || null);
          }
        }),
        catchError((err) => {
          this.inFlightAddKeys.delete(addKey);
          this.tempItemPendingQty.delete(addKey);
          const msg = err?.error?.message || err?.error?.error || 'Unable to add item to cart. Please try again.';
          this.cartErrorSubject.next(msg);
          // Revert optimistic state so cart never lies and silently disappears later
          this.saveLocalCart(prevCart || null);
          this.cartSubject.next(prevCart || null);
          return of({ success: false, message: msg, data: prevCart || null });
        })
      );
  }

  public updateQuantity(itemId: number, quantity: number): Observable<any> {
    this.cartErrorSubject.next(null);
    this.mutationEpoch++;
    const current = this.cartSubject.value;
    let targetQty = quantity;
    let targetItem: CartItem | undefined;

    if (current) {
      let items = [...current.items];
      const idx = items.findIndex(i => i.id === itemId);
      targetItem = idx >= 0 ? items[idx] : undefined;
      if (idx >= 0 && targetQty > 0) {
        const maxStock = items[idx].availableStock;
        if (typeof maxStock === 'number' && maxStock >= 0 && targetQty > maxStock) {
          targetQty = maxStock;
          this.cartErrorSubject.next('Maximum available stock reached.');
        }
      }

      if (targetQty <= 0) {
        items = items.filter(i => i.id !== itemId);
      } else if (idx >= 0) {
        items[idx] = {
          ...items[idx],
          quantity: targetQty,
          totalPrice: items[idx].unitPrice * targetQty
        };
      }
      const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
      const subtotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
      const updated: Cart = { ...current, items, totalItems, subtotal };
      this.saveLocalCart(updated);
      this.cartSubject.next(updated);
    }

    // If this item still has a temporary negative ID from an in-flight addItem, defer until server ID arrives
    if (itemId < 0 && targetItem) {
      this.tempItemPendingQty.set(this.itemKey(targetItem.productId, targetItem.variantId), targetQty);
      return of({ success: true, data: this.cartSubject.value });
    }

    // Enqueue desired final quantity for this item
    this.pendingItemQty.set(itemId, targetQty);

    // If an HTTP request for this item is already in flight, coalesce into its next flush
    if (this.inFlightItems.has(itemId)) {
      return of({ success: true, data: this.cartSubject.value });
    }

    this.inFlightItems.add(itemId);
    return this.flushItemQuantity(itemId);
  }

  private flushItemQuantity(itemId: number): Observable<any> {
    const nextQty = this.pendingItemQty.get(itemId);
    if (nextQty === undefined) {
      this.inFlightItems.delete(itemId);
      return of({ success: true, data: this.cartSubject.value });
    }
    this.pendingItemQty.delete(itemId);

    const request$: Observable<{ success: boolean; data: Cart }> = nextQty <= 0
      ? this.http.delete<{ success: boolean; data: Cart }>(`${this.apiUrl}/items/${itemId}`, { headers: this.getHeaders() })
      : this.http.put<{ success: boolean; data: Cart }>(`${this.apiUrl}/items/${itemId}`, { quantity: nextQty }, { headers: this.getHeaders() });

    return request$.pipe(
      switchMap(res => {
        if (this.pendingItemQty.has(itemId)) {
          // Newer clicks arrived while this request was in flight; discard stale snapshot & send latest
          return this.flushItemQuantity(itemId);
        }
        this.inFlightItems.delete(itemId);
        if (res?.success && res.data) {
          this.applyServerCartSafely(res.data);
        }
        return of(res);
      }),
      catchError((err) => {
        if (this.pendingItemQty.has(itemId)) {
          return this.flushItemQuantity(itemId);
        }
        this.inFlightItems.delete(itemId);
        const msg = err?.error?.message || err?.error?.error || 'Unable to update cart quantity';
        this.cartErrorSubject.next(msg);
        if (err?.status >= 400 && err?.status < 500) {
          this.loadCart().subscribe();
          return of({ success: false, message: msg, data: this.cartSubject.value });
        }
        return of({ success: true, data: this.cartSubject.value });
      })
    );
  }

  public removeItem(itemId: number): Observable<any> {
    this.mutationEpoch++;
    this.pendingItemQty.delete(itemId);
    const prevCart = this.cartSubject.value;
    const targetItem = prevCart?.items.find(i => i.id === itemId);
    if (prevCart) {
      const items = prevCart.items.filter(i => i.id !== itemId);
      const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
      const subtotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
      const updated: Cart = { ...prevCart, items, totalItems, subtotal };
      this.saveLocalCart(updated);
      this.cartSubject.next(updated);
    }

    if (itemId < 0 && targetItem) {
      this.tempItemPendingQty.set(this.itemKey(targetItem.productId, targetItem.variantId), 0);
      return of({ success: true, data: this.cartSubject.value });
    }

    return this.http.delete<{ success: boolean; data: Cart }>(`${this.apiUrl}/items/${itemId}`, { headers: this.getHeaders() })
      .pipe(
        tap(res => {
          if (res?.success && res.data) {
            this.applyServerCartSafely(res.data);
          }
        }),
        catchError((err) => {
          const msg = err?.error?.message || 'Unable to remove item from cart. Please try again.';
          this.cartErrorSubject.next(msg);
          this.saveLocalCart(prevCart || null);
          this.cartSubject.next(prevCart || null);
          return of({ success: false, message: msg, data: prevCart || null });
        })
      );
  }

  public clearCart(): Observable<any> {
    this.mutationEpoch++;
    const current = this.cartSubject.value;
    const cleared: Cart = current ? { ...current, items: [], totalItems: 0, subtotal: 0 } : {
      id: Date.now(),
      sessionToken: this.getSessionToken(),
      items: [],
      totalItems: 0,
      subtotal: 0,
      currency: 'INR'
    };
    this.saveLocalCart(cleared);
    this.cartSubject.next(cleared);

    return this.http.delete<{ success: boolean }>(`${this.apiUrl}/clear`, { headers: this.getHeaders() })
      .pipe(
        catchError((err) => {
          const msg = err?.error?.message || 'Unable to clear cart on server';
          this.cartErrorSubject.next(msg);
          this.saveLocalCart(current || null);
          this.cartSubject.next(current || null);
          return of({ success: false, message: msg });
        })
      );
  }

  public mergeCartOnLogin(): Observable<any> {
    this.mutationEpoch++;
    const token = this.getSessionToken();
    const localCart = this.cartSubject.value || this.loadLocalCartFromStorage();
    const fallbackItems = (localCart?.items || []).map(i => ({
      productId: i.productId,
      variantId: i.variantId ?? null,
      quantity: i.quantity
    }));

    return this.http.post<{ success: boolean; data: Cart }>(
      `${this.apiUrl}/merge`,
      { sessionToken: token, items: fallbackItems },
      { headers: this.getHeaders() }
    ).pipe(
      tap(res => {
        if (res?.success && res.data) {
          this.saveLocalCart(res.data);
          this.cartSubject.next(res.data);
        }
      }),
      catchError((err) => {
        // Preserve guest cart data if synchronization fails; do NOT overwrite with empty server cart
        return throwError(() => err);
      })
    );
  }

  public getCurrentCart(): Cart | null {
    return this.cartSubject.value;
  }
}
