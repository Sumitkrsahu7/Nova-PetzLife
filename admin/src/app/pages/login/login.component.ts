import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { IdleSessionService } from '../../core/services/idle-session.service';
import { RunningDogLoaderComponent } from '../../components/running-dog-loader/running-dog-loader.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RunningDogLoaderComponent],
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss']
})
export class LoginComponent implements OnInit {
  identifier = '';
  password = '';
  rememberMe = false;
  showPassword = false;
  errorMessage = '';
  isLoading = false;

  constructor(
    private adminAuthService: AdminAuthService,
    private router: Router,
    private route: ActivatedRoute
  ) {
    if (this.adminAuthService.isAuthenticated()) {
      this.router.navigate(['/dashboard']);
    }
  }

  ngOnInit(): void {
    try {
      const msg = sessionStorage.getItem(IdleSessionService.EXPIRED_MSG_KEY);
      if (msg) {
        this.errorMessage = msg;
        sessionStorage.removeItem(IdleSessionService.EXPIRED_MSG_KEY);
      } else if (this.route.snapshot.queryParamMap.get('reason') === 'inactivity') {
        this.errorMessage = 'Your admin session expired after 30 minutes of inactivity. Please sign in again.';
      }
    } catch {}
  }

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  onInputChange(): void {
    if (this.errorMessage) {
      this.errorMessage = '';
    }
  }

  onSubmit(): void {
    const rawId = this.identifier ? this.identifier.trim() : '';
    if (!rawId || !this.password) {
      this.errorMessage = 'Please provide both email/mobile number and password.';
      return;
    }

    // Universal Login Identifier Validation: email or 10-digit mobile number
    const emailRegex = /^[a-zA-Z0-9_+&*-]+(?:\.[a-zA-Z0-9_+&*-]+)*@(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/;
    const phoneRegex = /^(\+91)?[6-9]\d{9}$/;

    if (!emailRegex.test(rawId) && !phoneRegex.test(rawId)) {
      this.errorMessage = 'Please enter a valid email address or 10-digit Indian mobile number.';
      return;
    }

    this.isLoading = true;
    this.errorMessage = '';

    this.adminAuthService.login({ email: rawId, password: this.password, rememberMe: this.rememberMe }).subscribe({
      next: (res: any) => {
        this.isLoading = false;
        // Verify admin role authorization from payload or stored user
        const payload = (res && res.data) ? res.data : res;
        const roles: string[] = payload?.roles || this.adminAuthService.getCurrentUser()?.roles || [];
        const hasAdminRole = roles.includes('ROLE_SUPER_ADMIN') || roles.includes('ROLE_STAFF_ADMIN');
        if (!hasAdminRole) {
          this.adminAuthService.logout();
          this.errorMessage = 'Access denied. You do not have permission to access the admin portal.';
          return;
        }
        this.router.navigate(['/dashboard']);
      },
      error: (err: any) => {
        this.isLoading = false;
        this.errorMessage = err.error?.message || err.message || 'Invalid administrator credentials or unauthorized account.';
      }
    });
  }
}

