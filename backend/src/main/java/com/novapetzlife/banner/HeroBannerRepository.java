package com.novapetzlife.banner;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface HeroBannerRepository extends JpaRepository<HeroBanner, Long> {
    List<HeroBanner> findByIsActiveTrueOrderByDisplayOrderAscIdAsc();
    List<HeroBanner> findAllByOrderByDisplayOrderAscIdAsc();
}
