import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface AdminNotificationItem {
  id: number;
  alertType: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  productId: number;
  variantId?: number | null;
  batchId?: number | null;
  inventoryId?: number | null;
  title: string;
  message: string;
  expiryDate?: string | null;
  affectedQuantity: number;
  thresholdDays?: number | null;
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';
  isRead: boolean;
  readAt?: string | null;
  acknowledgedAt?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

@Injectable({
  providedIn: 'root'
})
export class AdminNotificationService {
  private baseUrl = `${environment.apiUrl}/admin/notifications`;
  private unreadCountSubject = new BehaviorSubject<number>(0);
  public unreadCount$ = this.unreadCountSubject.asObservable();

  constructor(private http: HttpClient) {}

  getNotifications(params: {
    type?: string;
    status?: string;
    unreadOnly?: boolean;
    limit?: number;
  } = {}): Observable<any> {
    const q = new URLSearchParams();
    if (params.type) q.set('type', params.type);
    if (params.status) q.set('status', params.status);
    if (params.unreadOnly) q.set('unreadOnly', 'true');
    if (params.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return this.http.get<any>(`${this.baseUrl}${qs ? '?' + qs : ''}`).pipe(
      tap((res) => {
        if (res?.success && res.data && typeof res.data.unreadCount === 'number') {
          this.unreadCountSubject.next(res.data.unreadCount);
        }
      })
    );
  }

  refreshUnreadCount(): void {
    this.getNotifications({ limit: 10 }).subscribe({ error: () => {} });
  }

  markRead(id: number): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/${id}/read`, {}).pipe(
      tap(() => this.refreshUnreadCount())
    );
  }

  markAllRead(): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/read-all`, {}).pipe(
      tap(() => this.unreadCountSubject.next(0))
    );
  }

  acknowledge(id: number, resolve = false): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/${id}/acknowledge`, { resolve }).pipe(
      tap(() => this.refreshUnreadCount())
    );
  }

  getSettings(): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/settings`);
  }

  updateSettings(payload: {
    expiryThresholds: number[];
    emailEnabled: boolean;
    recipientRoles: string[];
    recipientEmails: string[];
    dailyDigestEnabled: boolean;
  }): Observable<any> {
    return this.http.put<any>(`${this.baseUrl}/settings`, payload);
  }

  runChecks(): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/run-checks`, {}).pipe(
      tap(() => this.refreshUnreadCount())
    );
  }
}
