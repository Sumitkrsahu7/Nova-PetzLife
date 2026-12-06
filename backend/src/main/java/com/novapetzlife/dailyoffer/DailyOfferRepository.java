package com.novapetzlife.dailyoffer;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface DailyOfferRepository extends JpaRepository<DailyOffer, Long> {
    List<DailyOffer> findByIsActiveTrueOrderByUpdatedAtDescIdDesc();
    List<DailyOffer> findAllByOrderByUpdatedAtDescIdDesc();
}
