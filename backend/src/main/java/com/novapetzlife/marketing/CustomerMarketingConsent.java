package com.novapetzlife.marketing;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "customer_marketing_consents")
public class CustomerMarketingConsent {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "customer_id", nullable = false, unique = true)
    private Long customerId;

    @Column(name = "whatsapp_opt_in", nullable = false)
    private Boolean whatsappOptIn = false;

    @Column(name = "whatsapp_phone", length = 20)
    private String whatsappPhone;

    @Column(name = "whatsapp_consented_at")
    private Instant whatsappConsentedAt;

    @Column(name = "whatsapp_withdrawn_at")
    private Instant whatsappWithdrawnAt;

    @Column(name = "consent_source", length = 60)
    private String consentSource;

    @Column(name = "consent_ip", length = 64)
    private String consentIp;

    @Column(name = "push_opt_in", nullable = false)
    private Boolean pushOptIn = false;

    @Column(name = "push_consented_at")
    private Instant pushConsentedAt;

    @Column(name = "updated_at")
    private Instant updatedAt = Instant.now();

    @PreUpdate
    public void onUpdate() {
        this.updatedAt = Instant.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getCustomerId() { return customerId; }
    public void setCustomerId(Long customerId) { this.customerId = customerId; }
    public Boolean getWhatsappOptIn() { return whatsappOptIn; }
    public void setWhatsappOptIn(Boolean whatsappOptIn) { this.whatsappOptIn = whatsappOptIn; }
    public String getWhatsappPhone() { return whatsappPhone; }
    public void setWhatsappPhone(String whatsappPhone) { this.whatsappPhone = whatsappPhone; }
    public Instant getWhatsappConsentedAt() { return whatsappConsentedAt; }
    public void setWhatsappConsentedAt(Instant whatsappConsentedAt) { this.whatsappConsentedAt = whatsappConsentedAt; }
    public Instant getWhatsappWithdrawnAt() { return whatsappWithdrawnAt; }
    public void setWhatsappWithdrawnAt(Instant whatsappWithdrawnAt) { this.whatsappWithdrawnAt = whatsappWithdrawnAt; }
    public String getConsentSource() { return consentSource; }
    public void setConsentSource(String consentSource) { this.consentSource = consentSource; }
    public String getConsentIp() { return consentIp; }
    public void setConsentIp(String consentIp) { this.consentIp = consentIp; }
    public Boolean getPushOptIn() { return pushOptIn; }
    public void setPushOptIn(Boolean pushOptIn) { this.pushOptIn = pushOptIn; }
    public Instant getPushConsentedAt() { return pushConsentedAt; }
    public void setPushConsentedAt(Instant pushConsentedAt) { this.pushConsentedAt = pushConsentedAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
