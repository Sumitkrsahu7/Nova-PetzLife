package com.novapetzlife.marketing;

import com.novapetzlife.customer.Customer;
import com.novapetzlife.customer.CustomerRepository;
import com.novapetzlife.notification.Notification;
import com.novapetzlife.notification.NotificationRepository;
import com.novapetzlife.petprofile.PetProfile;
import com.novapetzlife.petprofile.PetProfileRepository;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
public class MarketingService {

    private final CustomerMarketingConsentRepository consentRepository;
    private final PushSubscriptionRepository pushSubscriptionRepository;
    private final MarketingCampaignRepository campaignRepository;
    private final CustomerRepository customerRepository;
    private final PetProfileRepository petProfileRepository;
    private final NotificationRepository notificationRepository;
    private final WhatsAppBusinessClient whatsAppClient;

    @Value("${app.customer-base-url:http://localhost:4200}")
    private String customerBaseUrl;

    public MarketingService(
            CustomerMarketingConsentRepository consentRepository,
            PushSubscriptionRepository pushSubscriptionRepository,
            MarketingCampaignRepository campaignRepository,
            CustomerRepository customerRepository,
            PetProfileRepository petProfileRepository,
            NotificationRepository notificationRepository,
            WhatsAppBusinessClient whatsAppClient) {
        this.consentRepository = consentRepository;
        this.pushSubscriptionRepository = pushSubscriptionRepository;
        this.campaignRepository = campaignRepository;
        this.customerRepository = customerRepository;
        this.petProfileRepository = petProfileRepository;
        this.notificationRepository = notificationRepository;
        this.whatsAppClient = whatsAppClient;
    }

    public record ConsentUpdateRequest(
            Boolean whatsappOptIn,
            @Size(max = 20) String whatsappPhone,
            Boolean pushOptIn,
            @Size(max = 60) String source
    ) {}

    public record PushSubscribeRequest(
            @NotBlank @Size(max = 500) String endpoint,
            @Size(max = 255) String p256dhKey,
            @Size(max = 255) String authKey,
            @Size(max = 255) String userAgent
    ) {}

    public record SegmentedCustomerDto(
            Long customerId,
            String customerName,
            String maskedEmail,
            String maskedPhone,
            List<String> petNames,
            List<String> petTypes,
            List<String> dietaryPreferences,
            boolean whatsappOptIn,
            boolean pushOptIn,
            int activePushSubscriptions
    ) {}

    public record SendCampaignRequest(
            @NotBlank @Size(max = 180) String title,
            @NotBlank String channel, // WHATSAPP, PUSH, BOTH
            @Size(max = 50) String targetPetType,
            @Size(max = 120) String targetCategorySlug,
            @NotBlank @Size(max = 2000) String messageTemplate
    ) {}

    @Transactional(readOnly = true)
    public CustomerMarketingConsent getOrDefaultConsent(Long customerId) {
        return consentRepository.findByCustomerId(customerId).orElseGet(() -> {
            CustomerMarketingConsent c = new CustomerMarketingConsent();
            c.setCustomerId(customerId);
            c.setWhatsappOptIn(false);
            c.setPushOptIn(false);
            return c;
        });
    }

    @Transactional
    public CustomerMarketingConsent updateConsent(Customer customer, ConsentUpdateRequest req, String clientIp) {
        CustomerMarketingConsent consent = consentRepository.findByCustomerId(customer.getId())
                .orElseGet(() -> {
                    CustomerMarketingConsent c = new CustomerMarketingConsent();
                    c.setCustomerId(customer.getId());
                    return c;
                });

        Instant now = Instant.now();
        if (req.whatsappOptIn() != null) {
            boolean optIn = req.whatsappOptIn();
            consent.setWhatsappOptIn(optIn);
            if (optIn) {
                String phone = (req.whatsappPhone() != null && !req.whatsappPhone().isBlank())
                        ? req.whatsappPhone().trim()
                        : customer.getPhone();
                if (phone == null || phone.isBlank()) {
                    throw new IllegalArgumentException("Phone number is required to opt in to WhatsApp updates");
                }
                consent.setWhatsappPhone(phone);
                consent.setWhatsappConsentedAt(now);
                consent.setWhatsappWithdrawnAt(null);
            } else {
                consent.setWhatsappWithdrawnAt(now);
            }
        }
        if (req.pushOptIn() != null) {
            consent.setPushOptIn(req.pushOptIn());
            if (Boolean.TRUE.equals(req.pushOptIn())) {
                consent.setPushConsentedAt(now);
            }
        }
        if (req.source() != null && !req.source().isBlank()) {
            consent.setConsentSource(req.source().trim());
        }
        if (clientIp != null && !clientIp.isBlank()) {
            consent.setConsentIp(clientIp);
        }

        return consentRepository.save(consent);
    }

    @Transactional
    public CustomerMarketingConsent withdrawWhatsAppConsent(Customer customer) {
        CustomerMarketingConsent consent = consentRepository.findByCustomerId(customer.getId())
                .orElseGet(() -> {
                    CustomerMarketingConsent c = new CustomerMarketingConsent();
                    c.setCustomerId(customer.getId());
                    return c;
                });
        consent.setWhatsappOptIn(false);
        consent.setWhatsappWithdrawnAt(Instant.now());
        return consentRepository.save(consent);
    }

    @Transactional
    public PushSubscription registerPushSubscription(Customer customer, PushSubscribeRequest req) {
        String endpoint = req.endpoint().trim();
        if (!endpoint.startsWith("https://") && !endpoint.startsWith("http://localhost")) {
            throw new IllegalArgumentException("Push subscription endpoint must use HTTPS");
        }
        String hash = sha256Hex(endpoint);

        PushSubscription sub = pushSubscriptionRepository.findByEndpointHash(hash)
                .orElseGet(PushSubscription::new);
        sub.setCustomerId(customer.getId());
        sub.setEndpoint(endpoint);
        sub.setEndpointHash(hash);
        sub.setP256dhKey(req.p256dhKey());
        sub.setAuthKey(req.authKey());
        sub.setUserAgent(req.userAgent());
        sub.setIsActive(true);
        sub.setLastUsedAt(Instant.now());
        sub.setExpiresAt(Instant.now().plus(90, ChronoUnit.DAYS));

        CustomerMarketingConsent consent = consentRepository.findByCustomerId(customer.getId())
                .orElseGet(() -> {
                    CustomerMarketingConsent c = new CustomerMarketingConsent();
                    c.setCustomerId(customer.getId());
                    return c;
                });
        consent.setPushOptIn(true);
        consent.setPushConsentedAt(Instant.now());
        consentRepository.save(consent);

        return pushSubscriptionRepository.save(sub);
    }

    @Transactional
    public void deactivatePushSubscription(Customer customer, String endpoint) {
        if (endpoint != null && !endpoint.isBlank()) {
            String hash = sha256Hex(endpoint.trim());
            pushSubscriptionRepository.findByEndpointHash(hash).ifPresent(sub -> {
                if (sub.getCustomerId().equals(customer.getId())) {
                    sub.setIsActive(false);
                    pushSubscriptionRepository.save(sub);
                }
            });
        }
        if (pushSubscriptionRepository.findByCustomerIdAndIsActiveTrue(customer.getId()).isEmpty()) {
            consentRepository.findByCustomerId(customer.getId()).ifPresent(consent -> {
                consent.setPushOptIn(false);
                consentRepository.save(consent);
            });
        }
    }

    @Transactional
    public CustomerMarketingConsent disablePushNotifications(Customer customer) {
        List<PushSubscription> activeSubs = pushSubscriptionRepository.findByCustomerIdAndIsActiveTrue(customer.getId());
        for (PushSubscription sub : activeSubs) {
            sub.setIsActive(false);
        }
        pushSubscriptionRepository.saveAll(activeSubs);

        CustomerMarketingConsent consent = consentRepository.findByCustomerId(customer.getId())
                .orElseGet(() -> {
                    CustomerMarketingConsent c = new CustomerMarketingConsent();
                    c.setCustomerId(customer.getId());
                    return c;
                });
        consent.setPushOptIn(false);
        return consentRepository.save(consent);
    }

    @Transactional
    public long cleanupExpiredSubscriptions() {
        return pushSubscriptionRepository.deleteByIsActiveFalseOrExpiresAtBefore(Instant.now());
    }

    @Transactional(readOnly = true)
    public List<SegmentedCustomerDto> segmentCustomers(
            String petType,
            String dietaryPreference,
            Boolean whatsappOnly,
            Boolean pushOnly) {

        List<PetProfile> allPets = petProfileRepository.findAll();
        Map<Long, List<PetProfile>> petsByCustomer = new LinkedHashMap<>();
        for (PetProfile pet : allPets) {
            if (pet.getCustomer() == null || pet.getCustomer().getId() == null) continue;
            if (petType != null && !petType.isBlank() && !"All".equalsIgnoreCase(petType.trim())) {
                if (pet.getPetType() == null || !pet.getPetType().equalsIgnoreCase(petType.trim())) {
                    continue;
                }
            }
            if (dietaryPreference != null && !dietaryPreference.isBlank()) {
                String diet = pet.getDietaryPreferences() != null ? pet.getDietaryPreferences().toLowerCase() : "";
                if (!diet.contains(dietaryPreference.trim().toLowerCase())) {
                    continue;
                }
            }
            petsByCustomer.computeIfAbsent(pet.getCustomer().getId(), k -> new ArrayList<>()).add(pet);
        }

        List<SegmentedCustomerDto> segments = new ArrayList<>();
        for (Map.Entry<Long, List<PetProfile>> entry : petsByCustomer.entrySet()) {
            Long customerId = entry.getKey();
            List<PetProfile> pets = entry.getValue();
            Customer customer = pets.get(0).getCustomer();
            CustomerMarketingConsent consent = getOrDefaultConsent(customerId);
            int pushCount = pushSubscriptionRepository.findByCustomerIdAndIsActiveTrue(customerId).size();

            boolean waOpt = Boolean.TRUE.equals(consent.getWhatsappOptIn());
            boolean pushOpt = Boolean.TRUE.equals(consent.getPushOptIn());

            if (Boolean.TRUE.equals(whatsappOnly) && !waOpt) continue;
            if (Boolean.TRUE.equals(pushOnly) && (!pushOpt || pushCount == 0)) continue;

            segments.add(new SegmentedCustomerDto(
                    customerId,
                    (customer.getFirstName() + " " + (customer.getLastName() != null ? customer.getLastName() : "")).trim(),
                    maskEmail(customer.getEmail()),
                    maskPhone(consent.getWhatsappPhone() != null ? consent.getWhatsappPhone() : customer.getPhone()),
                    pets.stream().map(PetProfile::getPetName).distinct().toList(),
                    pets.stream().map(PetProfile::getPetType).distinct().toList(),
                    pets.stream().map(PetProfile::getDietaryPreferences).filter(Objects::nonNull).filter(s -> !s.isBlank()).distinct().toList(),
                    waOpt,
                    pushOpt,
                    pushCount
            ));
        }
        return segments;
    }

    @Transactional
    public MarketingCampaign sendTargetedCampaign(SendCampaignRequest req, String adminEmail) {
        String channel = req.channel().trim().toUpperCase();
        if (!"WHATSAPP".equals(channel) && !"PUSH".equals(channel) && !"BOTH".equals(channel)) {
            throw new IllegalArgumentException("channel must be WHATSAPP, PUSH, or BOTH");
        }

        List<SegmentedCustomerDto> segment = segmentCustomers(req.targetPetType(), null, false, false);
        int targeted = 0;
        int sent = 0;
        int failed = 0;

        for (SegmentedCustomerDto target : segment) {
            Customer customer = customerRepository.findById(target.customerId()).orElse(null);
            if (customer == null) continue;

            String primaryPetName = target.petNames().isEmpty() ? "your pet" : target.petNames().get(0);
            String primaryPetType = target.petTypes().isEmpty() ? "Pet" : target.petTypes().get(0);
            String personalizedMessage = req.messageTemplate()
                    .replace("{{petName}}", primaryPetName)
                    .replace("{{petType}}", primaryPetType)
                    .replace("{{customerName}}", customer.getFirstName() != null ? customer.getFirstName() : "Pet Parent");

            boolean sendWa = ("WHATSAPP".equals(channel) || "BOTH".equals(channel)) && target.whatsappOptIn();
            boolean sendPush = ("PUSH".equals(channel) || "BOTH".equals(channel)) && target.pushOptIn() && target.activePushSubscriptions() > 0;

            if (!sendWa && !sendPush) {
                continue; // Strictly respect consent
            }
            targeted++;

            if (sendWa) {
                CustomerMarketingConsent consent = getOrDefaultConsent(customer.getId());
                String phone = consent.getWhatsappPhone() != null ? consent.getWhatsappPhone() : customer.getPhone();
                WhatsAppBusinessClient.DispatchResult result = whatsAppClient.sendTextMessage(phone, personalizedMessage);
                notificationRepository.save(new Notification(
                        customer,
                        phone != null ? phone : "unknown",
                        "WHATSAPP",
                        "PET_CAMPAIGN",
                        req.title().trim(),
                        personalizedMessage,
                        result.sent() ? "SENT" : "FAILED"
                ));
                if (result.sent()) sent++; else failed++;
            }

            if (sendPush) {
                notificationRepository.save(new Notification(
                        customer,
                        customer.getEmail() != null ? customer.getEmail() : "customer-" + customer.getId(),
                        "IN_APP",
                        "PET_PUSH_CAMPAIGN",
                        req.title().trim(),
                        personalizedMessage,
                        "SENT"
                ));
                sent++;
            }
        }

        MarketingCampaign campaign = new MarketingCampaign();
        campaign.setTitle(req.title().trim());
        campaign.setChannel(channel);
        campaign.setTargetPetType(req.targetPetType());
        campaign.setTargetCategorySlug(req.targetCategorySlug());
        campaign.setMessageTemplate(req.messageTemplate().trim());
        campaign.setTargetCount(targeted);
        campaign.setSentCount(sent);
        campaign.setFailedCount(failed);
        campaign.setStatus("COMPLETED");
        campaign.setCreatedBy(adminEmail);
        return campaignRepository.save(campaign);
    }

    @Transactional
    public int dispatchDailyOfferWhatsAppToRegisteredCustomers(String offerTitle, String offerDescription, String couponCode) {
        return dispatchDailyOfferWhatsAppToRegisteredCustomers(offerTitle, offerDescription, couponCode, null, false);
    }

    @Transactional
    public int dispatchDailyOfferWhatsAppToRegisteredCustomers(
            String offerTitle,
            String offerDescription,
            String couponCode,
            String applicableCategorySlugs,
            boolean skipIfAlreadySentToday) {
        String offerLink = buildDailyOfferDeepLink(applicableCategorySlugs, couponCode);
        Instant startOfTodayIst = LocalDate.now(ZoneId.of("Asia/Kolkata"))
                .atStartOfDay(ZoneId.of("Asia/Kolkata"))
                .toInstant();

        List<Customer> customers = customerRepository.findAll();
        int sentCount = 0;
        for (Customer customer : customers) {
            if (Boolean.TRUE.equals(customer.getIsGuest())) continue;
            Optional<CustomerMarketingConsent> existingConsent = consentRepository.findByCustomerId(customer.getId());
            // Respect explicit opt-out if customer withdrew consent
            if (existingConsent.isPresent() && Boolean.FALSE.equals(existingConsent.get().getWhatsappOptIn())
                    && existingConsent.get().getWhatsappWithdrawnAt() != null) {
                continue;
            }
            String phone = existingConsent.map(CustomerMarketingConsent::getWhatsappPhone)
                    .filter(p -> p != null && !p.isBlank())
                    .orElse(customer.getPhone());
            if (phone == null || phone.isBlank()) continue;

            if (skipIfAlreadySentToday
                    && notificationRepository.existsByRecipientAndTemplateAndCreatedAtAfter(phone, "DAILY_OFFER_WA", startOfTodayIst)) {
                continue;
            }

            List<PetProfile> pets = petProfileRepository.findByCustomerIdOrderByCreatedAtDesc(customer.getId());
            String petGreeting = pets.isEmpty()
                    ? "your pet"
                    : pets.get(0).getPetName();
            String codePart = (couponCode != null && !couponCode.isBlank()) ? " Use code: " + couponCode + "." : "";
            String body = String.format("Hi %s! Special Offer of the Day for %s: %s — %s%s View offer: %s",
                    customer.getFirstName() != null ? customer.getFirstName() : "Pet Parent",
                    petGreeting,
                    offerTitle,
                    offerDescription,
                    codePart,
                    offerLink);

            WhatsAppBusinessClient.DispatchResult res = whatsAppClient.sendTextMessage(phone, body);
            notificationRepository.save(new Notification(
                    customer,
                    phone,
                    "WHATSAPP",
                    "DAILY_OFFER_WA",
                    offerTitle,
                    body,
                    res.sent() ? "SENT" : "FAILED"
            ));
            if (res.sent()) sentCount++;
        }
        return sentCount;
    }

    private String buildDailyOfferDeepLink(String applicableCategorySlugs, String couponCode) {
        String base = (customerBaseUrl != null && !customerBaseUrl.isBlank())
                ? customerBaseUrl.replaceAll("/+$", "")
                : "http://localhost:4200";
        String firstCategory = null;
        if (applicableCategorySlugs != null && !applicableCategorySlugs.isBlank()) {
            firstCategory = Arrays.stream(applicableCategorySlugs.split(","))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .findFirst()
                    .orElse(null);
        }
        StringBuilder url = new StringBuilder(base).append("/shop");
        if (firstCategory != null) {
            url.append("?department=").append(URLEncoder.encode(firstCategory, StandardCharsets.UTF_8));
        } else {
            url.append("?view=all");
        }
        if (couponCode != null && !couponCode.isBlank()) {
            url.append("&coupon=").append(URLEncoder.encode(couponCode.trim().toUpperCase(), StandardCharsets.UTF_8));
        }
        return url.toString();
    }

    @Transactional(readOnly = true)
    public List<MarketingCampaign> getCampaignHistory() {
        return campaignRepository.findTop50ByOrderByCreatedAtDesc();
    }

    private String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    private String maskEmail(String email) {
        if (email == null || !email.contains("@")) return "***";
        int idx = email.indexOf('@');
        if (idx <= 2) return "***" + email.substring(idx);
        return email.substring(0, 2) + "***" + email.substring(idx);
    }

    private String maskPhone(String phone) {
        if (phone == null || phone.length() < 4) return "****";
        return "******" + phone.substring(phone.length() - 4);
    }
}
