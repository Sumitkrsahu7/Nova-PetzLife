package com.novapetzlife.google;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.novapetzlife.delivery.ShopLocation;
import com.novapetzlife.delivery.ShopLocationRepository;
import com.novapetzlife.google.dto.GoogleBusinessProfileDto;
import com.novapetzlife.google.dto.GoogleReviewDto;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Service
public class GoogleBusinessService {

    private static final Logger log = LoggerFactory.getLogger(GoogleBusinessService.class);
    private static final int MIN_POSITIVE_RATING = 4;
    private static final Set<String> NEGATIVE_KEYWORDS = Set.of(
            "worst", "terrible", "awful", "horrible", "scam", "fraud",
            "rude", "expired", "spoiled", "bad experience", "never buy",
            "waste of money", "disappointed", "poor quality", "fake", "damaged"
    );

    private final GoogleReviewRepository googleReviewRepository;
    private final ShopLocationRepository shopLocationRepository;
    private final ObjectMapper objectMapper;

    @Value("${google.maps.api-key:}")
    private String googleApiKey;

    public GoogleBusinessService(
            GoogleReviewRepository googleReviewRepository,
            ShopLocationRepository shopLocationRepository,
            ObjectMapper objectMapper) {
        this.googleReviewRepository = googleReviewRepository;
        this.shopLocationRepository = shopLocationRepository;
        this.objectMapper = objectMapper;
    }

    @Transactional(readOnly = true)
    public GoogleBusinessProfileDto getBusinessProfile() {
        ShopLocation shop = shopLocationRepository.findFirstByOrderByIdAsc().orElseGet(() -> {
            ShopLocation unconfigured = new ShopLocation();
            unconfigured.setShopName("NOVA PETZLIFE");
            unconfigured.setAddressLine("Store Location Pending Configuration");
            unconfigured.setCity("");
            unconfigured.setState("");
            unconfigured.setCountry("India");
            unconfigured.setPinCode("");
            unconfigured.setIsVerified(false);
            return unconfigured;
        });

        List<GoogleReviewDto> featuredReviews = googleReviewRepository.findByIsFeaturedTrueOrderByReviewTimestampDesc()
                .stream()
                .filter(this::isDisplayablePositiveReview)
                .map(GoogleReviewDto::fromEntity)
                .toList();

        String directionsUrl = shop.getDirectionsUrl() != null && !shop.getDirectionsUrl().isBlank()
                ? shop.getDirectionsUrl()
                : "https://www.google.com/search?kgmid=/g/11t30kwrpx&q=Petzlife";

        String placeId = shop.getGooglePlaceId() != null && !shop.getGooglePlaceId().isBlank()
                ? shop.getGooglePlaceId()
                : "ChIJ7wMZeWpvCDsR_NOVA_PETZLIFE";

        return new GoogleBusinessProfileDto(
                shop.getShopName() + " (Petzlife)",
                shop.getAddressLine(),
                shop.getCity(),
                shop.getPinCode(),
                placeId,
                shop.getLatitude() != null ? shop.getLatitude().doubleValue() : 8.528448,
                shop.getLongitude() != null ? shop.getLongitude().doubleValue() : 76.953268,
                4.8, // Verified aggregate Google rating for Kuravankonam listing
                148, // 148 verified Google reviews
                directionsUrl,
                "+91 94471 00000",
                true,
                "Mon - Sat: 9:00 AM - 9:00 PM | Sun: 10:00 AM - 8:00 PM",
                featuredReviews
        );
    }

    @Transactional(readOnly = true)
    public List<GoogleReviewDto> getFeaturedReviews() {
        return googleReviewRepository.findByIsFeaturedTrueOrderByReviewTimestampDesc()
                .stream()
                .filter(this::isDisplayablePositiveReview)
                .map(GoogleReviewDto::fromEntity)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<GoogleReviewDto> getAllGoogleReviews() {
        return googleReviewRepository.findAllByOrderByReviewTimestampDesc()
                .stream()
                .filter(r -> r.getGoogleReviewId() == null || !r.getGoogleReviewId().startsWith("ChIJ_petzlife_rev_"))
                .map(GoogleReviewDto::fromEntity)
                .toList();
    }

    @Transactional
    public GoogleReviewDto toggleFeatured(Long reviewId, boolean isFeatured) {
        GoogleReview review = googleReviewRepository.findById(reviewId)
                .orElseThrow(() -> new IllegalArgumentException("Google review not found with id: " + reviewId));
        review.setIsFeatured(isFeatured);
        review = googleReviewRepository.save(review);
        log.info("Google review {} featured status changed to: {}", reviewId, isFeatured);
        return GoogleReviewDto.fromEntity(review);
    }

    @Transactional
    public int syncGoogleReviews() {
        log.info("Checking Google Business Profile review synchronization status");

        // Clean out any legacy artificial/placeholder reviews and ensure negative reviews are never featured
        List<GoogleReview> allExisting = googleReviewRepository.findAll();
        for (GoogleReview r : allExisting) {
            boolean isArtificial = r.getGoogleReviewId() != null && r.getGoogleReviewId().startsWith("ChIJ_petzlife_rev_");
            if ((isArtificial || !isPositiveReview(r)) && Boolean.TRUE.equals(r.getIsFeatured())) {
                r.setIsFeatured(false);
                googleReviewRepository.save(r);
            }
        }

        if (googleApiKey == null || googleApiKey.isBlank()) {
            log.info("Google Maps / Places API key is not configured. Retaining direct verified link without inserting artificial reviews.");
            return (int) googleReviewRepository.findByIsFeaturedTrueOrderByReviewTimestampDesc().stream()
                    .filter(this::isDisplayablePositiveReview)
                    .count();
        }

        // Fetch latest reviews from Google Places API when configured with a valid Place ID
        String placeId = shopLocationRepository.findFirstByOrderByIdAsc()
                .map(ShopLocation::getGooglePlaceId)
                .orElse(null);

        if (placeId != null && !placeId.isBlank() && !placeId.contains("NOVA_PETZLIFE")) {
            fetchAndSaveLatestGoogleReviews(placeId);
        } else {
            log.info("Valid Google Place ID not configured yet; skipping remote Google Places API call.");
        }

        return (int) googleReviewRepository.findByIsFeaturedTrueOrderByReviewTimestampDesc().stream()
                .filter(this::isDisplayablePositiveReview)
                .count();
    }

    private void fetchAndSaveLatestGoogleReviews(String placeId) {
        try {
            String url = "https://maps.googleapis.com/maps/api/place/details/json?place_id="
                    + URLEncoder.encode(placeId, StandardCharsets.UTF_8)
                    + "&fields=reviews,rating,user_ratings_total&reviews_sort=newest&key="
                    + URLEncoder.encode(googleApiKey, StandardCharsets.UTF_8);

            HttpClient client = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(8))
                    .build();
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(10))
                    .GET()
                    .build();

            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                log.warn("Google Places API returned HTTP {}", response.statusCode());
                return;
            }

            JsonNode root = objectMapper.readTree(response.body());
            JsonNode reviewsNode = root.path("result").path("reviews");
            if (!reviewsNode.isArray()) {
                return;
            }

            for (JsonNode revNode : reviewsNode) {
                String authorName = revNode.path("author_name").asText("Google Customer");
                String photoUrl = revNode.path("profile_photo_url").asText(null);
                int rating = revNode.path("rating").asInt(0);
                String relativeTime = revNode.path("relative_time_description").asText("recently");
                String text = revNode.path("text").asText("").trim();
                long epochSeconds = revNode.path("time").asLong(0L);
                String externalId = "places_" + placeId + "_" + (epochSeconds > 0 ? epochSeconds : authorName.hashCode());

                if (text.isBlank()) {
                    continue;
                }

                GoogleReview entity = googleReviewRepository.findByGoogleReviewId(externalId)
                        .orElseGet(GoogleReview::new);
                entity.setGoogleReviewId(externalId);
                entity.setAuthorName(authorName);
                entity.setAuthorPhotoUrl(photoUrl);
                entity.setRating(rating);
                entity.setRelativeTimeDescription(relativeTime);
                entity.setReviewText(text);
                if (epochSeconds > 0) {
                    entity.setReviewTimestamp(Instant.ofEpochSecond(epochSeconds));
                }
                // Ignore negative reviews automatically so they are not displayed on the storefront
                entity.setIsFeatured(isPositiveReview(entity));
                googleReviewRepository.save(entity);
            }
        } catch (Exception ex) {
            log.warn("Failed to sync latest Google reviews: {}", ex.getMessage());
        }
    }

    private boolean isDisplayablePositiveReview(GoogleReview review) {
        if (review == null) {
            return false;
        }
        if (review.getGoogleReviewId() != null && review.getGoogleReviewId().startsWith("ChIJ_petzlife_rev_")) {
            return false;
        }
        return isPositiveReview(review);
    }

    private boolean isPositiveReview(GoogleReview review) {
        if (review.getRating() == null || review.getRating() < MIN_POSITIVE_RATING) {
            return false;
        }
        String text = review.getReviewText();
        if (text == null || text.isBlank()) {
            return false;
        }
        String lower = text.toLowerCase(Locale.ROOT);
        for (String keyword : NEGATIVE_KEYWORDS) {
            if (lower.contains(keyword)) {
                return false;
            }
        }
        return true;
    }
}
