package com.novapetzlife.discount;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface QuantityDiscountRuleRepository extends JpaRepository<QuantityDiscountRule, Long> {
    List<QuantityDiscountRule> findByIsActiveTrueOrderByMinQuantityDescPriorityDesc();
    List<QuantityDiscountRule> findAllByOrderByMinQuantityAscPriorityAscIdAsc();
}
