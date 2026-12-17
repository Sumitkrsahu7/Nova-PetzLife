import { Injectable, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, Subject, tap, catchError, of } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface AuthResponse {
  token: string;
  tokenType: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
}

export interface UserProfile {
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  roles: string[];
}

@Injectable({
  providedIn: 'root'
})
export class AuthService implements OnDestroy {
  private readonly TOKEN_KEY = 'nova_user_token';
  private readonly USER_KEY = 'nova_user_profile';
  private readonly REMEMBER_KEY = 'nova_user_remember';

  private currentUserSubject = new BehaviorSubject<UserProfile | null>(this.getStoredUser());
  public currentUser$ = this.currentUserSubject.asObservable();
  private loggedOutSubject = new Subject<void>();
  public loggedOut$ = this.loggedOutSubject.asObservable();
  private authChannel: BroadcastChannel | null = null;

  constructor(private http: HttpClient) {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.authChannel = new BroadcastChannel('nova_cust_auth_sync');
        this.authChannel.onmessage = (event: MessageEvent) => {
          if (event.data?.type === 'LOGOUT') {
            this.handleRemoteLogout();
          }
        };
      } catch (_) {
        this.authChannel = null;
      }
    }

    // If initial access token is expired, attempt a silent refresh via HttpOnly cookie before clearing session
    const initialToken = this.getToken();
    if (initialToken && this.isTokenExpired(initialToken)) {
      this.refreshToken().pipe(
        catchError(() => {
          this.logout(false, false);
          return of(null);
        })
      ).subscribe();
    }
  }

  ngOnDestroy(): void {
    try {
      this.authChannel?.close();
    } catch (_) { }
  }

  private handleRemoteLogout(): void {
    try {
      localStorage.removeItem(this.TOKEN_KEY);
      localStorage.removeItem(this.USER_KEY);
      localStorage.removeItem(this.REMEMBER_KEY);
      sessionStorage.removeItem(this.TOKEN_KEY);
      sessionStorage.removeItem(this.USER_KEY);
    } catch (_) { }
    this.currentUserSubject.next(null);
    this.loggedOutSubject.next();
  }

  private isRemembered(): boolean {
    try {
      return localStorage.getItem(this.REMEMBER_KEY) === '1';
    } catch {
      return false;
    }
  }

  private getStorage(): Storage {
    return localStorage;
  }

  login(credentials: { email: string; password: string; rememberMe?: boolean }): Observable<any> {
    const rememberMe = Boolean(credentials.rememberMe);
    return this.http.post<any>(
      `${environment.apiUrl}/auth/login`,
      { ...credentials, rememberMe, portal: 'CUSTOMER' },
      { withCredentials: true }
    ).pipe(
      tap(res => {
        const authData = res?.data || res;
        if (authData?.token) {
          this.handleAuthSuccess(authData, rememberMe);
        }
      })
    );
  }

  sendRegisterOtp(email: string): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/register/send-otp`, { email });
  }

  sendRegisterMobileOtp(phone: string): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/register/send-mobile-otp`, { phone });
  }

  verifyRegisterMobileOtp(phone: string, otp: string): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/register/verify-mobile-otp`, { phone, otp });
  }

  register(payload: { email?: string; password: string; firstName: string; lastName?: string; phone: string; otp: string }): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/register`, payload, { withCredentials: true }).pipe(
      tap(res => {
        const authData = res?.data || res;
        if (authData?.token) {
          this.handleAuthSuccess(authData);
        }
      })
    );
  }

  resetPasswordWithOtp(payload: { email: string; otp: string; newPassword: string }): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/reset-password`, payload);
  }

  loginWithGoogle(credential: string): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/google`, { credential }, { withCredentials: true }).pipe(
      tap(res => {
        const authData = res?.data || res;
        if (authData?.token) {
          this.handleAuthSuccess(authData);
        }
      })
    );
  }

  linkGoogle(credential: string): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/google/link`, { credential }, { withCredentials: true });
  }

  refreshToken(): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/refresh`, { portal: 'CUSTOMER' }, {
      withCredentials: true,
      headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Auth-Portal': 'CUSTOMER' }
    }).pipe(
      tap(res => {
        const authData = res?.data || res;
        if (authData?.token) {
          this.handleAuthSuccess(authData, this.isRemembered());
        }
      })
    );
  }

  pingActivity(): Observable<any> {
    return this.http.post<any>(
      `${environment.apiUrl}/auth/ping`,
      { portal: 'CUSTOMER' },
      { headers: { 'X-Auth-Portal': 'CUSTOMER' } }
    ).pipe(catchError(() => of(null)));
  }

  fetchCurrentProfile(): Observable<any> {
    if (!this.getToken()) {
      return of(null);
    }
    return this.http.get<any>(`${environment.apiUrl}/customer/profile`).pipe(
      tap(res => {
        if (res?.success && res.data) {
          const current = this.currentUserSubject.value;
          const updated: UserProfile = {
            email: res.data.email,
            firstName: res.data.firstName || current?.firstName || '',
            lastName: res.data.lastName || current?.lastName || '',
            phone: res.data.phone || current?.phone || '',
            roles: current?.roles || ['ROLE_CUSTOMER']
          };
          localStorage.setItem(this.USER_KEY, JSON.stringify(updated));
          this.currentUserSubject.next(updated);
        }
      }),
      catchError(err => {
        if (err.status === 401) {
          this.logout();
        }
        return of(null);
      })
    );
  }

  forgotPassword(email: string): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/forgot-password`, { email: email.trim().toLowerCase() });
  }

  validateResetToken(token: string): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/reset-password/validate`, { token: token.trim() });
  }

  resetPassword(payload: { token: string; newPassword: string }): Observable<any> {
    return this.http.post<any>(`${environment.apiUrl}/auth/reset-password`, {
      token: payload.token.trim(),
      newPassword: payload.newPassword
    });
  }

  logout(callApi: boolean = true, broadcast: boolean = true): void {
    if (callApi) {
      this.http.post(`${environment.apiUrl}/auth/logout`, { portal: 'CUSTOMER' }, {
        withCredentials: true,
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Auth-Portal': 'CUSTOMER' }
      })
        .pipe(catchError(() => of(null)))
        .subscribe();
    }
    try {
      localStorage.removeItem(this.TOKEN_KEY);
      localStorage.removeItem(this.USER_KEY);
      localStorage.removeItem(this.REMEMBER_KEY);
      sessionStorage.removeItem(this.TOKEN_KEY);
      sessionStorage.removeItem(this.USER_KEY);
    } catch (_) { }
    this.currentUserSubject.next(null);
    this.loggedOutSubject.next();

    if (broadcast && this.authChannel) {
      try {
        this.authChannel.postMessage({ type: 'LOGOUT' });
      } catch (_) { }
    }
  }

  setToken(token: string): void {
    this.getStorage().setItem(this.TOKEN_KEY, token);
  }

  getToken(): string | null {
    try {
      return sessionStorage.getItem(this.TOKEN_KEY) || localStorage.getItem(this.TOKEN_KEY);
    } catch {
      return null;
    }
  }

  isTokenExpired(token: string | null): boolean {
    if (!token) return true;
    try {
      const parts = token.split('.');
      if (parts.length < 2) return true;
      const payloadBase64 = parts[1];
      const payloadJson = atob(payloadBase64.replace(/-/g, '+').replace(/_/g, '/'));
      const payload = JSON.parse(payloadJson);
      if (payload.exp) {
        return payload.exp * 1000 <= Date.now();
      }
      return false;
    } catch {
      return true;
    }
  }

  isAuthenticated(): boolean {
    const token = this.getToken();
    return !!token && !this.isTokenExpired(token);
  }

  getCurrentUser(): UserProfile | null {
    if (!this.isAuthenticated()) {
      if (this.currentUserSubject.value !== null) {
        this.logout(false, false);
      }
      return null;
    }
    return this.currentUserSubject.value;
  }

  updateCurrentUser(user: UserProfile, token?: string): void {
    if (token) {
      localStorage.setItem(this.TOKEN_KEY, token);
    }
    localStorage.setItem(this.USER_KEY, JSON.stringify(user));
    this.currentUserSubject.next(user);
  }

  private handleAuthSuccess(auth: AuthResponse, rememberMe: boolean = true): void {
    try {
      localStorage.removeItem(this.TOKEN_KEY);
      localStorage.removeItem(this.USER_KEY);
      sessionStorage.removeItem(this.TOKEN_KEY);
      sessionStorage.removeItem(this.USER_KEY);
      if (rememberMe) {
        localStorage.setItem(this.REMEMBER_KEY, '1');
      } else {
        localStorage.removeItem(this.REMEMBER_KEY);
      }
    } catch (_) { }

    const storage = localStorage;
    storage.setItem(this.TOKEN_KEY, auth.token);
    const profile: UserProfile = {
      email: auth.email,
      firstName: auth.firstName,
      lastName: auth.lastName,
      roles: auth.roles
    };
    storage.setItem(this.USER_KEY, JSON.stringify(profile));
    this.currentUserSubject.next(profile);
  }

  private getStoredUser(): UserProfile | null {
    if (typeof window === 'undefined') return null;
    const token = this.getToken();
    if (!token || this.isTokenExpired(token)) {
      try {
        localStorage.removeItem(this.TOKEN_KEY);
        localStorage.removeItem(this.USER_KEY);
        sessionStorage.removeItem(this.TOKEN_KEY);
        sessionStorage.removeItem(this.USER_KEY);
      } catch (_) { }
      return null;
    }
    const raw = sessionStorage.getItem(this.USER_KEY) || localStorage.getItem(this.USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
}
