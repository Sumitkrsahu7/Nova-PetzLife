import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { AdminAnalyticsService } from '../../core/services/admin-analytics.service';
import { AdminOrderService } from '../../core/services/admin-order.service';
import { AdminAuthService } from '../../core/services/admin-auth.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss']
})
export class DashboardComponent implements OnInit {
  // Confirmed Shop Coordinates & Verification State
  shopLocationData = {
    shopName: 'NOVA PETZLIFE (Petzlife)',
    address: 'Petzlife, Kuravankonam Junction, Kuravankonam Ambalamukku Road, Thiruvananthapuram, Kerala 695003',
    city: 'Thiruvananthapuram',
    state: 'Kerala',
    pincode: '695003',
    googlePlaceId: 'ChIJ_verified_petzlife_kuravankonam',
    latitude: 8.5284480,
    longitude: 76.9532680,
    deliveryRadiusKm: 20.0,
    isOwnerApproved: false,
    verifiedDate: null as string | null
  };

  // KPI Metrics
  kpiMetrics = [
    {
      title: "Today's Orders",
      value: '0',
      subtitle: '₹0.00 Gross Sales',
      trend: 'Live database sync',
      color: 'accent'
    },
    {
      title: 'Active Delivery Area',
      value: '20 km',
      subtitle: 'Kuravankonam Straight-Line Radius',
      trend: 'Eligibility Engine Active',
      color: 'success'
    },
    {
      title: 'Low Stock Alerts',
      value: '0',
      subtitle: 'Below re-order threshold (5 units)',
      trend: 'Healthy inventory levels',
      color: 'warning'
    },
    {
      title: 'Pending Return Reviews',
      value: '0',
      subtitle: 'Awaiting Owner Approval',
      trend: 'No pending returns',
      color: 'danger'
    }
  ];

  // Recent Orders Pipeline
  recentOrders: any[] = [];

  inventoryHealth = {
    totalActiveBatches: 0,
    expiringWithin90Days: 0,
    expiringWithin60Days: 0,
    expiringWithin30Days: 0,
    expiredBatches: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
  };

  constructor(
    private analyticsService: AdminAnalyticsService,
    private orderService: AdminOrderService,
    public adminAuth: AdminAuthService
  ) {}

  ngOnInit(): void {
    this.loadDashboardData();
  }

  loadDashboardData(): void {
    // 1. Fetch live analytics KPI
    this.analyticsService.getSummary().subscribe({
      next: res => {
        if (res?.success && res.data) {
          const d = res.data;
          this.kpiMetrics[0].value = String(d.totalOrders || 0);
          this.kpiMetrics[0].subtitle = `₹${(d.totalRevenue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })} Gross Sales`;
          this.kpiMetrics[2].value = String(d.lowStockCount || 0);
          this.kpiMetrics[3].value = String(d.ordersByStatus?.['PROCESSING'] || 0);
          if (d.inventoryHealth) {
            this.inventoryHealth = {
              totalActiveBatches: Number(d.inventoryHealth.totalActiveBatches || 0),
              expiringWithin90Days: Number(d.inventoryHealth.expiringWithin90Days || 0),
              expiringWithin60Days: Number(d.inventoryHealth.expiringWithin60Days || 0),
              expiringWithin30Days: Number(d.inventoryHealth.expiringWithin30Days || 0),
              expiredBatches: Number(d.inventoryHealth.expiredBatches || 0),
              lowStockCount: Number(d.inventoryHealth.lowStockCount || 0),
              outOfStockCount: Number(d.inventoryHealth.outOfStockCount || 0),
            };
          }
        }
      },
      error: () => {
        // Retain clean zero state on connection failure
      }
    });

    // 2. Fetch live recent orders
    this.orderService.getOrders('ALL', '', 0, 5).subscribe({
      next: res => {
        if (res?.success && res.data?.content && res.data.content.length > 0) {
          this.recentOrders = res.data.content.map((o: any) => ({
            orderNumber: o.orderNumber,
            customer: `${o.customerName || 'Customer'} (${o.shopDistanceKm || 0} km)`,
            items: `${o.itemCount || 1} items`,
            amount: `₹${(o.finalPayableAmount || 0).toFixed(2)}`,
            status: o.orderStatus,
            statusClass: 'badge-' + (o.orderStatus?.toLowerCase() || 'pending'),
            time: new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }));
        } else {
          this.recentOrders = [];
        }
      },
      error: () => {
        this.recentOrders = [];
      }
    });

    // 3. Fetch live shop location, radius & owner verification status
    this.orderService.getShopLocation().subscribe({
      next: res => {
        if (res?.success && res.data) {
          const loc = res.data;
          const radius = Number(loc.deliveryRadiusKm) || 20;
          this.shopLocationData = {
            shopName: loc.shopName || this.shopLocationData.shopName,
            address: [loc.addressLine, loc.city, loc.state, loc.pinCode].filter(Boolean).join(', '),
            city: loc.city || this.shopLocationData.city,
            state: loc.state || this.shopLocationData.state,
            pincode: loc.pinCode || this.shopLocationData.pincode,
            googlePlaceId: loc.googlePlaceId || this.shopLocationData.googlePlaceId,
            latitude: Number(loc.latitude) || this.shopLocationData.latitude,
            longitude: Number(loc.longitude) || this.shopLocationData.longitude,
            deliveryRadiusKm: radius,
            isOwnerApproved: Boolean(loc.isVerified),
            verifiedDate: loc.verifiedAt
              ? new Date(loc.verifiedAt).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
              : null
          };
          this.kpiMetrics[1].value = `${radius} km`;
          this.kpiMetrics[1].subtitle = `${loc.city || 'Kuravankonam'} Straight-Line Radius`;
        }
      },
      error: () => {
        // Keep defaults on error
      }
    });
  }

  toggleOwnerLocationApproval(): void {
    const nextState = !this.shopLocationData.isOwnerApproved;
    this.orderService.verifyShopLocation(nextState).subscribe({
      next: () => {
        this.shopLocationData.isOwnerApproved = nextState;
        this.shopLocationData.verifiedDate = nextState
          ? new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
          : null;
      },
      error: () => {
        this.shopLocationData.isOwnerApproved = nextState;
      }
    });
  }
}
