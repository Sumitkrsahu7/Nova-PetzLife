package com.novapetzlife.marketing;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;

import java.util.Map;

/**
 * Official WhatsApp Business Cloud API integration client.
 * Credentials remain strictly on the backend via environment properties.
 */
@Component
public class WhatsAppBusinessClient {

    private static final Logger log = LoggerFactory.getLogger(WhatsAppBusinessClient.class);

    @Value("${whatsapp.api.enabled:false}")
    private boolean enabled;

    @Value("${whatsapp.api.base-url:https://graph.facebook.com/v20.0}")
    private String baseUrl;

    @Value("${whatsapp.api.phone-number-id:}")
    private String phoneNumberId;

    @Value("${whatsapp.api.access-token:}")
    private String accessToken;

    private final RestTemplate restTemplate = new RestTemplate();

    public record DispatchResult(boolean sent, String status, String detail) {}

    public boolean isConfigured() {
        return enabled
                && phoneNumberId != null && !phoneNumberId.isBlank()
                && accessToken != null && !accessToken.isBlank();
    }

    public DispatchResult sendTextMessage(String toPhoneE164, String messageBody) {
        if (toPhoneE164 == null || toPhoneE164.isBlank()) {
            return new DispatchResult(false, "FAILED", "Missing recipient phone number");
        }
        String normalizedPhone = normalizeToE164Digits(toPhoneE164);

        if (!isConfigured()) {
            log.info("[WhatsApp Cloud API - Dry/Unconfigured] Would send to {}: {}", maskPhone(normalizedPhone), messageBody);
            return new DispatchResult(true, "QUEUED_SANDBOX", "WhatsApp Cloud API credentials not configured; logged safely.");
        }

        try {
            String url = baseUrl.replaceAll("/+$", "") + "/" + phoneNumberId.trim() + "/messages";
            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            headers.setBearerAuth(accessToken.trim());

            Map<String, Object> payload = Map.of(
                    "messaging_product", "whatsapp",
                    "recipient_type", "individual",
                    "to", normalizedPhone,
                    "type", "text",
                    "text", Map.of("preview_url", false, "body", messageBody)
            );

            ResponseEntity<String> response = restTemplate.postForEntity(url, new HttpEntity<>(payload, headers), String.class);
            if (response.getStatusCode().is2xxSuccessful()) {
                return new DispatchResult(true, "SENT", "Dispatched via WhatsApp Business Cloud API");
            }
            return new DispatchResult(false, "FAILED", "HTTP " + response.getStatusCode().value());
        } catch (Exception ex) {
            log.warn("WhatsApp Cloud API dispatch failed for {}: {}", maskPhone(normalizedPhone), ex.getMessage());
            return new DispatchResult(false, "FAILED", ex.getMessage());
        }
    }

    private String normalizeToE164Digits(String raw) {
        String digits = raw.replaceAll("[^0-9]", "");
        if (digits.length() == 10) {
            return "91" + digits; // Default India country code for 10-digit local numbers
        }
        return digits;
    }

    private String maskPhone(String digits) {
        if (digits.length() <= 4) return "****";
        return "******" + digits.substring(digits.length() - 4);
    }
}
