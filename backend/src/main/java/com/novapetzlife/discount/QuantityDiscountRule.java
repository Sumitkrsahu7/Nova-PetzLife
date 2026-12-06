package com.novapetzlife.discount;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "quantity_discount_rules")
public class QuantityDiscountRule {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 150)
    private String name;

    @Column(length = 400)
    private String description;

    @Column(name = "min_quantity", nullable = false)
    private Integer minQuantity;

    @Column(name = "discount_type", nullable = false, length = 20)
    private String discountType = "PERCENTAGE"; // PERCENTAGE or FIXED

    @Column(name = "discount_value", nullable = false, precision = 12, scale = 2)
    private BigDecimal discountValue;

    @Column(name = "min_order_value", nullable = false, precision = 12, scale = 2)
    private BigDecimal minOrderValue = BigDecimal.ZERO;

    @Column(name = "max_discount_amount", precision = 12, scale = 2)
    private BigDecimal maxDiscountAmount;

    @Column(name = "eligible_product_ids", columnDefinition = "TEXT")
    private String eligibleProductIds;

    @Column(name = "eligible_category_slugs", columnDefinition = "TEXT")
    private String eligibleCategorySlugs;

    @Column(name = "excluded_product_ids", columnDefinition = "TEXT")
    private String excludedProductIds;

    @Column(name = "excluded_category_slugs", columnDefinition = "TEXT")
    private String excludedCategorySlugs;

    @Column(name = "is_stackable", nullable = false)
    private Boolean isStackable = false;

    @Column(name = "is_active", nullable = false)
    private Boolean isActive = true;

    @Column(nullable = false)
    private Integer priority = 0;

    @Column(name = "start_date")
    private Instant startDate;

    @Column(name = "end_date")
    private Instant endDate;

    @Column(name = "created_at", updatable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at")
    private Instant updatedAt = Instant.now();

    @PreUpdate
    public void onUpdate() {
        this.updatedAt = Instant.now();
    }

    public boolean isCurrentlyEffective(Instant now) {
        if (!Boolean.TRUE.equals(isActive)) return false;
        if (startDate != null && now.isBefore(startDate)) return false;
        if (endDate != null && !now.isBefore(endDate)) return false;
        return true;
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public Integer getMinQuantity() { return minQuantity; }
    public void setMinQuantity(Integer minQuantity) { this.minQuantity = minQuantity; }
    public String getDiscountType() { return discountType; }
    public void setDiscountType(String discountType) { this.discountType = discountType; }
    public BigDecimal getDiscountValue() { return discountValue; }
    public void setDiscountValue(BigDecimal discountValue) { this.discountValue = discountValue; }
    public BigDecimal getMinOrderValue() { return minOrderValue; }
    public void setMinOrderValue(BigDecimal minOrderValue) { this.minOrderValue = minOrderValue; }
    public BigDecimal getMaxDiscountAmount() { return maxDiscountAmount; }
    public void setMaxDiscountAmount(BigDecimal maxDiscountAmount) { this.maxDiscountAmount = maxDiscountAmount; }
    public String getEligibleProductIds() { return eligibleProductIds; }
    public void setEligibleProductIds(String eligibleProductIds) { this.eligibleProductIds = eligibleProductIds; }
    public String getEligibleCategorySlugs() { return eligibleCategorySlugs; }
    public void setEligibleCategorySlugs(String eligibleCategorySlugs) { this.eligibleCategorySlugs = eligibleCategorySlugs; }
    public String getExcludedProductIds() { return excludedProductIds; }
    public void setExcludedProductIds(String excludedProductIds) { this.excludedProductIds = excludedProductIds; }
    public String getExcludedCategorySlugs() { return excludedCategorySlugs; }
    public void setExcludedCategorySlugs(String excludedCategorySlugs) { this.excludedCategorySlugs = excludedCategorySlugs; }
    public Boolean getIsStackable() { return isStackable; }
    public void setIsStackable(Boolean isStackable) { this.isStackable = isStackable; }
    public Boolean getIsActive() { return isActive; }
    public void setIsActive(Boolean isActive) { this.isActive = isActive; }
    public Integer getPriority() { return priority; }
    public void setPriority(Integer priority) { this.priority = priority; }
    public Instant getStartDate() { return startDate; }
    public void setStartDate(Instant startDate) { this.startDate = startDate; }
    public Instant getEndDate() { return endDate; }
    public void setEndDate(Instant endDate) { this.endDate = endDate; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
