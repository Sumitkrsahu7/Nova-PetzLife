package com.novapetzlife.welcome;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import java.math.BigDecimal;
import java.util.List;

public interface WelcomeOfferRedemptionRepository extends JpaRepository<WelcomeOfferRedemption, Long> {
    boolean existsByCustomerId(Long customerId);
    boolean existsByUserId(Long userId);
    boolean existsByNormalizedEmail(String normalizedEmail);
    boolean existsByNormalizedPhone(String normalizedPhone);

    List<WelcomeOfferRedemption> findTop20ByOrderByRedeemedAtDesc();

    @Query("SELECT COALESCE(SUM(r.discountApplied), 0) FROM WelcomeOfferRedemption r")
    BigDecimal sumTotalDiscountApplied();
}
