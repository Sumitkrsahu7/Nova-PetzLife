import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { AdminAuthService } from './admin-auth.service';

@Injectable({
  providedIn: 'root'
})
export class IdleSessionService implements OnDestroy {
  static readonly INACTIVITY_LIMIT_MS = 30 * 60 * 1000; // 30 minutes
  static readonly EXPIRED_MSG_KEY = 'nova_admin_session_expired_msg';
  private readonly ACTIVITY_KEY = 'nova_admin_last_activity';
  private readonly CHANNEL_NAME = 'nova_admin_auth_sync';

  private channel: BroadcastChannel | null = null;
  private checkTimer: ReturnType<typeof setInterval> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastRecordedWrite = 0;
  private lastPingAt = 0;
  private started = false;

  private readonly onActivityBound = () => this.recordActivity();
  private readonly onVisibilityBound = () => {
    if (document.visibilityState === 'visible') {
      this.checkExpiration();
    }
  };
  private readonly onStorageBound = (ev: StorageEvent) => {
    if (ev.key === this.ACTIVITY_KEY && ev.newValue) {
      const ts = Number(ev.newValue);
      if (Number.isFinite(ts) && ts > this.lastRecordedWrite) {
        this.lastRecordedWrite = ts;
      }
    }
  };

  constructor(
    private adminAuthService: AdminAuthService,
    private router: Router,
    private ngZone: NgZone
  ) {}

  start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(this.CHANNEL_NAME);
        this.channel.onmessage = (ev: MessageEvent) => {
          if (ev.data?.type === 'ACTIVITY' && typeof ev.data.ts === 'number') {
            this.lastRecordedWrite = Math.max(this.lastRecordedWrite, ev.data.ts);
          }
        };
      } catch {
        this.channel = null;
      }
    }

    this.recordActivity(true);

    this.ngZone.runOutsideAngular(() => {
      const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
      for (const evt of events) {
        window.addEventListener(evt, this.onActivityBound, { passive: true });
      }
      document.addEventListener('visibilitychange', this.onVisibilityBound);
      window.addEventListener('storage', this.onStorageBound);

      this.checkTimer = setInterval(() => this.checkExpiration(), 15_000);
      this.pingTimer = setInterval(() => this.maybePingBackend(), 5 * 60 * 1000);
    });

    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(() => this.recordActivity(true));
  }

  private recordActivity(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastRecordedWrite < 1000) return;
    this.lastRecordedWrite = now;
    try {
      localStorage.setItem(this.ACTIVITY_KEY, String(now));
      this.channel?.postMessage({ type: 'ACTIVITY', ts: now });
    } catch {}
  }

  private maybePingBackend(): void {
    if (!this.adminAuthService.isAuthenticated()) return;
    const now = Date.now();
    if (now - this.lastRecordedWrite < 5 * 60 * 1000 && now - this.lastPingAt >= 4 * 60 * 1000) {
      this.lastPingAt = now;
      this.adminAuthService.pingActivity().subscribe();
    }
  }

  private checkExpiration(): void {
    if (!this.adminAuthService.isAuthenticated()) return;
    let lastActive = this.lastRecordedWrite;
    try {
      const stored = Number(localStorage.getItem(this.ACTIVITY_KEY) || 0);
      if (stored > lastActive) lastActive = stored;
    } catch {}

    if (lastActive > 0 && Date.now() - lastActive >= IdleSessionService.INACTIVITY_LIMIT_MS) {
      this.ngZone.run(() => {
        try {
          sessionStorage.setItem(
            IdleSessionService.EXPIRED_MSG_KEY,
            'Your admin session expired after 30 minutes of inactivity. Please sign in again.'
          );
        } catch {}
        this.adminAuthService.logout(true, true);
        this.router.navigate(['/login'], { queryParams: { reason: 'inactivity' } });
      });
    }
  }

  ngOnDestroy(): void {
    if (typeof window === 'undefined') return;
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    for (const evt of events) {
      window.removeEventListener(evt, this.onActivityBound);
    }
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    window.removeEventListener('storage', this.onStorageBound);
    if (this.checkTimer) clearInterval(this.checkTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    try { this.channel?.close(); } catch {}
  }
}
