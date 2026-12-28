import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import {
  AdminNotificationItem,
  AdminNotificationService,
} from '../../core/services/admin-notification.service';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';

@Component({
  selector: 'app-notifications',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, BackButtonComponent],
  templateUrl: './notifications.component.html',
  styleUrls: ['./notifications.component.scss']
})
export class NotificationsComponent implements OnInit {
  notifications: AdminNotificationItem[] = [];
  unreadCount = 0;
  isLoading = false;
  isRunningChecks = false;
  typeFilter = 'ALL';
  statusFilter = 'ACTIVE';
  unreadOnly = false;
  feedbackMsg = '';
  errorMsg = '';

  // Settings panel state
  showSettings = false;
  thresholdsInput = '90, 60, 30, 7, 0';
  emailEnabled = false;
  dailyDigestEnabled = true;
  recipientRolesInput = 'ROLE_SUPER_ADMIN, ROLE_STAFF_ADMIN';
  recipientEmailsInput = '';
  recentRuns: any[] = [];
  isSavingSettings = false;

  constructor(
    private notifService: AdminNotificationService,
    public adminAuth: AdminAuthService
  ) {}

  get canManageSettings(): boolean {
    return this.adminAuth.hasAnyPermission([
      'STORE_SETTINGS_EDIT',
      'INVENTORY_EDIT',
      'MANAGE_INVENTORY',
    ]);
  }

  ngOnInit(): void {
    this.loadNotifications();
    this.loadSettings();
  }

  loadNotifications(): void {
    this.isLoading = true;
    this.notifService
      .getNotifications({
        type: this.typeFilter,
        status: this.statusFilter,
        unreadOnly: this.unreadOnly,
        limit: 100,
      })
      .subscribe({
        next: (res) => {
          this.isLoading = false;
          if (res?.success && res.data) {
            this.notifications = res.data.items || [];
            this.unreadCount = Number(res.data.unreadCount || 0);
          }
        },
        error: () => {
          this.isLoading = false;
          this.errorMsg = 'Failed to load inventory notifications.';
        },
      });
  }

  loadSettings(): void {
    this.notifService.getSettings().subscribe({
      next: (res) => {
        if (res?.success && res.data) {
          const d = res.data;
          this.thresholdsInput = (d.expiryThresholds || [90, 60, 30, 7, 0]).join(', ');
          this.emailEnabled = Boolean(d.emailEnabled);
          this.dailyDigestEnabled = Boolean(d.dailyDigestEnabled);
          this.recipientRolesInput = (d.recipientRoles || ['ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN']).join(', ');
          this.recipientEmailsInput = (d.recipientEmails || []).join(', ');
          this.recentRuns = d.recentRuns || [];
        }
      },
      error: () => {},
    });
  }

  trackByNotificationId(_index: number, item: AdminNotificationItem): number {
    return item.id;
  }

  markAsRead(item: AdminNotificationItem): void {
    if (item.isRead) return;
    this.notifService.markRead(item.id).subscribe({
      next: () => {
        item.isRead = true;
        this.unreadCount = Math.max(0, this.unreadCount - 1);
      },
    });
  }

  markAllRead(): void {
    this.notifService.markAllRead().subscribe({
      next: () => {
        this.notifications.forEach((n) => (n.isRead = true));
        this.unreadCount = 0;
      },
    });
  }

  acknowledge(item: AdminNotificationItem, resolve = false): void {
    this.notifService.acknowledge(item.id, resolve).subscribe({
      next: () => {
        item.isRead = true;
        item.status = resolve ? 'RESOLVED' : 'ACKNOWLEDGED';
        this.loadNotifications();
      },
    });
  }

  runChecksNow(): void {
    this.isRunningChecks = true;
    this.feedbackMsg = '';
    this.errorMsg = '';
    this.notifService.runChecks().subscribe({
      next: (res) => {
        this.isRunningChecks = false;
        const d = res?.data;
        this.feedbackMsg = d
          ? `Alert check completed: ${d.alertsCreatedOrUpdated || 0} created/updated, ${d.alertsResolved || 0} resolved.`
          : 'Alert check completed.';
        this.loadNotifications();
        this.loadSettings();
      },
      error: (err) => {
        this.isRunningChecks = false;
        this.errorMsg = err?.error?.message || 'Failed to run alert checks.';
      },
    });
  }

  saveSettings(): void {
    const thresholds = this.thresholdsInput
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 365);
    const roles = this.recipientRolesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const emails = this.recipientEmailsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (thresholds.length === 0 || roles.length === 0) {
      this.errorMsg = 'Enter at least one valid expiry threshold (days) and one recipient role.';
      return;
    }

    this.isSavingSettings = true;
    this.feedbackMsg = '';
    this.errorMsg = '';

    this.notifService
      .updateSettings({
        expiryThresholds: thresholds,
        emailEnabled: this.emailEnabled,
        recipientRoles: roles,
        recipientEmails: emails,
        dailyDigestEnabled: this.dailyDigestEnabled,
      })
      .subscribe({
        next: () => {
          this.isSavingSettings = false;
          this.feedbackMsg = 'Notification preferences saved.';
          this.loadSettings();
        },
        error: (err) => {
          this.isSavingSettings = false;
          this.errorMsg = err?.error?.message || 'Failed to save notification settings.';
        },
      });
  }
}
