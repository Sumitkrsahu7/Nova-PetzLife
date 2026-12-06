package com.novapetzlife.paymentpricing;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;

@Service
public class PaymentPricingService {

    private final PaymentPricingConfigRepository configRepository;

    public PaymentPricingService(PaymentPricingConfigRepository configRepository) {
        this.configRepository = configRepository;
    }

    public record PaymentPricingUpdateRequest(
            @NotNull Boolean codChargeEnabled,
            @NotBlank String codChargeType,
            @NotNull @DecimalMin("0.00") BigDecimal codFixedFee,
            @NotNull @DecimalMin("0.00") BigDecimal codPercentageFee,
            @NotNull @DecimalMin("0.00") BigDecimal codMinFee,
            @NotNull @DecimalMin("0.00") BigDecimal codMaxFee,
            BigDecimal codFreeAboveAmount,
            @NotBlank @Size(max = 120) String codLabel
    ) {}

    public record PaymentPricingPreview(
            BigDecimal basePayableAmount,
            BigDecimal upiPayableAmount,
            BigDecimal codFee,
            BigDecimal codPayableAmount,
            Boolean codChargeEnabled,
            String codLabel
    ) {}

    @Transactional(readOnly = true)
    public PaymentPricingConfig getConfig() {
        return configRepository.findById(1L).orElseGet(PaymentPricingConfig::new);
    }

    @Transactional
    public PaymentPricingConfig updateConfig(PaymentPricingUpdateRequest req) {
        String type = req.codChargeType().trim().toUpperCase();
        if (!"FIXED".equals(type) && !"PERCENTAGE".equals(type)) {
            throw new IllegalArgumentException("codChargeType must be FIXED or PERCENTAGE");
        }
        if ("PERCENTAGE".equals(type) && req.codPercentageFee().compareTo(BigDecimal.valueOf(50)) > 0) {
            throw new IllegalArgumentException("COD percentage fee cannot exceed 50%");
        }
        if (req.codMaxFee().compareTo(req.codMinFee()) < 0) {
            throw new IllegalArgumentException("Maximum COD fee cannot be less than minimum COD fee");
        }

        PaymentPricingConfig config = configRepository.findById(1L).orElseGet(PaymentPricingConfig::new);
        config.setId(1L);
        config.setCodChargeEnabled(req.codChargeEnabled());
        config.setCodChargeType(type);
        config.setCodFixedFee(req.codFixedFee().setScale(2, RoundingMode.HALF_UP));
        config.setCodPercentageFee(req.codPercentageFee().setScale(2, RoundingMode.HALF_UP));
        config.setCodMinFee(req.codMinFee().setScale(2, RoundingMode.HALF_UP));
        config.setCodMaxFee(req.codMaxFee().setScale(2, RoundingMode.HALF_UP));
        config.setCodFreeAboveAmount(req.codFreeAboveAmount() != null ? req.codFreeAboveAmount().setScale(2, RoundingMode.HALF_UP) : null);
        config.setCodLabel(req.codLabel().trim());
        return configRepository.save(config);
    }

    @Transactional(readOnly = true)
    public BigDecimal calculateCodFee(BigDecimal basePayableAmount, String paymentMethod) {
        if (paymentMethod == null || !"COD".equalsIgnoreCase(paymentMethod.trim())) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }
        if (basePayableAmount == null || basePayableAmount.compareTo(BigDecimal.ZERO) <= 0) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }

        PaymentPricingConfig config = getConfig();
        if (!Boolean.TRUE.equals(config.getCodChargeEnabled())) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }

        if (config.getCodFreeAboveAmount() != null
                && basePayableAmount.compareTo(config.getCodFreeAboveAmount()) >= 0) {
            return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        }

        BigDecimal fee;
        if ("PERCENTAGE".equalsIgnoreCase(config.getCodChargeType())) {
            BigDecimal rate = config.getCodPercentageFee().divide(BigDecimal.valueOf(100), 4, RoundingMode.HALF_UP);
            fee = basePayableAmount.multiply(rate).setScale(2, RoundingMode.HALF_UP);
            if (config.getCodMinFee() != null && fee.compareTo(config.getCodMinFee()) < 0) {
                fee = config.getCodMinFee();
            }
            if (config.getCodMaxFee() != null && config.getCodMaxFee().compareTo(BigDecimal.ZERO) > 0
                    && fee.compareTo(config.getCodMaxFee()) > 0) {
                fee = config.getCodMaxFee();
            }
        } else {
            fee = config.getCodFixedFee().setScale(2, RoundingMode.HALF_UP);
        }
        return fee.max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
    }

    @Transactional(readOnly = true)
    public PaymentPricingPreview preview(BigDecimal basePayableAmount) {
        BigDecimal safeBase = basePayableAmount != null ? basePayableAmount.max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP) : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        PaymentPricingConfig config = getConfig();
        BigDecimal codFee = calculateCodFee(safeBase, "COD");
        return new PaymentPricingPreview(
                safeBase,
                safeBase,
                codFee,
                safeBase.add(codFee),
                config.getCodChargeEnabled(),
                config.getCodLabel()
        );
    }
}
