package com.novapetzlife.welcome;

import com.novapetzlife.customer.Customer;
import com.novapetzlife.order.Order;
import com.novapetzlife.order.OrderRepository;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.List;

@Service
public class WelcomeOfferService {

    private final WelcomeOfferConfigRepository configRepository;
    private final WelcomeOfferRedemptionRepository redemptionRepository;
    private final OrderRepository orderRepository;

    public WelcomeOfferService(
            WelcomeOfferConfigRepository configRepository,
            WelcomeOfferRedemptionRepository redemptionRepository,
            OrderRepository orderRepository) {
        this.configRepository = configRepository;
        this.redemptionRepository = redemptionRepository;
        this.orderRepository = orderRepository;
    }

    public record WelcomeOfferUpdateRequest(
            @NotNull Boolean isEnabled,
            @NotBlank String offerMode,
            @NotNull @DecimalMin("1.00") @DecimalMax("100.00") BigDecimal discountPercentage,
            @Size(max = 50) String couponCode,
            @NotNull @DecimalMin("0.00") BigDecimal minPurchaseAmount,
            @NotNull @DecimalMin("0.00") BigDecimal maxDiscountAmount,
            @NotBlank @Size(max = 150) String title,
            @NotBlank @Size(max = 500) String description,
            Instant validFrom,
            Instant validUntil
    ) {}

    public record WelcomeOfferEligibility(
            boolean eligible,
            String reason,
            String offerMode,
            BigDecimal discountPercentage,
            String couponCode,
            BigDecimal minPurchaseAmount,
            BigDecimal maxDiscountAmount,
            String title,
            String description,
            BigDecimal estimatedDiscount
    ) {}

    public record WelcomeOfferStats(
            long totalRedemptions,
            BigDecimal totalDiscountGiven,
            List<WelcomeOfferRedemption> recentRedemptions
    ) {}

    @Transactional(readOnly = true)
    public WelcomeOfferConfig getConfig() {
        return configRepository.findById(1L).orElseGet(WelcomeOfferConfig::new);
    }

    @Transactional
    public WelcomeOfferConfig updateConfig(WelcomeOfferUpdateRequest req) {
        String mode = req.offerMode().trim().toUpperCase();
        if (!"DIRECT_PERCENTAGE".equals(mode) && !"COUPON".equals(mode)) {
            throw new IllegalArgumentException("offerMode must be DIRECT_PERCENTAGE or COUPON");
        }
        if ("COUPON".equals(mode) && (req.couponCode() == null || req.couponCode().isBlank())) {
            throw new IllegalArgumentException("Coupon code is required when offerMode is COUPON");
        }
        if (req.validFrom() != null && req.validUntil() != null && !req.validUntil().isAfter(req.validFrom())) {
            throw new IllegalArgumentException("validUntil must be after validFrom");
        }

        WelcomeOfferConfig config = configRepository.findById(1L).orElseGet(WelcomeOfferConfig::new);
        config.setId(1L);
        config.setIsEnabled(req.isEnabled());
        config.setOfferMode(mode);
        config.setDiscountPercentage(req.discountPercentage().setScale(2, RoundingMode.HALF_UP));
        config.setCouponCode(req.couponCode() != null && !req.couponCode().isBlank() ? req.couponCode().trim().toUpperCase() : null);
        config.setMinPurchaseAmount(req.minPurchaseAmount().setScale(2, RoundingMode.HALF_UP));
        config.setMaxDiscountAmount(req.maxDiscountAmount().setScale(2, RoundingMode.HALF_UP));
        config.setTitle(req.title().trim());
        config.setDescription(req.description().trim());
        config.setValidFrom(req.validFrom());
        config.setValidUntil(req.validUntil());
        return configRepository.save(config);
    }

    @Transactional(readOnly = true)
    public WelcomeOfferStats getStats() {
        long count = redemptionRepository.count();
        BigDecimal totalDiscount = redemptionRepository.sumTotalDiscountApplied();
        List<WelcomeOfferRedemption> recent = redemptionRepository.findTop20ByOrderByRedeemedAtDesc();
        return new WelcomeOfferStats(count, totalDiscount != null ? totalDiscount : BigDecimal.ZERO, recent);
    }

    @Transactional(readOnly = true)
    public WelcomeOfferEligibility checkEligibility(Customer customer, BigDecimal subtotal) {
        WelcomeOfferConfig config = getConfig();
        Instant now = Instant.now();
        BigDecimal safeSubtotal = subtotal != null ? subtotal : BigDecimal.ZERO;

        if (!config.isCurrentlyValid(now)) {
            return new WelcomeOfferEligibility(
                    false, "Welcome offer is currently inactive or expired.",
                    config.getOfferMode(), config.getDiscountPercentage(), config.getCouponCode(),
                    config.getMinPurchaseAmount(), config.getMaxDiscountAmount(),
                    config.getTitle(), config.getDescription(), BigDecimal.ZERO
            );
        }

        if (customer == null || customer.getId() == null) {
            return new WelcomeOfferEligibility(
                    false, "Please log in or register to check your welcome offer.",
                    config.getOfferMode(), config.getDiscountPercentage(), config.getCouponCode(),
                    config.getMinPurchaseAmount(), config.getMaxDiscountAmount(),
                    config.getTitle(), config.getDescription(), BigDecimal.ZERO
            );
        }

        if (hasAlreadyRedeemedOrOrdered(customer)) {
            return new WelcomeOfferEligibility(
                    false, "Welcome offer is only valid once on your first order.",
                    config.getOfferMode(), config.getDiscountPercentage(), config.getCouponCode(),
                    config.getMinPurchaseAmount(), config.getMaxDiscountAmount(),
                    config.getTitle(), config.getDescription(), BigDecimal.ZERO
            );
        }

        BigDecimal estimated = BigDecimal.ZERO;
        if (safeSubtotal.compareTo(config.getMinPurchaseAmount()) >= 0) {
            estimated = calculateDiscountAmount(config, safeSubtotal);
        }

        return new WelcomeOfferEligibility(
                true,
                "Eligible for " + config.getDiscountPercentage().stripTrailingZeros().toPlainString() + "% Welcome Offer!",
                config.getOfferMode(),
                config.getDiscountPercentage(),
                config.getCouponCode(),
                config.getMinPurchaseAmount(),
                config.getMaxDiscountAmount(),
                config.getTitle(),
                config.getDescription(),
                estimated
        );
    }

    @Transactional(readOnly = true)
    public BigDecimal calculateWelcomeDiscountForCheckout(Customer customer, BigDecimal subtotalAfterQtyDiscount, String providedCouponCode) {
        if (customer == null || customer.getId() == null || subtotalAfterQtyDiscount == null || subtotalAfterQtyDiscount.compareTo(BigDecimal.ZERO) <= 0) {
            return BigDecimal.ZERO;
        }
        WelcomeOfferConfig config = getConfig();
        if (!config.isCurrentlyValid(Instant.now())) {
            return BigDecimal.ZERO;
        }
        if (subtotalAfterQtyDiscount.compareTo(config.getMinPurchaseAmount()) < 0) {
            return BigDecimal.ZERO;
        }
        if (hasAlreadyRedeemedOrOrdered(customer)) {
            return BigDecimal.ZERO;
        }

        if ("COUPON".equalsIgnoreCase(config.getOfferMode())) {
            if (providedCouponCode == null || config.getCouponCode() == null
                    || !config.getCouponCode().equalsIgnoreCase(providedCouponCode.trim())) {
                return BigDecimal.ZERO;
            }
        }

        return calculateDiscountAmount(config, subtotalAfterQtyDiscount);
    }

    @Transactional
    public void recordRedemption(Customer customer, Order order, BigDecimal discountApplied, String couponCodeUsed) {
        if (customer == null || customer.getId() == null || discountApplied == null || discountApplied.compareTo(BigDecimal.ZERO) <= 0) {
            return;
        }
        if (redemptionRepository.existsByCustomerId(customer.getId())) {
            throw new IllegalStateException("Welcome offer has already been redeemed for this account.");
        }
        WelcomeOfferRedemption redemption = new WelcomeOfferRedemption();
        redemption.setCustomerId(customer.getId());
        redemption.setUserId(customer.getUser() != null ? customer.getUser().getId() : null);
        redemption.setNormalizedEmail(normalizeEmail(customer.getEmail()));
        redemption.setNormalizedPhone(normalizePhone(customer.getPhone()));
        redemption.setOrderId(order != null ? order.getId() : null);
        redemption.setCouponCodeUsed(couponCodeUsed);
        redemption.setDiscountApplied(discountApplied.setScale(2, RoundingMode.HALF_UP));
        redemption.setRedeemedAt(Instant.now());
        redemptionRepository.save(redemption);
    }

    private boolean hasAlreadyRedeemedOrOrdered(Customer customer) {
        if (redemptionRepository.existsByCustomerId(customer.getId())) {
            return true;
        }
        if (customer.getUser() != null && customer.getUser().getId() != null
                && redemptionRepository.existsByUserId(customer.getUser().getId())) {
            return true;
        }
        String normEmail = normalizeEmail(customer.getEmail());
        if (normEmail != null && redemptionRepository.existsByNormalizedEmail(normEmail)) {
            return true;
        }
        String normPhone = normalizePhone(customer.getPhone());
        if (normPhone != null && redemptionRepository.existsByNormalizedPhone(normPhone)) {
            return true;
        }
        return orderRepository.countByCustomerIdAndOrderStatusNot(customer.getId(), "CANCELLED") > 0;
    }

    private BigDecimal calculateDiscountAmount(WelcomeOfferConfig config, BigDecimal amount) {
        BigDecimal rate = config.getDiscountPercentage().divide(BigDecimal.valueOf(100), 4, RoundingMode.HALF_UP);
        BigDecimal discount = amount.multiply(rate).setScale(2, RoundingMode.HALF_UP);
        if (config.getMaxDiscountAmount() != null && config.getMaxDiscountAmount().compareTo(BigDecimal.ZERO) > 0
                && discount.compareTo(config.getMaxDiscountAmount()) > 0) {
            discount = config.getMaxDiscountAmount();
        }
        if (discount.compareTo(amount) > 0) {
            discount = amount;
        }
        return discount.setScale(2, RoundingMode.HALF_UP);
    }

    public static String normalizeEmail(String email) {
        if (email == null || email.isBlank()) return null;
        String lower = email.trim().toLowerCase();
        int atIdx = lower.indexOf('@');
        if (atIdx <= 0) return lower;
        String local = lower.substring(0, atIdx);
        String domain = lower.substring(atIdx + 1);
        int plusIdx = local.indexOf('+');
        if (plusIdx > 0) {
            local = local.substring(0, plusIdx);
        }
        if ("gmail.com".equals(domain) || "googlemail.com".equals(domain)) {
            local = local.replace(".", "");
            domain = "gmail.com";
        }
        return local + "@" + domain;
    }

    public static String normalizePhone(String phone) {
        if (phone == null || phone.isBlank()) return null;
        String digits = phone.replaceAll("[^0-9]", "");
        if (digits.length() > 10) {
            digits = digits.substring(digits.length() - 10);
        }
        return digits.isEmpty() ? null : digits;
    }
}
