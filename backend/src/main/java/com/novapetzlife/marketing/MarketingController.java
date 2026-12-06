package com.novapetzlife.marketing;

import com.novapetzlife.common.ApiResponse;
import com.novapetzlife.customer.Customer;
import com.novapetzlife.customer.CustomerService;
import com.novapetzlife.security.ClientIpUtil;
import com.novapetzlife.user.User;
import com.novapetzlife.user.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1")
public class MarketingController {

    private final MarketingService marketingService;
    private final CustomerService customerService;
    private final UserRepository userRepository;

    public MarketingController(
            MarketingService marketingService,
            CustomerService customerService,
            UserRepository userRepository) {
        this.marketingService = marketingService;
        this.customerService = customerService;
        this.userRepository = userRepository;
    }

    private Customer resolveAuthenticatedCustomer(Authentication authentication) {
        User user = userRepository.findByEmail(authentication.getName().toLowerCase().trim())
                .orElseThrow(() -> new IllegalArgumentException("Authenticated user not found"));
        return customerService.getOrCreateCustomerForUser(user);
    }

    // --- Customer Consent & Push Endpoints ---

    @GetMapping("/customer/marketing/consent")
    public ResponseEntity<ApiResponse<CustomerMarketingConsent>> getMyConsent(Authentication authentication) {
        Customer customer = resolveAuthenticatedCustomer(authentication);
        return ResponseEntity.ok(ApiResponse.ok("Marketing consent retrieved", marketingService.getOrDefaultConsent(customer.getId())));
    }

    @PutMapping("/customer/marketing/consent")
    public ResponseEntity<ApiResponse<CustomerMarketingConsent>> updateMyConsent(
            Authentication authentication,
            @Valid @RequestBody MarketingService.ConsentUpdateRequest request,
            HttpServletRequest httpRequest) {
        Customer customer = resolveAuthenticatedCustomer(authentication);
        String ip = ClientIpUtil.getClientIp(httpRequest);
        return ResponseEntity.ok(ApiResponse.ok("Marketing preferences updated",
                marketingService.updateConsent(customer, request, ip)));
    }

    @PostMapping("/customer/marketing/whatsapp/withdraw")
    public ResponseEntity<ApiResponse<CustomerMarketingConsent>> withdrawWhatsApp(Authentication authentication) {
        Customer customer = resolveAuthenticatedCustomer(authentication);
        return ResponseEntity.ok(ApiResponse.ok("WhatsApp marketing consent withdrawn",
                marketingService.withdrawWhatsAppConsent(customer)));
    }

    @PostMapping("/customer/marketing/push-subscribe")
    public ResponseEntity<ApiResponse<PushSubscription>> subscribePush(
            Authentication authentication,
            @Valid @RequestBody MarketingService.PushSubscribeRequest request) {
        Customer customer = resolveAuthenticatedCustomer(authentication);
        return ResponseEntity.ok(ApiResponse.ok("Push notification subscription saved",
                marketingService.registerPushSubscription(customer, request)));
    }

    @PostMapping("/customer/marketing/push-unsubscribe")
    public ResponseEntity<ApiResponse<Void>> unsubscribePush(
            Authentication authentication,
            @RequestBody Map<String, String> body) {
        Customer customer = resolveAuthenticatedCustomer(authentication);
        marketingService.deactivatePushSubscription(customer, body != null ? body.get("endpoint") : null);
        return ResponseEntity.ok(ApiResponse.ok("Push subscription deactivated", null));
    }

    @PostMapping("/customer/marketing/push/disable")
    public ResponseEntity<ApiResponse<CustomerMarketingConsent>> disablePush(Authentication authentication) {
        Customer customer = resolveAuthenticatedCustomer(authentication);
        return ResponseEntity.ok(ApiResponse.ok("Browser push notifications disabled",
                marketingService.disablePushNotifications(customer)));
    }

    // --- Admin Segmentation & Campaign Endpoints ---

    @GetMapping("/admin/marketing/segments")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<List<MarketingService.SegmentedCustomerDto>>> getSegments(
            @RequestParam(required = false) String petType,
            @RequestParam(required = false) String dietaryPreference,
            @RequestParam(defaultValue = "false") Boolean whatsappOnly,
            @RequestParam(defaultValue = "false") Boolean pushOnly) {
        return ResponseEntity.ok(ApiResponse.ok("Customer segments retrieved",
                marketingService.segmentCustomers(petType, dietaryPreference, whatsappOnly, pushOnly)));
    }

    @GetMapping("/admin/marketing/campaigns")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<List<MarketingCampaign>>> getCampaigns() {
        return ResponseEntity.ok(ApiResponse.ok("Campaign history retrieved", marketingService.getCampaignHistory()));
    }

    @PostMapping("/admin/marketing/campaigns/send")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<MarketingCampaign>> sendCampaign(
            Authentication authentication,
            @Valid @RequestBody MarketingService.SendCampaignRequest request) {
        String adminEmail = authentication != null ? authentication.getName() : "admin";
        return ResponseEntity.ok(ApiResponse.ok("Campaign dispatched", marketingService.sendTargetedCampaign(request, adminEmail)));
    }

    @DeleteMapping("/admin/marketing/push/cleanup")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<Map<String, Long>>> cleanupExpiredPush() {
        long removed = marketingService.cleanupExpiredSubscriptions();
        return ResponseEntity.ok(ApiResponse.ok("Expired push subscriptions cleaned up", Map.of("removedCount", removed)));
    }
}
