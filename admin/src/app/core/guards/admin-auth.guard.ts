import { CanActivateFn, Router, ActivatedRouteSnapshot } from '@angular/router';
import { inject } from '@angular/core';
import { of, map, catchError } from 'rxjs';
import { AdminAuthService } from '../services/admin-auth.service';

function checkRouteAccess(route: ActivatedRouteSnapshot, authService: AdminAuthService, router: Router): boolean {
  const superAdminOnly = route.data?.['superAdminOnly'] === true;
  if (superAdminOnly && !authService.hasRole('ROLE_SUPER_ADMIN')) {
    router.navigate(['/dashboard']);
    return false;
  }
  const requiredPerms = route.data?.['permissions'] as string[] | undefined;
  if (requiredPerms && requiredPerms.length > 0 && !authService.hasAnyPermission(requiredPerms)) {
    router.navigate(['/dashboard']);
    return false;
  }
  return true;
}

export const adminAuthGuard: CanActivateFn = (route, state) => {
  const authService = inject(AdminAuthService);
  const router = inject(Router);

  if (authService.isAuthenticated()) {
    return checkRouteAccess(route, authService, router);
  }

  // If token is missing or expired, attempt seamless session recovery via refresh token
  return authService.refreshToken().pipe(
    map(() => checkRouteAccess(route, authService, router)),
    catchError(() => {
      router.navigate(['/login'], { queryParams: { returnUrl: state.url } });
      return of(false);
    })
  );
};
