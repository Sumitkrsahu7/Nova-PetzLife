import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { CartService, Cart } from '../../core/services/cart.service';
import { AuthService } from '../../core/services/auth.service';
import { DeliveryService, DeliveryEligibility, DeliverySlot, DeliverySlotsMeta } from '../../core/services/delivery.service';
import { OrderService, CheckoutPayload } from '../../core/services/order.service';
import { ReturnService } from '../../core/services/return.service';
import { PaymentService } from '../../core/services/payment.service';
import { PromotionService, Coupon } from '../../core/services/promotion.service';
import { StorefrontGrowthService } from '../../core/services/storefront-growth.service';
import { BackButtonComponent } from '../../components/back-button/back-button.component';
import { environment } from '../../../environments/environment';

export interface SavedAddress {
  id?: number;
  recipientName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  landmark?: string;
  city: string;
  state: string;
  postalCode: string;
  latitude?: number;
  longitude?: number;
  isDefault?: boolean;
}

@Component({
  selector: 'app-checkout',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, BackButtonComponent],
  templateUrl: './checkout.component.html',
  styleUrls: ['./checkout.component.scss']
})
export class CheckoutComponent implements OnInit {
  readonly shopAddress = environment.shopAddress;
  cart: Cart | null = null;
  slots: DeliverySlot[] = [];
  slotsMeta: DeliverySlotsMeta | null = null;
  selectedDeliveryDate = '';
  slotBannerMessage = '';
  eligibility: DeliveryEligibility | null = null;

  // Address Selection & Management
  savedAddresses: SavedAddress[] = [];
  selectedAddressId: number | null = null;
  useNewAddress = false;
  saveAddressToProfile = true;
  isLoadingAddresses = false;

  // Promotions & Coupon Management
  activeCoupons: Coupon[] = [];
  couponCodeInput = '';
  appliedCouponCode: string | null = null;
  discountAmount = 0;
  couponValidationMessage = '';
  couponSuccessMessage = '';
  isApplyingCoupon = false;
  eligibleSubtotal = 0;
  couponCategoryName: string | null = null;
  discountedProductValue = 0;
  taxAmount = 0;
  totalCgst = 0;
  totalSgst = 0;
  totalIgst = 0;
  exclusiveTaxToAdd = 0;

  // Dynamic Quantity Discount, Welcome Offer & COD/UPI Pricing
  quantityDiscount = 0;
  appliedQuantityRules: string[] = [];
  welcomeDiscount = 0;
  codFee = 0;
  availableCodFee = 0;
  codChargeEnabled = false;
  codLabel = 'Cash on Delivery Handling Fee';
  upiPayablePreview = 0;
  codPayablePreview = 0;

  isCheckingDelivery = false;
  isSubmitting = false;
  isVerifyingPayment = false;
  errorMessage = '';
  paymentStateNotice = '';
  pendingOrderNumber: string | null = null;

  // Form Fields
  recipientName = '';
  phone = '';
  email = '';
  addressLine1 = '';
  addressLine2 = '';
  landmark = '';
  city = 'Thiruvananthapuram';
  state = 'Kerala';
  postalCode = '695004';

  // Coordinate Selection (Defaults to Pattom ~1.1 km from our store)
  latitude = 8.5244;
  longitude = 76.9442;

  selectedSlot = '';
  paymentMethod = 'RAZORPAY'; // Default to Online Payment (₹0 COD fee until COD is selected)
  orderNotes = '';

  // Trivandrum Popular Neighbourhood Presets
  trivandrumLocations = [
    { name: 'Pattom Junction', lat: 8.5244, lon: 76.9442, pin: '695004' },
    { name: 'Kowdiar Palace', lat: 8.5241, lon: 76.9602, pin: '695003' },
    { name: 'Ambalamukku', lat: 8.5320, lon: 76.9550, pin: '695005' },
    { name: 'Palayam / Statue', lat: 8.5020, lon: 76.9500, pin: '695001' },
    { name: 'Sasthamangalam', lat: 8.5140, lon: 76.9740, pin: '695010' },
    { name: 'Technopark / Kazhakkoottam', lat: 8.5583, lon: 76.8812, pin: '695581' }
  ];

  constructor(
    public cartService: CartService,
    private authService: AuthService,
    private http: HttpClient,
    private deliveryService: DeliveryService,
    private orderService: OrderService,
    private returnService: ReturnService,
    private paymentService: PaymentService,
    private promotionService: PromotionService,
    private growthService: StorefrontGrowthService,
    private router: Router
  ) {}

  ngOnInit(): void {
    const pendingOfferCoupon = this.growthService.getOfferCoupon();
    if (pendingOfferCoupon && !this.couponCodeInput) {
      this.couponCodeInput = pendingOfferCoupon;
    }

    this.cartService.cart$.subscribe(cart => {
      this.cart = cart;
      if (cart && cart.items.length > 0) {
        this.runDeliveryCheck();
        const codeToCheck = this.appliedCouponCode || this.growthService.getOfferCoupon();
        if (codeToCheck) {
          this.applyCoupon(codeToCheck);
        } else {
          this.refreshServerPricingPreview();
        }
      }
    });

    this.cartService.loadCart().subscribe();
    this.loadSavedAddresses();
    this.loadActiveCoupons();

    this.loadDeliverySlots();
  }

  loadDeliverySlots(date?: string): void {
    this.deliveryService.getSlots(date).subscribe(res => {
      if (res?.success && res.data) {
        this.slots = res.data;
        if (res.meta) {
          this.slotsMeta = res.meta;
          this.selectedDeliveryDate = res.meta.selectedDate;
          if (res.meta.allTodayExpired) {
            this.slotBannerMessage = "Today's delivery windows have ended. Your order will be scheduled for tomorrow.";
          } else if (this.selectedDeliveryDate === res.meta.tomorrowDate) {
            this.slotBannerMessage = "Your order will be delivered tomorrow. Please choose an available delivery window.";
          } else {
            this.slotBannerMessage = res.meta.bannerMessage || '';
          }
        }
        const firstValid = this.slots.find(s => s.isAvailableForSelectedDate !== false);
        if (firstValid) {
          const curValid = this.slots.find(s => s.slotName === this.selectedSlot && s.isAvailableForSelectedDate !== false);
          if (!curValid) {
            this.selectedSlot = firstValid.slotName;
          }
        } else {
          this.selectedSlot = '';
        }
      }
    });
  }

  selectDeliveryDate(date: string): void {
    if (!date || date === this.selectedDeliveryDate) return;
    if (this.slotsMeta && date === this.slotsMeta.todayDate && !this.slotsMeta.hasTodaySlots) {
      return;
    }
    this.loadDeliverySlots(date);
  }

  loadSavedAddresses(): void {
    this.isLoadingAddresses = true;
    this.http.get<any>(`${environment.apiUrl}/customer/addresses`).subscribe({
      next: res => {
        this.isLoadingAddresses = false;
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          this.savedAddresses = res.data;
          const defaultAddr = this.savedAddresses.find(a => a.isDefault) || this.savedAddresses[0];
          this.selectSavedAddress(defaultAddr);
        } else {
          this.savedAddresses = [];
          this.useNewAddress = true;
          this.prefillUserProfile();
        }
      },
      error: () => {
        this.isLoadingAddresses = false;
        this.savedAddresses = [];
        this.useNewAddress = true;
        this.prefillUserProfile();
      }
    });
  }

  selectSavedAddress(addr: SavedAddress): void {
    this.selectedAddressId = addr.id || null;
    this.useNewAddress = false;
    this.recipientName = addr.recipientName || '';
    this.phone = addr.phone || '';
    this.addressLine1 = addr.addressLine1 || '';
    this.addressLine2 = addr.addressLine2 || '';
    this.landmark = addr.landmark || '';
    this.city = addr.city || 'Thiruvananthapuram';
    this.state = addr.state || 'Kerala';
    this.postalCode = addr.postalCode || '695004';
    if (addr.latitude != null && addr.longitude != null) {
      this.latitude = Number(addr.latitude);
      this.longitude = Number(addr.longitude);
    }
    this.runDeliveryCheck();
  }

  switchToNewAddress(): void {
    this.useNewAddress = true;
    this.selectedAddressId = null;
    this.prefillUserProfile();
    this.runDeliveryCheck();
  }

  cancelNewAddress(): void {
    if (this.savedAddresses.length > 0) {
      this.useNewAddress = false;
      const defaultAddr = this.savedAddresses.find(a => a.isDefault) || this.savedAddresses[0];
      this.selectSavedAddress(defaultAddr);
    }
  }

  verifyAndSaveNewAddress(): void {
    this.errorMessage = '';
    if (!this.recipientName.trim() || !this.phone.trim() || !this.addressLine1.trim() || !this.postalCode.trim()) {
      this.errorMessage = 'Please fill in Full Name, Phone Number, Street Address, and PIN Code.';
      return;
    }
    this.runDeliveryCheck();
    if (this.saveAddressToProfile && this.authService.isAuthenticated()) {
      this.http.post<any>(`${environment.apiUrl}/customer/addresses`, {
        recipientName: this.recipientName.trim(),
        phone: this.phone.trim(),
        addressLine1: this.addressLine1.trim(),
        addressLine2: this.addressLine2.trim() || undefined,
        landmark: this.landmark.trim() || undefined,
        city: this.city.trim() || 'Thiruvananthapuram',
        state: this.state.trim() || 'Kerala',
        postalCode: this.postalCode.trim(),
        latitude: this.latitude,
        longitude: this.longitude,
        isDefault: this.savedAddresses.length === 0
      }).subscribe({
        next: (res: any) => {
          if (res?.success && res.data) {
            this.savedAddresses.unshift(res.data);
            this.selectedAddressId = res.data.id;
            this.useNewAddress = false;
          }
        },
        error: () => {}
      });
    }
  }

  prefillUserProfile(): void {
    const user = this.authService.getCurrentUser();
    if (user) {
      if (!this.recipientName) {
        this.recipientName = `${user.firstName || ''} ${user.lastName || ''}`.trim();
      }
      if (!this.phone && user.phone) {
        this.phone = user.phone;
      }
      if (!this.email && user.email) {
        this.email = user.email;
      }
    }
  }

  get isAddressValid(): boolean {
    if (this.isCheckingDelivery) return false;
    if (this.eligibility && !this.eligibility.isEligible) return false;

    if (!this.useNewAddress && this.selectedAddressId !== null) {
      return true;
    }

    const cleanPhone = (this.phone || '').replace(/\D/g, '');
    const hasName = !!this.recipientName && this.recipientName.trim().length >= 2;
    const hasPhone = cleanPhone.length >= 10;
    const hasLine1 = !!this.addressLine1 && this.addressLine1.trim().length >= 3;
    const hasCity = !!this.city && this.city.trim().length >= 2;
    const hasState = !!this.state && this.state.trim().length >= 2;
    const hasPin = !!this.postalCode && this.postalCode.trim().length >= 6;

    return hasName && hasPhone && hasLine1 && hasCity && hasState && hasPin;
  }

  loadActiveCoupons(): void {
    this.promotionService.getActiveCoupons().subscribe({
      next: res => {
        const regularCoupons = (res?.success && Array.isArray(res.data)) ? res.data : [];
        this.activeCoupons = regularCoupons;
        this.growthService.getWelcomeEligibility(this.cart?.subtotal || 0).subscribe({
          next: wRes => {
            const w = wRes?.data;
            if (w?.eligible && w.couponCode) {
              const alreadyListed = this.activeCoupons.some(
                c => String(c.code || '').toUpperCase() === String(w.couponCode).toUpperCase()
              );
              if (!alreadyListed) {
                this.activeCoupons = [
                  {
                    id: -1,
                    code: w.couponCode,
                    description: w.description || `First-time customer welcome offer (${w.discountPercentage}% OFF, no min order)`,
                    discountType: 'PERCENTAGE',
                    discountValue: w.discountPercentage,
                    minOrderValue: 0,
                    maxDiscountAmount: undefined,
                    categoryName: undefined,
                  } as any,
                  ...this.activeCoupons,
                ];
              }
            }
          },
          error: () => {}
        });
      },
      error: () => {
        this.activeCoupons = [];
      }
    });
  }

  applyCoupon(codeToApply?: string): void {
    const code = (codeToApply || this.couponCodeInput).trim().toUpperCase();
    if (!code) {
      this.couponValidationMessage = 'Please enter a coupon code';
      this.couponSuccessMessage = '';
      return;
    }

    const subtotal = this.cart ? this.cart.subtotal : 0;
    if (subtotal <= 0) {
      this.couponValidationMessage = 'Cart is empty';
      return;
    }

    this.isApplyingCoupon = true;
    this.couponValidationMessage = '';
    this.couponSuccessMessage = '';

    this.growthService.validateCoupon(code).subscribe({
      next: res => {
        this.isApplyingCoupon = false;
        if (res?.success && res.data?.valid) {
          this.appliedCouponCode = res.data.code;
          this.discountAmount = res.data.discountAmount || 0;
          this.eligibleSubtotal = res.data.eligibleSubtotal ?? subtotal;
          this.couponCategoryName = res.data.categoryName || null;
          this.couponSuccessMessage = `Coupon "${res.data.code}" applied! You save ₹${this.discountAmount.toFixed(2)}` +
            (this.couponCategoryName ? ` on ${this.couponCategoryName} (₹${this.eligibleSubtotal.toFixed(2)} eligible)` : '');
          this.couponValidationMessage = '';
          this.couponCodeInput = res.data.code;
          this.growthService.setOfferCoupon(res.data.code);
          this.growthService.dismissDailyOfferByCode(res.data.code);
          this.refreshServerPricingPreview();
        } else {
          this.couponValidationMessage = res?.data?.message || 'Invalid or expired coupon';
          this.appliedCouponCode = null;
          this.discountAmount = 0;
          this.eligibleSubtotal = 0;
          this.couponCategoryName = null;
          this.refreshServerPricingPreview();
        }
      },
      error: err => {
        this.isApplyingCoupon = false;
        this.couponValidationMessage = err.error?.message || 'Could not validate coupon code';
        this.appliedCouponCode = null;
        this.discountAmount = 0;
        this.eligibleSubtotal = 0;
        this.couponCategoryName = null;
        this.refreshServerPricingPreview();
      }
    });
  }

  removeCoupon(): void {
    this.appliedCouponCode = null;
    this.discountAmount = 0;
    this.eligibleSubtotal = 0;
    this.couponCategoryName = null;
    this.couponCodeInput = '';
    this.couponSuccessMessage = '';
    this.couponValidationMessage = '';
    this.growthService.setOfferCoupon(null);
    this.refreshServerPricingPreview();
  }

  selectPreset(loc: any): void {
    this.latitude = loc.lat;
    this.longitude = loc.lon;
    this.postalCode = loc.pin;
    this.runDeliveryCheck();
  }

  runDeliveryCheck(): void {
    this.isCheckingDelivery = true;
    this.errorMessage = '';
    const subtotal = this.cart ? this.cart.subtotal : 0;

    this.deliveryService.checkEligibility(this.latitude, this.longitude, subtotal, this.postalCode).subscribe({
      next: res => {
        this.isCheckingDelivery = false;
        if (res?.success) {
          this.eligibility = res.data;
        }
      },
      error: err => {
        this.isCheckingDelivery = false;
        this.errorMessage = err.error?.message || 'Could not verify delivery eligibility';
      }
    });
  }

  get deliveryFee(): number {
    return this.eligibility ? this.eligibility.deliveryCharge : 50;
  }

  get totalPayable(): number {
    if (!this.cart) return 0;
    const base = Math.max(
      0,
      this.cart.subtotal - this.welcomeDiscount - this.discountAmount + this.exclusiveTaxToAdd + this.deliveryFee
    );
    const activeCodFee = (this.paymentMethod === 'COD' && this.codChargeEnabled) ? this.codFee : 0;
    return base + activeCodFee;
  }

  onPaymentMethodChange(): void {
    this.codFee = this.paymentMethod === 'COD' && this.codChargeEnabled ? this.availableCodFee : 0;
    this.refreshServerPricingPreview();
  }

  refreshServerPricingPreview(): void {
    this.growthService.getCartPricingPreview(
      this.cartService.getSessionToken(),
      this.appliedCouponCode || undefined,
      this.paymentMethod === 'COD' ? 'COD' : 'UPI',
      this.state || 'Kerala'
    ).subscribe({
      next: res => {
        const d = res?.data;
        if (d) {
          this.quantityDiscount = 0;
          this.appliedQuantityRules = [];
          this.discountAmount = Number(d.couponDiscount || 0);
          this.welcomeDiscount = Number(d.welcomeDiscount || 0);
          this.discountedProductValue = Number(d.discountedProductValue ?? Math.max(0, (this.cart?.subtotal || 0) - this.discountAmount - this.welcomeDiscount));
          this.taxAmount = Number(d.taxAmount || 0);
          this.totalCgst = Number(d.totalCgst || 0);
          this.totalSgst = Number(d.totalSgst || 0);
          this.totalIgst = Number(d.totalIgst || 0);
          this.exclusiveTaxToAdd = Number(d.exclusiveTaxToAdd || 0);
          this.availableCodFee = Number(d.codFee || 0);
          this.codChargeEnabled = Boolean(d.codChargeEnabled);
          this.codFee = this.paymentMethod === 'COD' && this.codChargeEnabled
            ? Number(d.selectedPaymentFee ?? d.codFee ?? 0)
            : 0;
          this.codLabel = d.codLabel || 'Cash on Delivery Handling Fee';
          this.upiPayablePreview = Number(d.upiPayable || 0) + this.deliveryFee;
          this.codPayablePreview = Number(d.codPayable || 0) + this.deliveryFee;
        }
      },
      error: () => {}
    });
  }

  placeOrder(): void {
    if (this.pendingOrderNumber && this.paymentMethod === 'RAZORPAY') {
      this.isSubmitting = true;
      this.errorMessage = '';
      this.paymentStateNotice = '';
      this.initiateRazorpayPayment(this.pendingOrderNumber);
      return;
    }

    if (!this.isAddressValid) {
      if (this.eligibility && !this.eligibility.isEligible) {
        this.errorMessage = 'Sorry, delivery is not currently available at this location. Please choose a serviceable delivery address within our 20 km radius.';
      } else {
        this.errorMessage = 'Please select or complete a valid delivery address with all required fields (Recipient Name, 10-digit Phone, Address Line 1, City, State, and 6-digit PIN code).';
      }
      return;
    }

    this.isSubmitting = true;
    this.errorMessage = '';
    this.paymentStateNotice = '';

    // If customer had an initiated Razorpay order and is now switching to Cash on Delivery:
    // Safely cancel the old pending order first so its inventory is released back to the shop.
    // FAIL-CLOSED REQUIREMENT: Proceed with COD order creation ONLY after backend confirms CANCELLED.
    if (this.pendingOrderNumber && this.paymentMethod === 'COD') {
      const oldOrderNumber = this.pendingOrderNumber;
      this.isSubmitting = true;
      this.errorMessage = '';
      this.paymentStateNotice = `Cancelling previous online payment attempt for Order #${oldOrderNumber} to release held stock...`;

      this.returnService.cancelOrder(oldOrderNumber, 'Switched to Cash on Delivery during checkout').subscribe({
        next: (res) => {
          // Verify backend confirms the order status is CANCELLED (releases inventory)
          if (res?.success && res.data && res.data.orderStatus === 'CANCELLED') {
            this.pendingOrderNumber = null;
            this.paymentStateNotice = '';
            this.proceedWithOrderCreation();
          } else {
            // Fail closed: Do NOT proceed if final status is not confirmed as CANCELLED
            this.isSubmitting = false;
            this.paymentStateNotice = '';
            this.errorMessage = `Could not verify cancellation of previous Order #${oldOrderNumber}. Please retry switching to COD or complete payment via Razorpay.`;
          }
        },
        error: (err) => {
          // Fail closed: Do NOT proceed if cancellation request fails. Preserve pendingOrderNumber!
          this.isSubmitting = false;
          this.paymentStateNotice = '';
          this.errorMessage = err.error?.message || `Failed to cancel pending Order #${oldOrderNumber}. Cannot create Cash on Delivery order while inventory is held for the online order. Please retry or continue payment via Razorpay.`;
        }
      });
      return;
    }

    this.proceedWithOrderCreation();
  }

  private proceedWithOrderCreation(): void {
    // If customer entered a new address and chose to save to profile
    if (this.useNewAddress && this.saveAddressToProfile) {
      const newAddressPayload = {
        recipientName: this.recipientName.trim(),
        phone: this.phone.trim(),
        addressLine1: this.addressLine1.trim(),
        addressLine2: this.addressLine2.trim() || undefined,
        landmark: this.landmark.trim() || undefined,
        city: this.city.trim(),
        state: this.state.trim(),
        postalCode: this.postalCode.trim(),
        latitude: this.latitude,
        longitude: this.longitude,
        isDefault: this.savedAddresses.length === 0
      };

      this.http.post<any>(`${environment.apiUrl}/customer/addresses`, newAddressPayload).subscribe({
        next: addrRes => {
          const newAddressId = addrRes?.data?.id;
          this.executeCheckout(newAddressId);
        },
        error: () => {
          // Even if saving to profile fails, proceed with the inline address in checkout
          this.executeCheckout(undefined);
        }
      });
    } else {
      this.executeCheckout(!this.useNewAddress && this.selectedAddressId ? this.selectedAddressId : undefined);
    }
  }

  private executeCheckout(addressId?: number): void {
    const payload: CheckoutPayload = {
      cartId: this.cart?.id,
      sessionToken: this.cartService.getSessionToken(),
      guestEmail: this.email.trim() || undefined,
      guestPhone: this.phone.trim(),
      guestFirstName: this.recipientName.split(' ')[0] || 'Customer',
      guestLastName: this.recipientName.split(' ').slice(1).join(' ') || '',
      addressId: addressId,
      deliveryAddress: !addressId ? {
        recipientName: this.recipientName.trim(),
        phone: this.phone.trim(),
        addressLine1: this.addressLine1.trim(),
        addressLine2: this.addressLine2.trim() || undefined,
        landmark: this.landmark.trim() || undefined,
        city: this.city.trim(),
        state: this.state.trim(),
        postalCode: this.postalCode.trim(),
        latitude: this.latitude,
        longitude: this.longitude,
        isDefault: this.savedAddresses.length === 0
      } : undefined,
      latitude: this.latitude,
      longitude: this.longitude,
      deliverySlot: this.selectedSlot,
      deliveryDate: this.selectedDeliveryDate || undefined,
      paymentMethod: this.paymentMethod,
      couponCode: this.appliedCouponCode || undefined,
      notes: this.orderNotes.trim() || undefined
    };

    this.orderService.checkout(payload).subscribe({
      next: res => {
        if (res?.success && res.data) {
          const orderNumber = res.data.orderNumber;

          if (this.paymentMethod === 'RAZORPAY') {
            this.pendingOrderNumber = orderNumber;
            this.initiateRazorpayPayment(orderNumber);
          } else {
            // Cash on Delivery
            this.isSubmitting = false;
            this.cartService.clearCart().subscribe();
            this.router.navigate(['/invoice', orderNumber]);
          }
        }
      },
      error: err => {
        this.isSubmitting = false;
        this.errorMessage = err.error?.message || 'Failed to place order. Please try again.';
      }
    });
  }

  private initiateRazorpayPayment(orderNumber: string): void {
    this.paymentService.createPaymentOrder(orderNumber).subscribe({
      next: payRes => {
        if (payRes?.success && payRes.data) {
          const paymentOrder = payRes.data;

          if (paymentOrder.simulated) {
            this.isSubmitting = false;
            this.simPaymentOrder = paymentOrder;
            this.showSimPaymentModal = true;
            return;
          }

          if (typeof (window as any).Razorpay !== 'undefined') {
            const options = {
              key: paymentOrder.keyId,
              amount: paymentOrder.amountInPaise ?? (paymentOrder as any).amountPaise,
              currency: paymentOrder.currency,
              name: 'NOVA PETZLIFE',
              description: `Payment for Order #${orderNumber}`,
              order_id: paymentOrder.razorpayOrderId ?? (paymentOrder as any).gatewayOrderId,
              prefill: {
                name: paymentOrder.customerName,
                email: paymentOrder.customerEmail,
                contact: paymentOrder.customerPhone
              },
              theme: {
                color: '#248B58'
              },
              handler: (response: any) => {
                this.verifyAndRedirect(
                  orderNumber,
                  response.razorpay_order_id,
                  response.razorpay_payment_id,
                  response.razorpay_signature
                );
              },
              modal: {
                ondismiss: () => {
                  this.isSubmitting = false;
                  this.paymentStateNotice = `Payment window was closed for Order #${orderNumber}. Your items remain reserved. Click "Retry Online Payment" to try again or switch to Cash on Delivery.`;
                }
              }
            };
            try {
              const rzp = new (window as any).Razorpay(options);
              rzp.on('payment.failed', (resp: any) => {
                this.isSubmitting = false;
                this.errorMessage = resp.error?.description || 'Payment was declined by your bank or gateway. Please retry or choose a different payment method.';
              });
              rzp.open();
            } catch (err: any) {
              this.isSubmitting = false;
              this.errorMessage = 'Failed to open Razorpay payment window: ' + (err?.message || err);
            }
          } else {
            this.isSubmitting = false;
            this.errorMessage = 'Razorpay payment SDK is not available. Please disable any ad-blockers or content filters blocking checkout.razorpay.com and refresh.';
          }
        }
      },
      error: err => {
        this.isSubmitting = false;
        this.errorMessage = err.error?.message || 'Could not initiate Razorpay payment. Please try again.';
      }
    });
  }

  showSimPaymentModal = false;
  simPaymentOrder: any = null;
  isSimProcessing = false;

  completeSimulatedPayment(outcome: 'SUCCESS' | 'FAILED'): void {
    if (!this.simPaymentOrder || this.isSimProcessing) return;
    const ord = this.simPaymentOrder;
    const orderNumber = ord.orderNumber;
    const gwOrderId = ord.razorpayOrderId ?? ord.gatewayOrderId;
    const simPayId = `sim_pay_${Date.now()}`;

    this.isSimProcessing = true;
    this.errorMessage = '';
    this.paymentStateNotice = '';

    this.paymentService.verifyPayment({
      orderNumber,
      razorpayOrderId: gwOrderId,
      razorpayPaymentId: simPayId,
      razorpaySignature: 'SIMULATED',
      simulated: true,
      outcome,
      simAuthToken: ord.simAuthToken,
      failureReason: outcome === 'FAILED' ? 'Simulated payment declined by test user.' : undefined
    }).subscribe({
      next: res => {
        this.isSimProcessing = false;
        this.showSimPaymentModal = false;
        this.simPaymentOrder = null;
        if (outcome === 'SUCCESS' && res?.success && res?.data?.paymentStatus === 'PAID') {
          this.cartService.clearCart().subscribe();
          this.router.navigate(['/invoice', orderNumber]);
        } else {
          this.errorMessage = res?.data?.failureReason || 'Simulated payment failed. Your order remains reserved; please retry payment or switch to COD.';
        }
      },
      error: err => {
        this.isSimProcessing = false;
        this.showSimPaymentModal = false;
        this.simPaymentOrder = null;
        this.errorMessage = err?.error?.message || 'Simulated payment could not be processed. Please try again.';
      }
    });
  }

  cancelSimulatedPayment(): void {
    const orderNumber = this.simPaymentOrder?.orderNumber || this.pendingOrderNumber;
    this.showSimPaymentModal = false;
    this.simPaymentOrder = null;
    this.isSubmitting = false;
    if (orderNumber) {
      this.paymentStateNotice = `Payment window was closed for Order #${orderNumber}. Your items remain reserved. Click "Retry Online Payment" to try again or switch to Cash on Delivery.`;
    }
  }

  private verifyAndRedirect(orderNumber: string, razorpayOrderId: string, razorpayPaymentId: string, razorpaySignature: string): void {
    this.isVerifyingPayment = true;
    this.errorMessage = '';
    this.paymentStateNotice = 'Verifying your payment securely with the gateway. Please do not refresh or close this window...';

    this.paymentService.verifyPayment({
      orderNumber,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature
    }).subscribe({
      next: () => {
        this.isSubmitting = false;
        this.isVerifyingPayment = false;
        this.cartService.clearCart().subscribe();
        this.router.navigate(['/invoice', orderNumber]);
      },
      error: err => {
        this.isSubmitting = false;
        this.isVerifyingPayment = false;
        this.paymentStateNotice = '';
        this.errorMessage = err.error?.message || 'Payment signature verification failed. If your bank account was debited, your order will be confirmed automatically via webhook within a few minutes.';
      }
    });
  }
}

