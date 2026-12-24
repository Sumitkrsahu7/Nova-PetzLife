import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule, ActivatedRoute } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { IdleSessionService } from '../../core/services/idle-session.service';
import { CartService } from '../../core/services/cart.service';
import { StorefrontGrowthService } from '../../core/services/storefront-growth.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';
import { RunningDogLoaderComponent } from '../../components/running-dog-loader/running-dog-loader.component';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, BackButtonComponent, RunningDogLoaderComponent],
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss']
})
export class LoginComponent implements OnInit {
  mode: 'login' | 'register' = 'login';

  // Login fields
  identifier = '';
  password = '';
  rememberMe = false;
  showPassword = false;

  // Register fields
  regFirstName = '';
  regLastName = '';
  regEmail = '';
  regPhone = '';
  regPassword = '';
  regConfirmPassword = '';
  showRegPassword = false;
  showRegConfirm = false;

  isLoading = false;
  isGoogleLoading = false;
  googleButtonRendered = false;
  errorMessage = '';
  successMessage = '';
  returnUrl = '/';

  constructor(
    private authService: AuthService,
    private cartService: CartService,
    private growthService: StorefrontGrowthService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  private sanitizeReturnUrl(raw?: string | null): string {
    const val = (raw || '').trim();
    if (!val || !val.startsWith('/') || val.startsWith('//')) {
      return '/';
    }
    return val;
  }

  ngOnInit(): void {
    this.route.queryParams.subscribe(params => {
      this.returnUrl = this.sanitizeReturnUrl(params['returnUrl']);
      if (params['mode'] === 'register' || params['tab'] === 'register') {
        this.mode = 'register';
      } else {
        this.mode = 'login';
      }
      if (params['reason'] === 'inactivity') {
        this.errorMessage = 'Your session expired after 30 minutes of inactivity. Please sign in again.';
      }
    });

    try {
      const msg = sessionStorage.getItem(IdleSessionService.EXPIRED_MSG_KEY);
      if (msg) {
        this.errorMessage = msg;
        sessionStorage.removeItem(IdleSessionService.EXPIRED_MSG_KEY);
      }
    } catch {}

    if (this.authService.isAuthenticated()) {
      this.router.navigateByUrl(this.returnUrl);
      return;
    }

    setTimeout(() => this.initGoogleIdentity(), 100);
  }

  private initGoogleIdentity(): void {
    const clientId = environment.googleClientId;
    if (!clientId) {
      this.googleButtonRendered = false;
      return;
    }

    if (typeof (window as any).google === 'undefined') {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => {
        this.renderGoogleButton(clientId);
      };
      document.head.appendChild(script);
    } else {
      this.renderGoogleButton(clientId);
    }
  }

  private renderGoogleButton(clientId: string): void {
    try {
      const google = (window as any).google;
      if (!google?.accounts?.id) return;

      google.accounts.id.initialize({
        client_id: clientId,
        callback: (response: any) => {
          if (response?.credential) {
            this.handleGoogleCredential(response.credential);
          }
        }
      });

      const loginContainer = document.getElementById('google-btn-login');
      if (loginContainer) {
        google.accounts.id.renderButton(loginContainer, {
          theme: 'outline',
          size: 'large',
          width: 320,
          text: 'continue_with'
        });
        this.googleButtonRendered = true;
      }

      const regContainer = document.getElementById('google-btn-register');
      if (regContainer) {
        google.accounts.id.renderButton(regContainer, {
          theme: 'outline',
          size: 'large',
          width: 320,
          text: 'continue_with'
        });
        this.googleButtonRendered = true;
      }
    } catch (e) {
      console.warn('Google Identity button rendering skipped:', e);
    }
  }

  handleGoogleClick(): void {
    if (!environment.googleClientId) {
      this.errorMessage = 'Google Sign-In is ready! Please configure GOOGLE_CLIENT_ID in your environment to complete the connection.';
      return;
    }
    const google = (window as any).google;
    if (google?.accounts?.id) {
      google.accounts.id.prompt();
    }
  }

  handleGoogleCredential(credential: string): void {
    if (this.isGoogleLoading) return;
    this.isGoogleLoading = true;
    this.errorMessage = '';

    this.authService.loginWithGoogle(credential).subscribe({
      next: () => {
        this.isGoogleLoading = false;
        this.cartService.mergeCartOnLogin().subscribe({
          next: () => this.router.navigateByUrl(this.returnUrl),
          error: () => this.router.navigateByUrl(this.returnUrl),
        });
      },
      error: err => {
        this.isGoogleLoading = false;
        this.errorMessage = err.error?.message || 'Google authentication failed. Please try again.';
      }
    });
  }

  regOtp = '';
  regOtpSent = false;
  isSendingOtp = false;
  resendCooldownSeconds = 0;
  private resendTimer: ReturnType<typeof setInterval> | null = null;

  setMode(newMode: 'login' | 'register'): void {
    this.mode = newMode;
    this.errorMessage = '';
    this.successMessage = '';
    this.regOtpSent = false;
    this.regOtp = '';
    this.clearResendTimer();
  }

  private clearResendTimer(): void {
    if (this.resendTimer) {
      clearInterval(this.resendTimer);
      this.resendTimer = null;
    }
    this.resendCooldownSeconds = 0;
  }

  private startResendCooldown(seconds: number = 60): void {
    this.clearResendTimer();
    this.resendCooldownSeconds = seconds;
    this.resendTimer = setInterval(() => {
      this.resendCooldownSeconds = Math.max(0, this.resendCooldownSeconds - 1);
      if (this.resendCooldownSeconds === 0) {
        this.clearResendTimer();
      }
    }, 1000);
  }

  onRegPhoneInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digitsOnly = (input.value || '').replace(/\D/g, '').slice(0, 10);
    this.regPhone = digitsOnly;
    input.value = digitsOnly;
    this.onInputChange();
  }

  onRegOtpInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digitsOnly = (input.value || '').replace(/\D/g, '').slice(0, 6);
    this.regOtp = digitsOnly;
    input.value = digitsOnly;
    this.onInputChange();
  }

  resendMobileOtp(): void {
    if (this.isSendingOtp || this.resendCooldownSeconds > 0) return;
    const phone = (this.regPhone || '').trim();
    if (!/^[6-9]\d{9}$/.test(phone)) {
      this.errorMessage = 'Please enter a valid 10-digit Indian mobile number (digits only, starting 6-9).';
      return;
    }
    this.isSendingOtp = true;
    this.errorMessage = '';
    this.successMessage = '';
    this.authService.sendRegisterMobileOtp(phone).subscribe({
      next: res => {
        this.isSendingOtp = false;
        this.regOtpSent = true;
        this.startResendCooldown(res?.data?.cooldownSeconds || 60);
        this.successMessage = res?.message || `Verification OTP sent to +91 ${phone}.`;
      },
      error: err => {
        this.isSendingOtp = false;
        const retrySec = err?.error?.data?.retryAfterSeconds;
        if (retrySec) this.startResendCooldown(Number(retrySec));
        this.errorMessage = err.error?.message || 'Failed to resend mobile OTP. Please try again.';
      }
    });
  }

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  toggleRegPasswordVisibility(): void {
    this.showRegPassword = !this.showRegPassword;
  }

  toggleRegConfirmVisibility(): void {
    this.showRegConfirm = !this.showRegConfirm;
  }

  onInputChange(): void {
    if (this.errorMessage) {
      this.errorMessage = '';
    }
  }

  // Password validation rules for registration
  get hasMinLength(): boolean {
    return this.regPassword.length >= 8;
  }

  get hasUpperCase(): boolean {
    return /[A-Z]/.test(this.regPassword);
  }

  get hasLowerCase(): boolean {
    return /[a-z]/.test(this.regPassword);
  }

  get hasNumber(): boolean {
    return /\d/.test(this.regPassword);
  }

  get hasSpecialChar(): boolean {
    return /[^a-zA-Z\d\s]/.test(this.regPassword);
  }

  get isRegPasswordValid(): boolean {
    return this.hasMinLength && this.hasUpperCase && this.hasLowerCase && this.hasNumber && this.hasSpecialChar;
  }

  get regPasswordsMatch(): boolean {
    return this.regConfirmPassword.length > 0 && this.regPassword === this.regConfirmPassword;
  }

  get regPasswordStrengthLabel(): string {
    if (!this.regPassword) return '';
    let score = 0;
    if (this.hasMinLength) score++;
    if (this.hasUpperCase) score++;
    if (this.hasLowerCase) score++;
    if (this.hasNumber) score++;
    if (this.hasSpecialChar) score++;
    if (score <= 2) return 'Weak';
    if (score <= 4) return 'Medium';
    return 'Strong';
  }

  onLoginSubmit(): void {
    const rawId = this.identifier ? this.identifier.trim() : '';
    if (!rawId || !this.password) {
      this.errorMessage = 'Please enter both email/mobile number and password.';
      return;
    }

    const emailRegex = /^[a-zA-Z0-9_+&*-]+(?:\.[a-zA-Z0-9_+&*-]+)*@(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/;
    const phoneRegex = /^(\+91)?[6-9]\d{9}$/;

    if (!emailRegex.test(rawId) && !phoneRegex.test(rawId)) {
      this.errorMessage = 'Please enter a valid email address or 10-digit Indian mobile number.';
      return;
    }

    this.isLoading = true;
    this.errorMessage = '';

    this.authService.login({ email: rawId, password: this.password, rememberMe: this.rememberMe }).subscribe({
      next: () => {
        this.cartService.mergeCartOnLogin().subscribe({
          next: () => {
            this.isLoading = false;
            this.growthService.notifyCustomerLoggedIn();
            this.router.navigateByUrl(this.returnUrl);
          },
          error: () => {
            this.isLoading = false;
            this.growthService.notifyCustomerLoggedIn();
            this.router.navigateByUrl(this.returnUrl);
          }
        });
      },
      error: err => {
        this.isLoading = false;
        this.errorMessage = err.error?.message || err.message || 'Invalid email/mobile number or password. Please try again.';
      }
    });
  }

  onRegisterSubmit(): void {
    if (!this.regFirstName.trim()) {
      this.errorMessage = 'Please enter your first name.';
      return;
    }

    const cleanEmail = (this.regEmail || '').trim();
    const emailRegex = /^[a-zA-Z0-9_+&*-]+(?:\.[a-zA-Z0-9_+&*-]+)*@(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/;
    if (cleanEmail && !emailRegex.test(cleanEmail)) {
      this.errorMessage = 'Please provide a valid email address or leave it blank.';
      return;
    }

    const cleanPhone = (this.regPhone || '').trim();
    const phoneRegex = /^[6-9]\d{9}$/;
    if (!phoneRegex.test(cleanPhone)) {
      this.errorMessage = 'Please enter a valid 10-digit Indian mobile number (digits only, starting 6-9).';
      return;
    }

    if (!this.isRegPasswordValid) {
      this.errorMessage = 'Password must meet all 5 security requirements.';
      return;
    }

    if (this.regPassword !== this.regConfirmPassword) {
      this.errorMessage = 'Passwords do not match.';
      return;
    }

    if (!this.regOtpSent) {
      this.isSendingOtp = true;
      this.errorMessage = '';
      this.successMessage = '';
      this.authService.sendRegisterMobileOtp(cleanPhone).subscribe({
        next: res => {
          this.isSendingOtp = false;
          this.regOtpSent = true;
          this.startResendCooldown(res?.data?.cooldownSeconds || 60);
          this.successMessage = res?.message || `Verification OTP sent to +91 ${cleanPhone}. Enter the 6-digit code below.`;
        },
        error: err => {
          this.isSendingOtp = false;
          const retrySec = err?.error?.data?.retryAfterSeconds;
          if (retrySec) this.startResendCooldown(Number(retrySec));
          this.errorMessage = err.error?.message || 'Failed to send mobile verification OTP. Please try again.';
        }
      });
      return;
    }

    const cleanOtp = (this.regOtp || '').trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      this.errorMessage = 'Please enter the 6-digit OTP sent to your mobile number.';
      return;
    }

    this.isLoading = true;
    this.errorMessage = '';

    const payload = {
      email: this.regEmail.trim() ? this.regEmail.trim().toLowerCase() : undefined,
      password: this.regPassword,
      firstName: this.regFirstName.trim(),
      lastName: this.regLastName ? this.regLastName.trim() : undefined,
      phone: cleanPhone,
      otp: cleanOtp
    };

    this.authService.register(payload).subscribe({
      next: () => {
        this.cartService.mergeCartOnLogin().subscribe({
          next: () => {
            this.isLoading = false;
            this.growthService.notifyCustomerLoggedIn();
            this.router.navigateByUrl(this.returnUrl);
          },
          error: () => {
            this.isLoading = false;
            this.growthService.notifyCustomerLoggedIn();
            this.router.navigateByUrl(this.returnUrl);
          }
        });
      },
      error: err => {
        this.isLoading = false;
        this.errorMessage = err.error?.message || err.message || 'Registration failed. Please verify your details.';
      }
    });
  }
}
