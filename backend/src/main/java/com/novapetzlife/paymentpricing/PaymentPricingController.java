package com.novapetzlife.paymentpricing;

import com.novapetzlife.common.ApiResponse;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;

@RestController
@RequestMapping("/api/v1")
public class PaymentPricingController {

    private final PaymentPricingService paymentPricingService;

    public PaymentPricingController(PaymentPricingService paymentPricingService) {
        this.paymentPricingService = paymentPricingService;
    }

    @GetMapping("/payment-pricing/public")
    public ResponseEntity<ApiResponse<PaymentPricingConfig>> getPublicConfig() {
        return ResponseEntity.ok(ApiResponse.ok("Payment pricing config retrieved", paymentPricingService.getConfig()));
    }

    @GetMapping("/payment-pricing/preview")
    public ResponseEntity<ApiResponse<PaymentPricingService.PaymentPricingPreview>> previewPricing(
            @RequestParam(defaultValue = "1000") BigDecimal amount) {
        return ResponseEntity.ok(ApiResponse.ok("Payment pricing preview calculated", paymentPricingService.preview(amount)));
    }

    @GetMapping("/admin/payment-pricing")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<PaymentPricingConfig>> getAdminConfig() {
        return ResponseEntity.ok(ApiResponse.ok("Admin payment pricing config retrieved", paymentPricingService.getConfig()));
    }

    @PutMapping("/admin/payment-pricing")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<PaymentPricingConfig>> updateConfig(
            @Valid @RequestBody PaymentPricingService.PaymentPricingUpdateRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Payment pricing config updated", paymentPricingService.updateConfig(request)));
    }
}
