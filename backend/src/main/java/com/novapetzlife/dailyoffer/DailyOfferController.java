package com.novapetzlife.dailyoffer;

import com.novapetzlife.common.ApiResponse;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class DailyOfferController {

    private final DailyOfferService dailyOfferService;

    public DailyOfferController(DailyOfferService dailyOfferService) {
        this.dailyOfferService = dailyOfferService;
    }

    @GetMapping("/daily-offer/active")
    public ResponseEntity<ApiResponse<DailyOffer>> getActiveDailyOffer() {
        return ResponseEntity.ok(ApiResponse.ok(
                "Active daily offer retrieved",
                dailyOfferService.getActiveOffer().orElse(null)
        ));
    }

    @GetMapping("/admin/daily-offers")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<List<DailyOffer>>> getAllOffers() {
        return ResponseEntity.ok(ApiResponse.ok("All daily offers retrieved", dailyOfferService.getAllOffers()));
    }

    @PostMapping("/admin/daily-offers")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<DailyOffer>> createOffer(@Valid @RequestBody DailyOfferService.DailyOfferRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Daily offer created", dailyOfferService.createOffer(request)));
    }

    @PutMapping("/admin/daily-offers/{id}")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<DailyOffer>> updateOffer(
            @PathVariable Long id,
            @Valid @RequestBody DailyOfferService.DailyOfferRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Daily offer updated", dailyOfferService.updateOffer(id, request)));
    }

    @PatchMapping("/admin/daily-offers/{id}/toggle")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<DailyOffer>> toggleOffer(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.ok("Daily offer status toggled", dailyOfferService.toggleOffer(id)));
    }

    @DeleteMapping("/admin/daily-offers/{id}")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<Void>> deleteOffer(@PathVariable Long id) {
        dailyOfferService.deleteOffer(id);
        return ResponseEntity.ok(ApiResponse.ok("Daily offer deleted", null));
    }
}
