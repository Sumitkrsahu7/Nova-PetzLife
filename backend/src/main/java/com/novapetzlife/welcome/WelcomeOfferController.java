package com.novapetzlife.welcome;

import com.novapetzlife.common.ApiResponse;
import com.novapetzlife.customer.Customer;
import com.novapetzlife.customer.CustomerService;
import com.novapetzlife.user.User;
import com.novapetzlife.user.UserRepository;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/v1")
public class WelcomeOfferController {

    private final WelcomeOfferService welcomeOfferService;
    private final CustomerService customerService;
    private final UserRepository userRepository;

    public WelcomeOfferController(
            WelcomeOfferService welcomeOfferService,
            CustomerService customerService,
            UserRepository userRepository) {
        this.welcomeOfferService = welcomeOfferService;
        this.customerService = customerService;
        this.userRepository = userRepository;
    }

    private Customer resolveAuthenticatedCustomer(Authentication authentication) {
        User user = userRepository.findByEmail(authentication.getName().toLowerCase().trim())
                .orElseThrow(() -> new IllegalArgumentException("Authenticated user not found"));
        return customerService.getOrCreateCustomerForUser(user);
    }

    @GetMapping("/welcome-offer/public")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getPublicWelcomeOffer() {
        WelcomeOfferConfig cfg = welcomeOfferService.getConfig();
        boolean active = cfg.isCurrentlyValid(Instant.now());
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("isEnabled", active);
        payload.put("offerMode", cfg.getOfferMode());
        payload.put("discountPercentage", cfg.getDiscountPercentage());
        payload.put("couponCode", cfg.getCouponCode() != null ? cfg.getCouponCode() : "");
        payload.put("minPurchaseAmount", cfg.getMinPurchaseAmount());
        payload.put("maxDiscountAmount", cfg.getMaxDiscountAmount());
        payload.put("title", cfg.getTitle());
        payload.put("description", cfg.getDescription());
        return ResponseEntity.ok(ApiResponse.ok("Welcome offer retrieved", payload));
    }

    @GetMapping("/customer/welcome-offer/eligibility")
    public ResponseEntity<ApiResponse<WelcomeOfferService.WelcomeOfferEligibility>> checkEligibility(
            Authentication authentication,
            @RequestParam(defaultValue = "0") BigDecimal subtotal) {
        Customer customer = resolveAuthenticatedCustomer(authentication);
        return ResponseEntity.ok(ApiResponse.ok(
                "Welcome offer eligibility checked",
                welcomeOfferService.checkEligibility(customer, subtotal)
        ));
    }

    @GetMapping("/admin/welcome-offer")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<WelcomeOfferConfig>> getAdminConfig() {
        return ResponseEntity.ok(ApiResponse.ok("Welcome offer config retrieved", welcomeOfferService.getConfig()));
    }

    @PutMapping("/admin/welcome-offer")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<WelcomeOfferConfig>> updateAdminConfig(
            @Valid @RequestBody WelcomeOfferService.WelcomeOfferUpdateRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Welcome offer config updated", welcomeOfferService.updateConfig(request)));
    }

    @GetMapping("/admin/welcome-offer/stats")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<WelcomeOfferService.WelcomeOfferStats>> getStats() {
        return ResponseEntity.ok(ApiResponse.ok("Welcome offer stats retrieved", welcomeOfferService.getStats()));
    }
}
