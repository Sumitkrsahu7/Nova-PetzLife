package com.novapetzlife.marketing;

import org.springframework.data.jpa.repository.JpaRepository;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface PushSubscriptionRepository extends JpaRepository<PushSubscription, Long> {
    List<PushSubscription> findByCustomerIdAndIsActiveTrue(Long customerId);
    Optional<PushSubscription> findByEndpointHash(String endpointHash);
    long deleteByIsActiveFalseOrExpiresAtBefore(Instant cutoff);
}
