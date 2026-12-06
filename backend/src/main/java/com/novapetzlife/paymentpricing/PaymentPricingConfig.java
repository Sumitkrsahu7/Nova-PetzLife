package com.novapetzlife.paymentpricing;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "payment_pricing_configs")
public class PaymentPricingConfig {

    @Id
    private Long id = 1L;

    @Column(name = "cod_charge_enabled", nullable = false)
    private Boolean codChargeEnabled = true;

    @Column(name = "cod_charge_type", nullable = false, length = 20)
    private String codChargeType = "FIXED"; // FIXED or PERCENTAGE

    @Column(name = "cod_fixed_fee", nullable = false, precision = 12, scale = 2)
    private BigDecimal codFixedFee = new BigDecimal("30.00");

    @Column(name = "cod_percentage_fee", nullable = false, precision = 5, scale = 2)
    private BigDecimal codPercentageFee = new BigDecimal("2.00");

    @Column(name = "cod_min_fee", nullable = false, precision = 12, scale = 2)
    private BigDecimal codMinFee = BigDecimal.ZERO;

    @Column(name = "cod_max_fee", nullable = false, precision = 12, scale = 2)
    private BigDecimal codMaxFee = new BigDecimal("150.00");

    @Column(name = "cod_free_above_amount", precision = 12, scale = 2)
    private BigDecimal codFreeAboveAmount;

    @Column(name = "cod_label", nullable = false, length = 120)
    private String codLabel = "Cash on Delivery Handling Fee";

    @Column(name = "updated_at")
    private Instant updatedAt = Instant.now();

    @PreUpdate
    public void onUpdate() {
        this.updatedAt = Instant.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Boolean getCodChargeEnabled() { return codChargeEnabled; }
    public void setCodChargeEnabled(Boolean codChargeEnabled) { this.codChargeEnabled = codChargeEnabled; }
    public String getCodChargeType() { return codChargeType; }
    public void setCodChargeType(String codChargeType) { this.codChargeType = codChargeType; }
    public BigDecimal getCodFixedFee() { return codFixedFee; }
    public void setCodFixedFee(BigDecimal codFixedFee) { this.codFixedFee = codFixedFee; }
    public BigDecimal getCodPercentageFee() { return codPercentageFee; }
    public void setCodPercentageFee(BigDecimal codPercentageFee) { this.codPercentageFee = codPercentageFee; }
    public BigDecimal getCodMinFee() { return codMinFee; }
    public void setCodMinFee(BigDecimal codMinFee) { this.codMinFee = codMinFee; }
    public BigDecimal getCodMaxFee() { return codMaxFee; }
    public void setCodMaxFee(BigDecimal codMaxFee) { this.codMaxFee = codMaxFee; }
    public BigDecimal getCodFreeAboveAmount() { return codFreeAboveAmount; }
    public void setCodFreeAboveAmount(BigDecimal codFreeAboveAmount) { this.codFreeAboveAmount = codFreeAboveAmount; }
    public String getCodLabel() { return codLabel; }
    public void setCodLabel(String codLabel) { this.codLabel = codLabel; }
    public Instant getUpdatedAt() { return updatedAt; }
}
