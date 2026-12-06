package com.novapetzlife.discount;

import com.novapetzlife.cart.CartItem;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class QuantityDiscountService {

    private final QuantityDiscountRuleRepository ruleRepository;

    public QuantityDiscountService(QuantityDiscountRuleRepository ruleRepository) {
        this.ruleRepository = ruleRepository;
    }

    public record QuantityDiscountRequest(
            @NotBlank @Size(max = 150) String name,
            @Size(max = 400) String description,
            @NotNull @Min(1) Integer minQuantity,
            @NotBlank String discountType,
            @NotNull @DecimalMin("0.01") BigDecimal discountValue,
            @DecimalMin("0.00") BigDecimal minOrderValue,
            BigDecimal maxDiscountAmount,
            String eligibleProductIds,
            String eligibleCategorySlugs,
            String excludedProductIds,
            String excludedCategorySlugs,
            Boolean isStackable,
            Boolean isActive,
            Integer priority,
            Instant startDate,
            Instant endDate
    ) {}

    public record QuantityDiscountEvaluation(
            BigDecimal discountAmount,
            List<String> appliedRuleNames,
            int totalEligibleQuantity
    ) {}

    public record LineItemInput(Long productId, String categorySlug, int quantity, BigDecimal lineTotal) {}

    @Transactional(readOnly = true)
    public List<QuantityDiscountRule> getActiveRules() {
        Instant now = Instant.now();
        return ruleRepository.findAllByOrderByMinQuantityAscPriorityAscIdAsc().stream()
                .filter(r -> r.isCurrentlyEffective(now))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<QuantityDiscountRule> getAllRules() {
        return ruleRepository.findAllByOrderByMinQuantityAscPriorityAscIdAsc();
    }

    @Transactional
    public QuantityDiscountRule createRule(QuantityDiscountRequest req) {
        QuantityDiscountRule rule = new QuantityDiscountRule();
        applyRequest(rule, req);
        return ruleRepository.save(rule);
    }

    @Transactional
    public QuantityDiscountRule updateRule(Long id, QuantityDiscountRequest req) {
        QuantityDiscountRule rule = ruleRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Quantity discount rule not found with id: " + id));
        applyRequest(rule, req);
        return ruleRepository.save(rule);
    }

    @Transactional
    public QuantityDiscountRule toggleRule(Long id) {
        QuantityDiscountRule rule = ruleRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Quantity discount rule not found with id: " + id));
        rule.setIsActive(!Boolean.TRUE.equals(rule.getIsActive()));
        return ruleRepository.save(rule);
    }

    @Transactional
    public void deleteRule(Long id) {
        if (!ruleRepository.existsById(id)) {
            throw new IllegalArgumentException("Quantity discount rule not found with id: " + id);
        }
        ruleRepository.deleteById(id);
    }

    @Transactional(readOnly = true)
    public QuantityDiscountEvaluation evaluateCartItems(Collection<CartItem> cartItems, BigDecimal cartSubtotal) {
        if (cartItems == null || cartItems.isEmpty()) {
            return new QuantityDiscountEvaluation(BigDecimal.ZERO, List.of(), 0);
        }
        List<LineItemInput> inputs = cartItems.stream()
                .filter(ci -> ci.getProduct() != null)
                .map(ci -> new LineItemInput(
                        ci.getProduct().getId(),
                        ci.getProduct().getCategory() != null ? ci.getProduct().getCategory().getSlug() : null,
                        ci.getQuantity(),
                        ci.getTotalPrice()
                ))
                .toList();
        return evaluateLineItems(inputs, cartSubtotal);
    }

    @Transactional(readOnly = true)
    public QuantityDiscountEvaluation evaluateLineItems(List<LineItemInput> items, BigDecimal orderSubtotal) {
        if (items == null || items.isEmpty()) {
            return new QuantityDiscountEvaluation(BigDecimal.ZERO, List.of(), 0);
        }
        Instant now = Instant.now();
        List<QuantityDiscountRule> activeRules = ruleRepository.findByIsActiveTrueOrderByMinQuantityDescPriorityDesc().stream()
                .filter(r -> r.isCurrentlyEffective(now))
                .toList();

        if (activeRules.isEmpty()) {
            return new QuantityDiscountEvaluation(BigDecimal.ZERO, List.of(), 0);
        }

        BigDecimal bestNonStackableDiscount = BigDecimal.ZERO;
        String bestNonStackableName = null;
        int bestNonStackableQty = 0;

        BigDecimal stackableDiscountTotal = BigDecimal.ZERO;
        List<String> stackableNames = new ArrayList<>();
        int maxEligibleQty = 0;

        for (QuantityDiscountRule rule : activeRules) {
            if (rule.getMinOrderValue() != null && orderSubtotal.compareTo(rule.getMinOrderValue()) < 0) {
                continue;
            }

            List<LineItemInput> eligibleItems = items.stream()
                    .filter(item -> isItemEligibleForRule(item, rule))
                    .toList();

            int eligibleQty = eligibleItems.stream().mapToInt(LineItemInput::quantity).sum();
            if (eligibleQty < rule.getMinQuantity()) {
                continue;
            }
            maxEligibleQty = Math.max(maxEligibleQty, eligibleQty);

            BigDecimal eligibleSubtotal = eligibleItems.stream()
                    .map(LineItemInput::lineTotal)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);

            BigDecimal discount = computeRuleDiscount(rule, eligibleSubtotal);
            if (discount.compareTo(BigDecimal.ZERO) <= 0) {
                continue;
            }

            if (Boolean.TRUE.equals(rule.getIsStackable())) {
                stackableDiscountTotal = stackableDiscountTotal.add(discount);
                stackableNames.add(rule.getName());
            } else if (discount.compareTo(bestNonStackableDiscount) > 0) {
                bestNonStackableDiscount = discount;
                bestNonStackableName = rule.getName();
                bestNonStackableQty = eligibleQty;
            }
        }

        BigDecimal totalDiscount = bestNonStackableDiscount.add(stackableDiscountTotal);
        if (totalDiscount.compareTo(orderSubtotal) > 0) {
            totalDiscount = orderSubtotal;
        }
        totalDiscount = totalDiscount.setScale(2, RoundingMode.HALF_UP);

        List<String> appliedNames = new ArrayList<>();
        if (bestNonStackableName != null) {
            appliedNames.add(bestNonStackableName);
        }
        appliedNames.addAll(stackableNames);

        return new QuantityDiscountEvaluation(
                totalDiscount,
                appliedNames,
                Math.max(maxEligibleQty, bestNonStackableQty)
        );
    }

    private boolean isItemEligibleForRule(LineItemInput item, QuantityDiscountRule rule) {
        Set<Long> excludedIds = parseLongSet(rule.getExcludedProductIds());
        if (item.productId() != null && excludedIds.contains(item.productId())) {
            return false;
        }
        Set<String> excludedCats = parseSlugSet(rule.getExcludedCategorySlugs());
        String catSlug = item.categorySlug() != null ? item.categorySlug().trim().toLowerCase() : "";
        if (!catSlug.isEmpty() && excludedCats.contains(catSlug)) {
            return false;
        }

        Set<Long> eligibleIds = parseLongSet(rule.getEligibleProductIds());
        Set<String> eligibleCats = parseSlugSet(rule.getEligibleCategorySlugs());
        if (eligibleIds.isEmpty() && eligibleCats.isEmpty()) {
            return true;
        }
        boolean matchesId = item.productId() != null && eligibleIds.contains(item.productId());
        boolean matchesCat = !catSlug.isEmpty() && eligibleCats.contains(catSlug);
        return matchesId || matchesCat;
    }

    private BigDecimal computeRuleDiscount(QuantityDiscountRule rule, BigDecimal eligibleSubtotal) {
        if (eligibleSubtotal.compareTo(BigDecimal.ZERO) <= 0) {
            return BigDecimal.ZERO;
        }
        BigDecimal discount;
        if ("PERCENTAGE".equalsIgnoreCase(rule.getDiscountType())) {
            BigDecimal rate = rule.getDiscountValue().divide(BigDecimal.valueOf(100), 4, RoundingMode.HALF_UP);
            discount = eligibleSubtotal.multiply(rate).setScale(2, RoundingMode.HALF_UP);
        } else {
            discount = rule.getDiscountValue().setScale(2, RoundingMode.HALF_UP);
        }
        if (rule.getMaxDiscountAmount() != null && discount.compareTo(rule.getMaxDiscountAmount()) > 0) {
            discount = rule.getMaxDiscountAmount().setScale(2, RoundingMode.HALF_UP);
        }
        if (discount.compareTo(eligibleSubtotal) > 0) {
            discount = eligibleSubtotal;
        }
        return discount;
    }

    private Set<Long> parseLongSet(String csv) {
        if (csv == null || csv.isBlank()) return Set.of();
        Set<Long> result = new HashSet<>();
        for (String part : csv.split(",")) {
            String trimmed = part.trim();
            if (!trimmed.isEmpty()) {
                try {
                    result.add(Long.parseLong(trimmed));
                } catch (NumberFormatException ignored) {}
            }
        }
        return result;
    }

    private Set<String> parseSlugSet(String csv) {
        if (csv == null || csv.isBlank()) return Set.of();
        return Arrays.stream(csv.split(","))
                .map(s -> s.trim().toLowerCase())
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toSet());
    }

    private void applyRequest(QuantityDiscountRule rule, QuantityDiscountRequest req) {
        String type = req.discountType().trim().toUpperCase();
        if (!"PERCENTAGE".equals(type) && !"FIXED".equals(type)) {
            throw new IllegalArgumentException("discountType must be PERCENTAGE or FIXED");
        }
        if ("PERCENTAGE".equals(type) && req.discountValue().compareTo(BigDecimal.valueOf(100)) > 0) {
            throw new IllegalArgumentException("Percentage discount cannot exceed 100%");
        }
        if (req.startDate() != null && req.endDate() != null && !req.endDate().isAfter(req.startDate())) {
            throw new IllegalArgumentException("End date must be after start date");
        }

        rule.setName(req.name().trim());
        rule.setDescription(req.description() != null ? req.description().trim() : null);
        rule.setMinQuantity(req.minQuantity());
        rule.setDiscountType(type);
        rule.setDiscountValue(req.discountValue());
        rule.setMinOrderValue(req.minOrderValue() != null ? req.minOrderValue() : BigDecimal.ZERO);
        rule.setMaxDiscountAmount(req.maxDiscountAmount());
        rule.setEligibleProductIds(req.eligibleProductIds() != null ? req.eligibleProductIds().trim() : null);
        rule.setEligibleCategorySlugs(req.eligibleCategorySlugs() != null ? req.eligibleCategorySlugs().trim() : null);
        rule.setExcludedProductIds(req.excludedProductIds() != null ? req.excludedProductIds().trim() : null);
        rule.setExcludedCategorySlugs(req.excludedCategorySlugs() != null ? req.excludedCategorySlugs().trim() : null);
        rule.setIsStackable(req.isStackable() != null ? req.isStackable() : false);
        rule.setIsActive(req.isActive() != null ? req.isActive() : true);
        rule.setPriority(req.priority() != null ? req.priority() : 0);
        rule.setStartDate(req.startDate());
        rule.setEndDate(req.endDate());
    }
}
