package com.novapetzlife.welcome;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "welcome_offer_config")
public class WelcomeOfferConfig {

    @Id
    private Long id = 1L;

    @Column(name = "is_enabled", nullable = false)
    private Boolean isEnabled = true;

    @Column(name = "offer_mode", nullable = false, length = 30)
    private String offerMode = "DIRECT_PERCENTAGE"; // DIRECT_PERCENTAGE or COUPON

    @Column(name = "discount_percentage", nullable = false, precision = 5, scale = 2)
    private BigDecimal discountPercentage = new BigDecimal("10.00");

    @Column(name = "coupon_code", length = 50)
    private String couponCode = "WELCOME10";

    @Column(name = "min_purchase_amount", nullable = false, precision = 12, scale = 2)
    private BigDecimal minPurchaseAmount = new BigDecimal("499.00");

    @Column(name = "max_discount_amount", nullable = false, precision = 12, scale = 2)
    private BigDecimal maxDiscountAmount = new BigDecimal("300.00");

    @Column(nullable = false, length = 150)
    private String title = "Welcome to Nova PetzLife!";

    @Column(nullable = false, length = 500)
    private String description = "Get 10% off on your first order.";

    @Column(name = "valid_from")
    private Instant validFrom;

    @Column(name = "valid_until")
    private Instant validUntil;

    @Column(name = "updated_at")
    private Instant updatedAt = Instant.now();

    @PreUpdate
    public void onUpdate() {
        this.updatedAt = Instant.now();
    }

    public boolean isCurrentlyValid(Instant now) {
        if (!Boolean.TRUE.equals(isEnabled)) return false;
        if (validFrom != null && now.isBefore(validFrom)) return false;
        if (validUntil != null && !now.isBefore(validUntil)) return false;
        return true;
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Boolean getIsEnabled() { return isEnabled; }
    public void setIsEnabled(Boolean isEnabled) { this.isEnabled = isEnabled; }
    public String getOfferMode() { return offerMode; }
    public void setOfferMode(String offerMode) { this.offerMode = offerMode; }
    public BigDecimal getDiscountPercentage() { return discountPercentage; }
    public void setDiscountPercentage(BigDecimal discountPercentage) { this.discountPercentage = discountPercentage; }
    public String getCouponCode() { return couponCode; }
    public void setCouponCode(String couponCode) { this.couponCode = couponCode; }
    public BigDecimal getMinPurchaseAmount() { return minPurchaseAmount; }
    public void setMinPurchaseAmount(BigDecimal minPurchaseAmount) { this.minPurchaseAmount = minPurchaseAmount; }
    public BigDecimal getMaxDiscountAmount() { return maxDiscountAmount; }
    public void setMaxDiscountAmount(BigDecimal maxDiscountAmount) { this.maxDiscountAmount = maxDiscountAmount; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public Instant getValidFrom() { return validFrom; }
    public void setValidFrom(Instant validFrom) { this.validFrom = validFrom; }
    public Instant getValidUntil() { return validUntil; }
    public void setValidUntil(Instant validUntil) { this.validUntil = validUntil; }
    public Instant getUpdatedAt() { return updatedAt; }
}
