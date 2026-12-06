package com.novapetzlife.banner;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "hero_banners")
public class HeroBanner {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 150)
    private String title;

    @Column(length = 150)
    private String subtitle;

    @Column(length = 500)
    private String description;

    @Column(name = "image_url", nullable = false, length = 500)
    private String imageUrl;

    @Column(name = "mobile_image_url", length = 500)
    private String mobileImageUrl;

    @Column(name = "cta_text", nullable = false, length = 80)
    private String ctaText = "Shop now";

    @Column(name = "cta_destination", nullable = false, length = 255)
    private String ctaDestination = "/shop";

    @Column(name = "secondary_cta_text", length = 80)
    private String secondaryCtaText;

    @Column(name = "secondary_cta_destination", length = 255)
    private String secondaryCtaDestination;

    @Column(name = "theme_key", nullable = false, length = 40)
    private String themeKey = "slide-main";

    @Column(name = "display_order", nullable = false)
    private Integer displayOrder = 0;

    @Column(name = "is_active", nullable = false)
    private Boolean isActive = true;

    @Column(name = "created_at", updatable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at")
    private Instant updatedAt = Instant.now();

    @PreUpdate
    public void onUpdate() {
        this.updatedAt = Instant.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getSubtitle() { return subtitle; }
    public void setSubtitle(String subtitle) { this.subtitle = subtitle; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public String getImageUrl() { return imageUrl; }
    public void setImageUrl(String imageUrl) { this.imageUrl = imageUrl; }
    public String getMobileImageUrl() { return mobileImageUrl; }
    public void setMobileImageUrl(String mobileImageUrl) { this.mobileImageUrl = mobileImageUrl; }
    public String getCtaText() { return ctaText; }
    public void setCtaText(String ctaText) { this.ctaText = ctaText; }
    public String getCtaDestination() { return ctaDestination; }
    public void setCtaDestination(String ctaDestination) { this.ctaDestination = ctaDestination; }
    public String getSecondaryCtaText() { return secondaryCtaText; }
    public void setSecondaryCtaText(String secondaryCtaText) { this.secondaryCtaText = secondaryCtaText; }
    public String getSecondaryCtaDestination() { return secondaryCtaDestination; }
    public void setSecondaryCtaDestination(String secondaryCtaDestination) { this.secondaryCtaDestination = secondaryCtaDestination; }
    public String getThemeKey() { return themeKey; }
    public void setThemeKey(String themeKey) { this.themeKey = themeKey; }
    public Integer getDisplayOrder() { return displayOrder; }
    public void setDisplayOrder(Integer displayOrder) { this.displayOrder = displayOrder; }
    public Boolean getIsActive() { return isActive; }
    public void setIsActive(Boolean isActive) { this.isActive = isActive; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
