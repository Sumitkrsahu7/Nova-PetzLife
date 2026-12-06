package com.novapetzlife.discount;

import com.novapetzlife.common.ApiResponse;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class QuantityDiscountController {

    private final QuantityDiscountService discountService;

    public QuantityDiscountController(QuantityDiscountService discountService) {
        this.discountService = discountService;
    }

    @GetMapping("/discounts/quantity/active")
    public ResponseEntity<ApiResponse<List<QuantityDiscountRule>>> getActiveRules() {
        return ResponseEntity.ok(ApiResponse.ok("Active quantity discount tiers retrieved", discountService.getActiveRules()));
    }

    @GetMapping("/admin/quantity-discounts")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<List<QuantityDiscountRule>>> getAllRules() {
        return ResponseEntity.ok(ApiResponse.ok("All quantity discount rules retrieved", discountService.getAllRules()));
    }

    @PostMapping("/admin/quantity-discounts")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<QuantityDiscountRule>> createRule(
            @Valid @RequestBody QuantityDiscountService.QuantityDiscountRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Quantity discount rule created", discountService.createRule(request)));
    }

    @PutMapping("/admin/quantity-discounts/{id}")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<QuantityDiscountRule>> updateRule(
            @PathVariable Long id,
            @Valid @RequestBody QuantityDiscountService.QuantityDiscountRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Quantity discount rule updated", discountService.updateRule(id, request)));
    }

    @PatchMapping("/admin/quantity-discounts/{id}/toggle")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<QuantityDiscountRule>> toggleRule(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.ok("Quantity discount rule toggled", discountService.toggleRule(id)));
    }

    @DeleteMapping("/admin/quantity-discounts/{id}")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<Void>> deleteRule(@PathVariable Long id) {
        discountService.deleteRule(id);
        return ResponseEntity.ok(ApiResponse.ok("Quantity discount rule deleted", null));
    }
}
