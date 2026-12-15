import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, Subject } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class StorefrontGrowthService {
  private base = environment.apiUrl;
  private readonly OFFER_COUPON_KEY = 'nova_selected_offer_coupon';
  private readonly DISMISS_SESSION_KEY = 'nova_login_offer_dismissed_session';
  private dailyOfferDismissedSubject = new Subject<void>();
  private reopenDailyOfferSubject = new Subject<void>();
  private loginOfferTriggerSubject = new Subject<void>();
  private pendingLoginOffer = false;

  dailyOfferDismissed$ = this.dailyOfferDismissedSubject.asObservable();
  reopenDailyOffer$ = this.reopenDailyOfferSubject.asObservable();
  loginOfferTrigger$ = this.loginOfferTriggerSubject.asObservable();

  constructor(private http: HttpClient) {}

  notifyCustomerLoggedIn(): void {
    this.pendingLoginOffer = true;
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(this.DISMISS_SESSION_KEY);
      } catch {}
    }
    this.loginOfferTriggerSubject.next();
  }

  consumePendingLoginOffer(): boolean {
    const had = this.pendingLoginOffer;
    this.pendingLoginOffer = false;
    return had;
  }

  requestReopenDailyOffer(): void {
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(this.DISMISS_SESSION_KEY);
        for (let i = window.localStorage.length - 1; i >= 0; i--) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith('nova_offer_dismissed_')) {
            window.localStorage.removeItem(k);
          }
        }
      } catch {}
    }
    this.reopenDailyOfferSubject.next();
  }

  dismissDailyOffer(offer: any): void {
    if (typeof window === 'undefined' || !offer) return;
    const today = new Date().toISOString().slice(0, 10);
    try {
      window.sessionStorage.setItem(this.DISMISS_SESSION_KEY, '1');
      window.localStorage.setItem(this.buildOfferDismissKey(offer, today), '1');
      if (offer.couponCode) {
        window.localStorage.setItem(this.buildCodeDismissKey(offer.couponCode, today), '1');
      }
    } catch {}
    this.dailyOfferDismissedSubject.next();
  }

  dismissDailyOfferByCode(code: string): void {
    if (!code?.trim()) return;
    this.dismissDailyOffer({ couponCode: code.trim().toUpperCase() });
  }

  isDailyOfferDismissed(offer: any): boolean {
    if (typeof window === 'undefined' || !offer) return false;
    const today = new Date().toISOString().slice(0, 10);
    try {
      if (window.sessionStorage.getItem(this.DISMISS_SESSION_KEY) === '1') {
        return true;
      }
      if (window.localStorage.getItem(this.buildOfferDismissKey(offer, today)) === '1') {
        return true;
      }
      if (offer.couponCode && window.localStorage.getItem(this.buildCodeDismissKey(offer.couponCode, today)) === '1') {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  setOfferCoupon(code: string | null): void {
    if (typeof window === 'undefined') return;
    try {
      if (code && code.trim()) {
        window.sessionStorage.setItem(this.OFFER_COUPON_KEY, code.trim().toUpperCase());
      } else {
        window.sessionStorage.removeItem(this.OFFER_COUPON_KEY);
      }
    } catch {}
  }

  getOfferCoupon(): string | null {
    if (typeof window === 'undefined') return null;
    try {
      return window.sessionStorage.getItem(this.OFFER_COUPON_KEY);
    } catch {
      return null;
    }
  }

  private buildOfferDismissKey(offer: any, day: string): string {
    return `nova_offer_dismissed_${day}_${offer?.id || offer?.couponCode || 'active'}`;
  }

  private buildCodeDismissKey(code: string, day: string): string {
    return `nova_offer_dismissed_${day}_code_${code.trim().toUpperCase()}`;
  }

  getActiveDailyOffer(): Observable<any> {
    return this.http.get(`${this.base}/daily-offer/active`);
  }

  getActiveDailyOffers(): Observable<any> {
    return this.http.get(`${this.base}/daily-offers/active`);
  }

  getActiveCoupons(): Observable<any> {
    return this.http.get(`${this.base}/promotions/coupons/active`);
  }

  validateCoupon(code: string): Observable<any> {
    return this.http.post(`${this.base}/promotions/coupons/validate`, { code });
  }

  getPublicWelcomeOffer(): Observable<any> {
    return this.http.get(`${this.base}/welcome-offer/public`);
  }

  getWelcomeEligibility(subtotal: number): Observable<any> {
    return this.http.get(`${this.base}/customer/welcome-offer/eligibility?subtotal=${subtotal}`);
  }

  getCartPricingPreview(
    sessionToken?: string,
    couponCode?: string,
    paymentMethod: string = 'UPI',
    state: string = 'Kerala'
  ): Observable<any> {
    const params = new URLSearchParams();
    if (sessionToken) params.set('sessionToken', sessionToken);
    if (couponCode) params.set('couponCode', couponCode);
    params.set('paymentMethod', paymentMethod);
    if (state) params.set('state', state);
    return this.http.get(`${this.base}/cart/pricing-preview?${params.toString()}`);
  }

  getPaymentPricingPublic(): Observable<any> {
    return this.http.get(`${this.base}/payment-pricing/public`);
  }
}
