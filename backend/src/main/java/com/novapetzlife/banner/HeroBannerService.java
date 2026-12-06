package com.novapetzlife.banner;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class HeroBannerService {

    private final HeroBannerRepository bannerRepository;

    public HeroBannerService(HeroBannerRepository bannerRepository) {
        this.bannerRepository = bannerRepository;
    }

    public record HeroBannerRequest(
            @NotBlank(message = "Banner title is required") @Size(max = 150) String title,
            @Size(max = 150) String subtitle,
            @Size(max = 500) String description,
            @NotBlank(message = "Image URL is required") @Size(max = 500) String imageUrl,
            @Size(max = 500) String mobileImageUrl,
            @NotBlank(message = "CTA text is required") @Size(max = 80) String ctaText,
            @NotBlank(message = "CTA destination is required") @Size(max = 255) String ctaDestination,
            @Size(max = 80) String secondaryCtaText,
            @Size(max = 255) String secondaryCtaDestination,
            @Size(max = 40) String themeKey,
            Integer displayOrder,
            Boolean isActive
    ) {}

    @Transactional(readOnly = true)
    public List<HeroBanner> getActiveBanners() {
        return bannerRepository.findByIsActiveTrueOrderByDisplayOrderAscIdAsc();
    }

    @Transactional(readOnly = true)
    public List<HeroBanner> getAllBanners() {
        return bannerRepository.findAllByOrderByDisplayOrderAscIdAsc();
    }

    @Transactional
    public HeroBanner createBanner(HeroBannerRequest req) {
        HeroBanner banner = new HeroBanner();
        applyRequest(banner, req);
        return bannerRepository.save(banner);
    }

    @Transactional
    public HeroBanner updateBanner(Long id, HeroBannerRequest req) {
        HeroBanner banner = bannerRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Banner not found with id: " + id));
        applyRequest(banner, req);
        return bannerRepository.save(banner);
    }

    @Transactional
    public HeroBanner toggleStatus(Long id) {
        HeroBanner banner = bannerRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Banner not found with id: " + id));
        banner.setIsActive(!Boolean.TRUE.equals(banner.getIsActive()));
        return bannerRepository.save(banner);
    }

    @Transactional
    public List<HeroBanner> reorderBanners(List<Long> orderedIds) {
        if (orderedIds == null || orderedIds.isEmpty()) {
            return getAllBanners();
        }
        int order = 1;
        for (Long id : orderedIds) {
            HeroBanner banner = bannerRepository.findById(id).orElse(null);
            if (banner != null) {
                banner.setDisplayOrder(order++);
                bannerRepository.save(banner);
            }
        }
        return getAllBanners();
    }

    @Transactional
    public void deleteBanner(Long id) {
        if (!bannerRepository.existsById(id)) {
            throw new IllegalArgumentException("Banner not found with id: " + id);
        }
        bannerRepository.deleteById(id);
    }

    private void applyRequest(HeroBanner banner, HeroBannerRequest req) {
        banner.setTitle(req.title().trim());
        banner.setSubtitle(req.subtitle() != null ? req.subtitle().trim() : null);
        banner.setDescription(req.description() != null ? req.description().trim() : null);
        banner.setImageUrl(sanitizeSafeUrl(req.imageUrl()));
        banner.setMobileImageUrl(req.mobileImageUrl() != null && !req.mobileImageUrl().isBlank()
                ? sanitizeSafeUrl(req.mobileImageUrl())
                : null);
        banner.setCtaText(req.ctaText().trim());
        banner.setCtaDestination(sanitizeSafeDestination(req.ctaDestination()));
        banner.setSecondaryCtaText(req.secondaryCtaText() != null && !req.secondaryCtaText().isBlank()
                ? req.secondaryCtaText().trim() : null);
        banner.setSecondaryCtaDestination(req.secondaryCtaDestination() != null && !req.secondaryCtaDestination().isBlank()
                ? sanitizeSafeDestination(req.secondaryCtaDestination()) : null);
        banner.setThemeKey(req.themeKey() != null && !req.themeKey().isBlank() ? req.themeKey().trim() : "slide-main");
        banner.setDisplayOrder(req.displayOrder() != null ? req.displayOrder() : 0);
        banner.setIsActive(req.isActive() != null ? req.isActive() : true);
    }

    private String sanitizeSafeUrl(String url) {
        String trimmed = url.trim();
        String lower = trimmed.toLowerCase();
        if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:")) {
            throw new IllegalArgumentException("Unsafe URL scheme rejected");
        }
        if (!(lower.startsWith("https://") || lower.startsWith("http://") || lower.startsWith("assets/") || lower.startsWith("/"))) {
            throw new IllegalArgumentException("Image URL must be https://, http://, assets/, or relative / path");
        }
        return trimmed;
    }

    private String sanitizeSafeDestination(String dest) {
        String trimmed = dest.trim();
        String lower = trimmed.toLowerCase();
        if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:")) {
            throw new IllegalArgumentException("Unsafe destination URL rejected");
        }
        return trimmed;
    }
}
