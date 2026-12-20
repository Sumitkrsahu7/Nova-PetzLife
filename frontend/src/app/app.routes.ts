import { Routes } from '@angular/router';
import { HomeComponent } from './pages/home/home.component';
import { CartComponent } from './pages/cart/cart.component';
import { CheckoutComponent } from './pages/checkout/checkout.component';
import { ProductDetailComponent } from './pages/product-detail/product-detail.component';
import { ShopComponent } from './pages/shop/shop.component';
import { LoginComponent } from './pages/login/login.component';
import { authGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  { path: '', component: HomeComponent, pathMatch: 'full' },
  { path: 'home', redirectTo: '', pathMatch: 'full' },
  { path: 'shop', component: ShopComponent },
  { path: 'brands', loadComponent: () => import('./pages/brands/brands.component').then(m => m.BrandsComponent) },
  { path: 'check-delivery', loadComponent: () => import('./pages/delivery/delivery.component').then(m => m.DeliveryComponent) },
  { path: 'delivery', redirectTo: 'check-delivery', pathMatch: 'full' },
  { path: 'product/:id', component: ProductDetailComponent },
  { path: 'cart', component: CartComponent },
  { path: 'checkout', component: CheckoutComponent, canActivate: [authGuard] },
  { path: 'login', component: LoginComponent },
  { path: 'register', loadComponent: () => import('./pages/register/register.component').then(m => m.RegisterComponent) },
  { path: 'forgot-password', loadComponent: () => import('./pages/forgot-password/forgot-password.component').then(m => m.ForgotPasswordComponent) },
  { path: 'reset-password', loadComponent: () => import('./pages/reset-password/reset-password.component').then(m => m.ResetPasswordComponent) },
  { path: 'account', loadComponent: () => import('./pages/account/account.component').then(m => m.AccountComponent), canActivate: [authGuard] },
  { path: 'profile', loadComponent: () => import('./pages/account/account.component').then(m => m.AccountComponent), canActivate: [authGuard] },
  { path: 'my-pets', loadComponent: () => import('./pages/pets/pets.component').then(m => m.PetsComponent), canActivate: [authGuard] },
  { path: 'pets', redirectTo: 'my-pets', pathMatch: 'full' },
  { path: 'orders', redirectTo: 'account?tab=orders', pathMatch: 'full' },
  { path: 'order-history', redirectTo: 'account?tab=orders', pathMatch: 'full' },
  { path: 'support', loadComponent: () => import('./pages/support/support.component').then(m => m.SupportComponent) },
  { path: 'policies', loadComponent: () => import('./pages/policies/policies.component').then(m => m.PoliciesComponent) },
  { path: 'policies/:slug', loadComponent: () => import('./pages/policies/policies.component').then(m => m.PoliciesComponent) },
  { path: 'shipping', redirectTo: 'policies/shipping', pathMatch: 'full' },
  { path: 'returns', redirectTo: 'policies/returns', pathMatch: 'full' },
  { path: 'terms', redirectTo: 'policies/terms', pathMatch: 'full' },
  { path: 'privacy', redirectTo: 'policies/privacy', pathMatch: 'full' },
  { path: 'faq', redirectTo: 'support', pathMatch: 'full' },
  { path: 'faqs', redirectTo: 'support', pathMatch: 'full' },
  { path: 'about', redirectTo: 'check-delivery', pathMatch: 'full' },
  { path: 'track/:orderNumber', loadComponent: () => import('./pages/order-tracking/order-tracking.component').then(m => m.OrderTrackingComponent) },
  { path: 'invoice/:orderNumber', loadComponent: () => import('./pages/invoice/invoice.component').then(m => m.InvoiceComponent), canActivate: [authGuard] },
  { path: '**', redirectTo: '' }
];
