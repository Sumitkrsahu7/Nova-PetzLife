package com.novapetzlife.dailyoffer;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;
import com.novapetzlife.cart.CartItem;

@Service
public class DailyOfferService {

    private final DailyOfferRepository dailyOfferRepository;
    private final com.novapetzlife.marketing.MarketingService marketingService;

    public DailyOfferService(
            DailyOfferRepository dailyOfferRepository,
            com.novapetzlife.marketing.MarketingService marketingService) {
        this.dailyOfferRepository = dailyOfferRepository;
        this.marketingService = marketingService;
    }

    public record DailyOfferRequest(
            @NotBlank(message = "Offer title is required") @Size(max = 150) String title,
            @NotBlank(message = "Offer description is required") @Size(max = 500) String description,
            @Size(max = 60) String badgeText,
            @Size(max = 50) String couponCode,
            @NotBlank String discountType,
            @NotNull @DecimalMin("0.01") BigDecimal discountValue,
            @DecimalMin("0.00") BigDecimal minPurchaseAmount,
            BigDecimal maxDiscountAmount,
            String applicableCategorySlugs,
            Boolean isActive,
            Instant validFrom,
            Instant expiresAt,
            Boolean replacePreviousActive
    ) {}

    /**
     * Continuity guarantee: returns the most recently updated active offer that has not expired
     * and whose validFrom (if set) has been reached. Never auto-deactivates on calendar midnight.
     */
    @Transactional(readOnly = true)
    public Optional<DailyOffer> getActiveOffer() {
        Instant now = Instant.now();
        return dailyOfferRepository.findByIsActiveTrueOrderByUpdatedAtDescIdDesc().stream()
                .filter(offer -> offer.isCurrentlyEffective(now))
                .findFirst();
    }

    @Transactional(readOnly = true)
    public BigDecimal calculateDailyOfferDiscount(String couponCode, Collection<CartItem> cartItems, BigDecimal subtotal) {
        if (couponCode == null || couponCode.isBlank() || cartItems == null || cartItems.isEmpty()) {
            return BigDecimal.ZERO;
        }
        Optional<DailyOffer> opt = getActiveOffer();
        if (opt.isEmpty()) {
            return BigDecimal.ZERO;
        }
        DailyOffer offer = opt.get();
        if (offer.getCouponCode() == null || !offer.getCouponCode().equalsIgnoreCase(couponCode.trim())) {
            return BigDecimal.ZERO;
        }

        Set<String> allowedSlugs = (offer.getApplicableCategorySlugs() == null || offer.getApplicableCategorySlugs().isBlank())
                ? Set.of()
                : Arrays.stream(offer.getApplicableCategorySlugs().split(","))
                        .map(s -> s.trim().toLowerCase())
                        .filter(s -> !s.isEmpty())
                        .collect(Collectors.toSet());

        BigDecimal eligibleSubtotal = BigDecimal.ZERO;
        for (CartItem item : cartItems) {
            if (item.getProduct() == null) continue;
            if (allowedSlugs.isEmpty()) {
                eligibleSubtotal = eligibleSubtotal.add(item.getTotalPrice());
            } else {
                String catSlug = item.getProduct().getCategory() != null && item.getProduct().getCategory().getSlug() != null
                        ? item.getProduct().getCategory().getSlug().trim().toLowerCase()
                        : "";
                if (allowedSlugs.contains(catSlug)) {
                    eligibleSubtotal = eligibleSubtotal.add(item.getTotalPrice());
                }
            }
        }

        if (eligibleSubtotal.compareTo(BigDecimal.ZERO) <= 0) {
            return BigDecimal.ZERO;
        }
        if (offer.getMinPurchaseAmount() != null && eligibleSubtotal.compareTo(offer.getMinPurchaseAmount()) < 0) {
            return BigDecimal.ZERO;
        }

        BigDecimal discount;
        if ("PERCENTAGE".equalsIgnoreCase(offer.getDiscountType())) {
            BigDecimal rate = offer.getDiscountValue().divide(BigDecimal.valueOf(100), 4, RoundingMode.HALF_UP);
            discount = eligibleSubtotal.multiply(rate).setScale(2, RoundingMode.HALF_UP);
        } else {
            discount = offer.getDiscountValue().setScale(2, RoundingMode.HALF_UP);
        }
        if (offer.getMaxDiscountAmount() != null && offer.getMaxDiscountAmount().compareTo(BigDecimal.ZERO) > 0
                && discount.compareTo(offer.getMaxDiscountAmount()) > 0) {
            discount = offer.getMaxDiscountAmount().setScale(2, RoundingMode.HALF_UP);
        }
        if (discount.compareTo(eligibleSubtotal) > 0) {
            discount = eligibleSubtotal;
        }
        return discount.setScale(2, RoundingMode.HALF_UP);
    }

    @Transactional(readOnly = true)
    public List<DailyOffer> getAllOffers() {
        return dailyOfferRepository.findAllByOrderByUpdatedAtDescIdDesc();
    }

    @Transactional
    public DailyOffer createOffer(DailyOfferRequest req) {
        if (Boolean.TRUE.equals(req.replacePreviousActive()) && !Boolean.FALSE.equals(req.isActive())) {
            deactivateAllActive();
        }
        DailyOffer offer = new DailyOffer();
        applyRequest(offer, req);
        DailyOffer saved = dailyOfferRepository.save(offer);
        if (Boolean.TRUE.equals(saved.getIsActive())) {
            marketingService.dispatchDailyOfferWhatsAppToRegisteredCustomers(
                    saved.getTitle(), saved.getDescription(), saved.getCouponCode(),
                    saved.getApplicableCategorySlugs(), false);
        }
        return saved;
    }

    @Transactional
    public DailyOffer updateOffer(Long id, DailyOfferRequest req) {
        DailyOffer offer = dailyOfferRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Daily offer not found with id: " + id));
        if (Boolean.TRUE.equals(req.replacePreviousActive()) && Boolean.TRUE.equals(req.isActive())) {
            deactivateAllActiveExcept(id);
        }
        applyRequest(offer, req);
        DailyOffer saved = dailyOfferRepository.save(offer);
        if (Boolean.TRUE.equals(saved.getIsActive())) {
            marketingService.dispatchDailyOfferWhatsAppToRegisteredCustomers(
                    saved.getTitle(), saved.getDescription(), saved.getCouponCode(),
                    saved.getApplicableCategorySlugs(), false);
        }
        return saved;
    }

    /**
     * Scheduled daily broadcast (9:00 AM IST): sends whichever Offer of the Day is currently active
     * (including continued offers from previous days) with a direct storefront link and daily deduplication.
     */
    @Scheduled(cron = "${app.daily-offer.whatsapp-cron:0 0 9 * * *}", zone = "Asia/Kolkata")
    @Transactional
    public void sendScheduledDailyOfferWhatsAppBroadcast() {
        getActiveOffer().ifPresent(offer ->
                marketingService.dispatchDailyOfferWhatsAppToRegisteredCustomers(
                        offer.getTitle(),
                        offer.getDescription(),
                        offer.getCouponCode(),
                        offer.getApplicableCategorySlugs(),
                        true
                )
        );
    }

    @Transactional
    public DailyOffer toggleOffer(Long id) {
        DailyOffer offer = dailyOfferRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Daily offer not found with id: " + id));
        offer.setIsActive(!Boolean.TRUE.equals(offer.getIsActive()));
        return dailyOfferRepository.save(offer);
    }

    @Transactional
    public void deleteOffer(Long id) {
        if (!dailyOfferRepository.existsById(id)) {
            throw new IllegalArgumentException("Daily offer not found with id: " + id);
        }
        dailyOfferRepository.deleteById(id);
    }

    private void deactivateAllActive() {
        List<DailyOffer> active = dailyOfferRepository.findByIsActiveTrueOrderByUpdatedAtDescIdDesc();
        for (DailyOffer o : active) {
            o.setIsActive(false);
        }
        dailyOfferRepository.saveAll(active);
    }

    private void deactivateAllActiveExcept(Long keepId) {
        List<DailyOffer> active = dailyOfferRepository.findByIsActiveTrueOrderByUpdatedAtDescIdDesc();
        for (DailyOffer o : active) {
            if (!o.getId().equals(keepId)) {
                o.setIsActive(false);
            }
        }
        dailyOfferRepository.saveAll(active);
    }

    private void applyRequest(DailyOffer offer, DailyOfferRequest req) {
        String type = req.discountType().trim().toUpperCase();
        if (!"PERCENTAGE".equals(type) && !"FIXED".equals(type)) {
            throw new IllegalArgumentException("discountType must be PERCENTAGE or FIXED");
        }
        if ("PERCENTAGE".equals(type) && req.discountValue().compareTo(BigDecimal.valueOf(100)) > 0) {
            throw new IllegalArgumentException("Percentage discount cannot exceed 100%");
        }
        if (req.validFrom() != null && req.expiresAt() != null && !req.expiresAt().isAfter(req.validFrom())) {
            throw new IllegalArgumentException("Expiry date must be after valid-from date");
        }

        offer.setTitle(req.title().trim());
        offer.setDescription(req.description().trim());
        offer.setBadgeText(req.badgeText() != null && !req.badgeText().isBlank() ? req.badgeText().trim() : "Offer of the Day");
        offer.setCouponCode(req.couponCode() != null && !req.couponCode().isBlank() ? req.couponCode().trim().toUpperCase() : null);
        offer.setDiscountType(type);
        offer.setDiscountValue(req.discountValue());
        offer.setMinPurchaseAmount(req.minPurchaseAmount() != null ? req.minPurchaseAmount() : BigDecimal.ZERO);
        offer.setMaxDiscountAmount(req.maxDiscountAmount());
        offer.setApplicableCategorySlugs(req.applicableCategorySlugs() != null ? req.applicableCategorySlugs().trim() : null);
        offer.setIsActive(req.isActive() != null ? req.isActive() : true);
        offer.setValidFrom(req.validFrom());
        offer.setExpiresAt(req.expiresAt());
    }
}
