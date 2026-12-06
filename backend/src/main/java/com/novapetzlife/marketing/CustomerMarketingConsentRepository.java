package com.novapetzlife.marketing;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;

public interface CustomerMarketingConsentRepository extends JpaRepository<CustomerMarketingConsent, Long> {
    Optional<CustomerMarketingConsent> findByCustomerId(Long customerId);
    List<CustomerMarketingConsent> findByWhatsappOptInTrue();
    List<CustomerMarketingConsent> findByPushOptInTrue();
}
