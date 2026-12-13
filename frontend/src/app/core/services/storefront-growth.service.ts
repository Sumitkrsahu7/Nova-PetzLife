import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, Subject } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class StorefrontGrowthService {
  private base = environment.apiUrl;
  private dailyOfferDismissedSubject = new Subject<void>();
  private reopenDailyOfferSubject = new Subject<void>();
  dailyOfferDismissed$ = this.dailyOfferDismissedSubject.asObservable();
  reopenDailyOffer$ = this.reopenDailyOfferSubject.asObservable();

  constructor(private http: HttpClient) {}

  requestReopenDailyOffer(): void {
    if (typeof window !== 'undefined') {
      try {
        for (let i = window.localStorage.length - 1; i >= 0; i--) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith('nova_offer_dog_dismissed_')) {
            window.localStorage.removeItem(k);
          }
        }
      } catch {
        // Ignore storage errors
      }
    }
    this.reopenDailyOfferSubject.next();
  }

  dismissDailyOffer(offer: any): void {
    if (typeof window === 'undefined' || !offer) return;
    try {
      window.localStorage.setItem(this.buildOfferDismissKey(offer), '1');
      if (offer.couponCode) {
        window.localStorage.setItem(this.buildCodeDismissKey(offer.couponCode), '1');
      }
    } catch {
      // Ignore storage quota errors
    }
    this.dailyOfferDismissedSubject.next();
  }

  dismissDailyOfferByCode(code: string): void {
    if (typeof window === 'undefined' || !code?.trim()) return;
    try {
      window.localStorage.setItem(this.buildCodeDismissKey(code), '1');
    } catch {
      // Ignore storage quota errors
    }
    this.dailyOfferDismissedSubject.next();
  }

  isDailyOfferDismissed(offer: any): boolean {
    if (typeof window === 'undefined' || !offer) return false;
    try {
      if (window.localStorage.getItem(this.buildOfferDismissKey(offer)) === '1') {
        return true;
      }
      if (offer.couponCode && window.localStorage.getItem(this.buildCodeDismissKey(offer.couponCode)) === '1') {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  private buildOfferDismissKey(offer: any): string {
    return `nova_offer_dog_dismissed_${offer?.id || offer?.couponCode || offer?.title || 'active'}`;
  }

  private buildCodeDismissKey(code: string): string {
    return `nova_offer_dog_dismissed_code_${code.trim().toUpperCase()}`;
  }

  getActiveBanners(): Observable<any> {
    return this.http.get(`${this.base}/banners`);
  }

  getActiveDailyOffer(): Observable<any> {
    return this.http.get(`${this.base}/daily-offer/active`);
  }

  getActiveQuantityDiscounts(): Observable<any> {
    return this.http.get(`${this.base}/discounts/quantity/active`);
  }

  getPublicWelcomeOffer(): Observable<any> {
    return this.http.get(`${this.base}/welcome-offer/public`);
  }

  getWelcomeEligibility(subtotal: number): Observable<any> {
    return this.http.get(`${this.base}/customer/welcome-offer/eligibility?subtotal=${subtotal}`);
  }

  getCartPricingPreview(sessionToken?: string, couponCode?: string, paymentMethod: string = 'UPI'): Observable<any> {
    const params = new URLSearchParams();
    if (sessionToken) params.set('sessionToken', sessionToken);
    if (couponCode) params.set('couponCode', couponCode);
    params.set('paymentMethod', paymentMethod);
    return this.http.get(`${this.base}/cart/pricing-preview?${params.toString()}`);
  }

  getPaymentPricingPublic(): Observable<any> {
    return this.http.get(`${this.base}/payment-pricing/public`);
  }

  getMyMarketingConsent(): Observable<any> {
    return this.http.get(`${this.base}/customer/marketing/consent`);
  }

  updateMarketingConsent(payload: { whatsappOptIn?: boolean; whatsappPhone?: string; pushOptIn?: boolean; source?: string }): Observable<any> {
    return this.http.put(`${this.base}/customer/marketing/consent`, payload);
  }

  withdrawWhatsAppConsent(): Observable<any> {
    return this.http.post(`${this.base}/customer/marketing/whatsapp/withdraw`, {});
  }

  registerPushSubscription(payload: { endpoint: string; p256dhKey?: string; authKey?: string; userAgent?: string }): Observable<any> {
    return this.http.post(`${this.base}/customer/marketing/push-subscribe`, payload);
  }

  disablePushNotifications(): Observable<any> {
    return this.http.post(`${this.base}/customer/marketing/push/disable`, {});
  }
}
