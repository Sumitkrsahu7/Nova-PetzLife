package com.novapetzlife.banner;

import com.novapetzlife.common.ApiResponse;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class HeroBannerController {

    private final HeroBannerService bannerService;

    public HeroBannerController(HeroBannerService bannerService) {
        this.bannerService = bannerService;
    }

    @GetMapping("/banners")
    public ResponseEntity<ApiResponse<List<HeroBanner>>> getActiveBanners() {
        return ResponseEntity.ok(ApiResponse.ok("Active banners retrieved", bannerService.getActiveBanners()));
    }

    @GetMapping("/admin/banners")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<List<HeroBanner>>> getAllBanners() {
        return ResponseEntity.ok(ApiResponse.ok("All banners retrieved", bannerService.getAllBanners()));
    }

    @PostMapping("/admin/banners")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<HeroBanner>> createBanner(@Valid @RequestBody HeroBannerService.HeroBannerRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Banner created", bannerService.createBanner(request)));
    }

    @PutMapping("/admin/banners/{id}")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<HeroBanner>> updateBanner(
            @PathVariable Long id,
            @Valid @RequestBody HeroBannerService.HeroBannerRequest request) {
        return ResponseEntity.ok(ApiResponse.ok("Banner updated", bannerService.updateBanner(id, request)));
    }

    @PatchMapping("/admin/banners/{id}/toggle")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<HeroBanner>> toggleBanner(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.ok("Banner status updated", bannerService.toggleStatus(id)));
    }

    @PutMapping("/admin/banners/reorder")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<List<HeroBanner>>> reorderBanners(@RequestBody List<Long> orderedIds) {
        return ResponseEntity.ok(ApiResponse.ok("Banners reordered", bannerService.reorderBanners(orderedIds)));
    }

    @DeleteMapping("/admin/banners/{id}")
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN', 'ROLE_STAFF_ADMIN')")
    public ResponseEntity<ApiResponse<Void>> deleteBanner(@PathVariable Long id) {
        bannerService.deleteBanner(id);
        return ResponseEntity.ok(ApiResponse.ok("Banner deleted", null));
    }
}
