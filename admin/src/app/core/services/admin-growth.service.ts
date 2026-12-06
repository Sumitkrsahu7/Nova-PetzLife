import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class AdminGrowthService {
  private base = environment.apiUrl;

  constructor(private http: HttpClient) {}

  // --- Welcome Offer ---
  getWelcomeOffer(): Observable<any> {
    return this.http.get(`${this.base}/admin/welcome-offer`);
  }

  updateWelcomeOffer(payload: any): Observable<any> {
    return this.http.put(`${this.base}/admin/welcome-offer`, payload);
  }

  getWelcomeOfferStats(): Observable<any> {
    return this.http.get(`${this.base}/admin/welcome-offer/stats`);
  }

  // --- Daily Offers ---
  getDailyOffers(): Observable<any> {
    return this.http.get(`${this.base}/admin/daily-offers`);
  }

  createDailyOffer(payload: any): Observable<any> {
    return this.http.post(`${this.base}/admin/daily-offers`, payload);
  }

  updateDailyOffer(id: number, payload: any): Observable<any> {
    return this.http.put(`${this.base}/admin/daily-offers/${id}`, payload);
  }

  toggleDailyOffer(id: number): Observable<any> {
    return this.http.patch(`${this.base}/admin/daily-offers/${id}/toggle`, {});
  }

  deleteDailyOffer(id: number): Observable<any> {
    return this.http.delete(`${this.base}/admin/daily-offers/${id}`);
  }

  // --- Marketing Segmentation & Campaigns ---
  getSegments(petType?: string, dietaryPreference?: string, whatsappOnly = false, pushOnly = false): Observable<any> {
    let params = new HttpParams()
      .set('whatsappOnly', String(whatsappOnly))
      .set('pushOnly', String(pushOnly));
    if (petType) params = params.set('petType', petType);
    if (dietaryPreference) params = params.set('dietaryPreference', dietaryPreference);
    return this.http.get(`${this.base}/admin/marketing/segments`, { params });
  }

  getCampaigns(): Observable<any> {
    return this.http.get(`${this.base}/admin/marketing/campaigns`);
  }

  sendCampaign(payload: any): Observable<any> {
    return this.http.post(`${this.base}/admin/marketing/campaigns/send`, payload);
  }

  cleanupExpiredPush(): Observable<any> {
    return this.http.delete(`${this.base}/admin/marketing/push/cleanup`);
  }

  // --- Quantity Discounts ---
  getQuantityDiscounts(): Observable<any> {
    return this.http.get(`${this.base}/admin/quantity-discounts`);
  }

  createQuantityDiscount(payload: any): Observable<any> {
    return this.http.post(`${this.base}/admin/quantity-discounts`, payload);
  }

  updateQuantityDiscount(id: number, payload: any): Observable<any> {
    return this.http.put(`${this.base}/admin/quantity-discounts/${id}`, payload);
  }

  toggleQuantityDiscount(id: number): Observable<any> {
    return this.http.patch(`${this.base}/admin/quantity-discounts/${id}/toggle`, {});
  }

  deleteQuantityDiscount(id: number): Observable<any> {
    return this.http.delete(`${this.base}/admin/quantity-discounts/${id}`);
  }

  // --- Payment Pricing (COD vs UPI) ---
  getPaymentPricing(): Observable<any> {
    return this.http.get(`${this.base}/admin/payment-pricing`);
  }

  updatePaymentPricing(payload: any): Observable<any> {
    return this.http.put(`${this.base}/admin/payment-pricing`, payload);
  }

  previewPaymentPricing(amount: number): Observable<any> {
    return this.http.get(`${this.base}/payment-pricing/preview?amount=${amount}`);
  }

  // --- Hero Banners ---
  getBanners(): Observable<any> {
    return this.http.get(`${this.base}/admin/banners`);
  }

  createBanner(payload: any): Observable<any> {
    return this.http.post(`${this.base}/admin/banners`, payload);
  }

  updateBanner(id: number, payload: any): Observable<any> {
    return this.http.put(`${this.base}/admin/banners/${id}`, payload);
  }

  toggleBanner(id: number): Observable<any> {
    return this.http.patch(`${this.base}/admin/banners/${id}/toggle`, {});
  }

  reorderBanners(orderedIds: number[]): Observable<any> {
    return this.http.put(`${this.base}/admin/banners/reorder`, orderedIds);
  }

  deleteBanner(id: number): Observable<any> {
    return this.http.delete(`${this.base}/admin/banners/${id}`);
  }
}
