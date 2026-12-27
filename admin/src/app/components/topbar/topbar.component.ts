import { Component, Input, Output, EventEmitter, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { AdminUiService } from '../../core/services/admin-ui.service';
import { AdminNotificationItem, AdminNotificationService } from '../../core/services/admin-notification.service';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './topbar.component.html',
  styleUrls: ['./topbar.component.scss']
})
export class TopbarComponent implements OnInit {
  @Input() pageTitle: string = 'Administrative Dashboard';
  @Input() isBackendOnline: boolean = false;
  @Output() refreshRequested = new EventEmitter<void>();

  shopCityLabel = 'Petzlife, Kuravankonam';
  deliveryRadiusKm = 20;
  showNotifMenu = false;
  recentAlerts: AdminNotificationItem[] = [];

  constructor(
    public adminUi: AdminUiService,
    public notifService: AdminNotificationService,
    private http: HttpClient
  ) {}

  ngOnInit(): void {
    this.notifService.refreshUnreadCount();
    this.http.get<any>(`${environment.apiUrl}/delivery/shop-info`).subscribe({
      next: res => {
        if (res?.success && res.data) {
          if (res.data.deliveryRadiusKm) {
            this.deliveryRadiusKm = Number(res.data.deliveryRadiusKm);
          }
          if (res.data.shopName) {
            this.shopCityLabel = res.data.city
              ? `${res.data.shopName}, ${res.data.city}`
              : res.data.shopName;
          }
        }
      }
    });
  }

  onRefresh(): void {
    this.refreshRequested.emit();
  }

  toggleDrawer(): void {
    this.adminUi.toggleDrawer();
  }

  onMobileLogout(): void {
    this.adminUi.requestLogout();
  }

  toggleNotifMenu(): void {
    this.showNotifMenu = !this.showNotifMenu;
    if (this.showNotifMenu) {
      this.notifService.getNotifications({ status: 'ACTIVE', limit: 6 }).subscribe({
        next: (res) => {
          if (res?.success && res.data) {
            this.recentAlerts = res.data.items || [];
          }
        },
        error: () => {},
      });
    }
  }

  markOneRead(item: AdminNotificationItem): void {
    if (item.isRead) return;
    this.notifService.markRead(item.id).subscribe({
      next: () => {
        item.isRead = true;
      },
    });
  }

  markAllAlertsRead(): void {
    this.notifService.markAllRead().subscribe({
      next: () => {
        this.recentAlerts.forEach((a) => (a.isRead = true));
      },
    });
  }
}
