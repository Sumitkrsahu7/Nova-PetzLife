import { Routes } from '@angular/router';
import { DashboardComponent } from './pages/dashboard/dashboard.component';
import { LoginComponent } from './pages/login/login.component';
import { OrdersComponent } from './pages/orders/orders.component';
import { ReturnsComponent } from './pages/returns/returns.component';
import { CouponsComponent } from './pages/coupons/coupons.component';
import { AnalyticsComponent } from './pages/analytics/analytics.component';
import { SupportTicketsComponent } from './pages/support-tickets/support-tickets.component';
import { ReviewsComponent } from './pages/reviews/reviews.component';
import { AuditComponent } from './pages/audit/audit.component';
import { ProductsComponent } from './pages/products/products.component';
import { InventoryComponent } from './pages/inventory/inventory.component';
import { CategoriesComponent } from './pages/categories/categories.component';
import { BrandsComponent } from './pages/brands/brands.component';
import { DeliverySettingsComponent } from './pages/delivery-settings/delivery-settings.component';
import { CustomersComponent } from './pages/customers/customers.component';
import { PetsComponent } from './pages/pets/pets.component';
import { StaffComponent } from './pages/staff/staff.component';
import { SalesReportsComponent } from './pages/sales-reports/sales-reports.component';
import { MarketingHubComponent } from './pages/marketing-hub/marketing-hub.component';
import { HeroBannersComponent } from './pages/hero-banners/hero-banners.component';
import { DiscountPaymentRulesComponent } from './pages/discount-payment-rules/discount-payment-rules.component';
import { adminAuthGuard } from './core/guards/admin-auth.guard';

export const routes: Routes = [
  { path: '', redirectTo: 'login', pathMatch: 'full' },
  { path: 'login', component: LoginComponent },
  { path: 'dashboard', component: DashboardComponent, canActivate: [adminAuthGuard] },
  { path: 'orders', component: OrdersComponent, canActivate: [adminAuthGuard], data: { permissions: ['ORDER_VIEW', 'ORDER_EDIT', 'MANAGE_ORDERS'] } },
  { path: 'returns', component: ReturnsComponent, canActivate: [adminAuthGuard], data: { permissions: ['MANAGE_RETURNS', 'ORDER_VIEW', 'ORDER_EDIT'] } },
  { path: 'sales-reports', component: SalesReportsComponent, canActivate: [adminAuthGuard], data: { permissions: ['VIEW_ANALYTICS'] } },
  { path: 'coupons', component: CouponsComponent, canActivate: [adminAuthGuard], data: { permissions: ['PRODUCT_VIEW', 'MANAGE_PRODUCTS', 'MANAGE_PRICING'] } },
  { path: 'marketing', component: MarketingHubComponent, canActivate: [adminAuthGuard], data: { permissions: ['PRODUCT_VIEW', 'MANAGE_PRODUCTS'] } },
  { path: 'hero-banners', component: HeroBannersComponent, canActivate: [adminAuthGuard], data: { permissions: ['PRODUCT_VIEW', 'MANAGE_PRODUCTS'] } },
  { path: 'discount-payment-rules', component: DiscountPaymentRulesComponent, canActivate: [adminAuthGuard], data: { permissions: ['MANAGE_PRICING', 'PRODUCT_VIEW', 'MANAGE_PRODUCTS'] } },
  { path: 'analytics', component: AnalyticsComponent, canActivate: [adminAuthGuard], data: { permissions: ['VIEW_ANALYTICS'] } },
  { path: 'support-tickets', component: SupportTicketsComponent, canActivate: [adminAuthGuard], data: { permissions: ['CUSTOMER_SUPPORT_VIEW', 'CUSTOMER_SUPPORT_EDIT'] } },
  { path: 'reviews', component: ReviewsComponent, canActivate: [adminAuthGuard] },
  { path: 'audit', component: AuditComponent, canActivate: [adminAuthGuard], data: { superAdminOnly: true } },
  { path: 'products', component: ProductsComponent, canActivate: [adminAuthGuard], data: { permissions: ['PRODUCT_VIEW', 'PRODUCT_CREATE', 'PRODUCT_EDIT', 'MANAGE_PRODUCTS'] } },
  { path: 'inventory', component: InventoryComponent, canActivate: [adminAuthGuard], data: { permissions: ['INVENTORY_VIEW', 'INVENTORY_EDIT', 'MANAGE_INVENTORY'] } },
  { path: 'categories', component: CategoriesComponent, canActivate: [adminAuthGuard], data: { permissions: ['MANAGE_CATEGORIES', 'PRODUCT_VIEW', 'MANAGE_PRODUCTS'] } },
  { path: 'brands', component: BrandsComponent, canActivate: [adminAuthGuard], data: { permissions: ['MANAGE_BRANDS', 'PRODUCT_VIEW', 'MANAGE_PRODUCTS'] } },
  { path: 'delivery-settings', component: DeliverySettingsComponent, canActivate: [adminAuthGuard], data: { permissions: ['STORE_SETTINGS_EDIT', 'MANAGE_DELIVERY'] } },
  { path: 'customers', component: CustomersComponent, canActivate: [adminAuthGuard] },
  { path: 'pets', component: PetsComponent, canActivate: [adminAuthGuard] },
  { path: 'staff', component: StaffComponent, canActivate: [adminAuthGuard], data: { superAdminOnly: true } },
  { path: 'pricing', component: ProductsComponent, canActivate: [adminAuthGuard], data: { permissions: ['MANAGE_PRICING', 'PRODUCT_EDIT', 'MANAGE_PRODUCTS', 'PRODUCT_VIEW'] } },
  { path: '**', redirectTo: 'dashboard' }
];
