package com.novapetzlife;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.novapetzlife.banner.HeroBannerService;
import com.novapetzlife.cart.AddToCartRequest;
import com.novapetzlife.cart.CartService;
import com.novapetzlife.customer.AddressCreateRequest;
import com.novapetzlife.customer.Customer;
import com.novapetzlife.customer.CustomerRepository;
import com.novapetzlife.dailyoffer.DailyOffer;
import com.novapetzlife.dailyoffer.DailyOfferRepository;
import com.novapetzlife.dailyoffer.DailyOfferService;
import com.novapetzlife.discount.QuantityDiscountService;
import com.novapetzlife.inventory.Inventory;
import com.novapetzlife.inventory.InventoryRepository;
import com.novapetzlife.marketing.CustomerMarketingConsent;
import com.novapetzlife.marketing.MarketingCampaign;
import com.novapetzlife.marketing.MarketingService;
import com.novapetzlife.marketing.PushSubscriptionRepository;
import com.novapetzlife.order.CheckoutRequest;
import com.novapetzlife.order.OrderService;
import com.novapetzlife.paymentpricing.PaymentPricingService;
import com.novapetzlife.petprofile.PetProfile;
import com.novapetzlife.petprofile.PetProfileRepository;
import com.novapetzlife.product.Product;
import com.novapetzlife.product.ProductRepository;
import com.novapetzlife.user.User;
import com.novapetzlife.user.UserRepository;
import com.novapetzlife.welcome.WelcomeOfferRedemptionRepository;
import com.novapetzlife.welcome.WelcomeOfferService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
public class NewFeaturesIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private WelcomeOfferService welcomeOfferService;
    @Autowired private DailyOfferService dailyOfferService;
    @Autowired private DailyOfferRepository dailyOfferRepository;
    @Autowired private QuantityDiscountService quantityDiscountService;
    @Autowired private PaymentPricingService paymentPricingService;
    @Autowired private HeroBannerService heroBannerService;
    @Autowired private MarketingService marketingService;
    @Autowired private CustomerRepository customerRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private PetProfileRepository petProfileRepository;
    @Autowired private PushSubscriptionRepository pushSubscriptionRepository;
    @Autowired private CartService cartService;
    @Autowired private OrderService orderService;
    @Autowired private ProductRepository productRepository;
    @Autowired private InventoryRepository inventoryRepository;
    @Autowired private WelcomeOfferRedemptionRepository welcomeOfferRedemptionRepository;

    @Test
    void testPublicEndpointsAccessibleWithoutAuth() throws Exception {
        mockMvc.perform(get("/api/v1/banners"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.length()").value(3));

        mockMvc.perform(get("/api/v1/daily-offer/active"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.title").exists());

        mockMvc.perform(get("/api/v1/discounts/quantity/active"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        mockMvc.perform(get("/api/v1/payment-pricing/preview").param("amount", "1000"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.upiPayableAmount").value(1000.0));

        mockMvc.perform(get("/api/v1/welcome-offer/public"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));
    }

    @Test
    @WithMockUser(username = "cust@example.com", authorities = {"ROLE_CUSTOMER"})
    void testAdminEndpointsRejectCustomerRole() throws Exception {
        mockMvc.perform(get("/api/v1/admin/banners")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/daily-offers")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/quantity-discounts")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/payment-pricing")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/welcome-offer")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/marketing/segments")).andExpect(status().isForbidden());
    }

    @Test
    void testHeroBannerCrudAndOrdering() {
        var created = heroBannerService.createBanner(new HeroBannerService.HeroBannerRequest(
                "Monsoon Sale", "Flat 15% Off", "Keep pets dry & healthy",
                "assets/images/shop/promo-dog.jpg", null,
                "Shop Monsoon", "/shop?department=dog-care", null, null,
                "custom", 4, true
        ));
        assertNotNull(created.getId());
        assertEquals(4, heroBannerService.getActiveBanners().size());

        heroBannerService.toggleStatus(created.getId());
        assertEquals(3, heroBannerService.getActiveBanners().size());

        heroBannerService.deleteBanner(created.getId());
        assertEquals(3, heroBannerService.getAllBanners().size());
    }

    @Test
    void testDailyOfferContinuityAndExpiry() {
        // Offer created 3 days ago with no expiry continues automatically
        DailyOffer pastOffer = new DailyOffer();
        pastOffer.setTitle("3-Day Continuous Deal");
        pastOffer.setDescription("Continues across days automatically");
        pastOffer.setDiscountType("PERCENTAGE");
        pastOffer.setDiscountValue(new BigDecimal("15.00"));
        pastOffer.setIsActive(true);
        pastOffer.setValidFrom(Instant.now().minus(3, ChronoUnit.DAYS));
        pastOffer.setExpiresAt(null);
        dailyOfferRepository.save(pastOffer);

        var active = dailyOfferService.getActiveOffer();
        assertTrue(active.isPresent());
        assertEquals("3-Day Continuous Deal", active.get().getTitle());

        // Expired offer is NOT returned
        pastOffer.setExpiresAt(Instant.now().minus(1, ChronoUnit.HOURS));
        dailyOfferRepository.save(pastOffer);
        assertNotEquals("3-Day Continuous Deal", dailyOfferService.getActiveOffer().map(DailyOffer::getTitle).orElse(""));
    }

    @Test
    void testQuantityDiscountTierSelectionAndExclusions() {
        quantityDiscountService.createRule(new QuantityDiscountService.QuantityDiscountRequest(
                "Test Tier 1", null, 1, "PERCENTAGE", new BigDecimal("10.00"),
                BigDecimal.ZERO, null, null, null, "999", null, false, true, 1, null, null
        ));
        quantityDiscountService.createRule(new QuantityDiscountService.QuantityDiscountRequest(
                "Test Tier 3", null, 3, "PERCENTAGE", new BigDecimal("15.00"),
                BigDecimal.ZERO, null, null, null, "999", null, false, true, 2, null, null
        ));
        quantityDiscountService.createRule(new QuantityDiscountService.QuantityDiscountRequest(
                "Test Tier 5", null, 5, "PERCENTAGE", new BigDecimal("20.00"),
                BigDecimal.ZERO, null, null, null, "999", null, false, true, 3, null, null
        ));

        var items3 = List.of(new QuantityDiscountService.LineItemInput(1L, "dog-food", 3, new BigDecimal("1000.00")));
        var eval3 = quantityDiscountService.evaluateLineItems(items3, new BigDecimal("1000.00"));
        assertEquals(new BigDecimal("150.00"), eval3.discountAmount());

        var items5 = List.of(new QuantityDiscountService.LineItemInput(1L, "dog-food", 5, new BigDecimal("1000.00")));
        var eval5 = quantityDiscountService.evaluateLineItems(items5, new BigDecimal("1000.00"));
        assertEquals(new BigDecimal("200.00"), eval5.discountAmount());

        // Excluded product 999 gets 0 discount
        var excluded = List.of(new QuantityDiscountService.LineItemInput(999L, "dog-food", 5, new BigDecimal("1000.00")));
        var evalExcl = quantityDiscountService.evaluateLineItems(excluded, new BigDecimal("1000.00"));
        assertEquals(0, BigDecimal.ZERO.compareTo(evalExcl.discountAmount()));
    }

    @Test
    void testCodVsUpiPaymentPricing() {
        paymentPricingService.updateConfig(new PaymentPricingService.PaymentPricingUpdateRequest(
                true, "FIXED", new BigDecimal("40.00"), new BigDecimal("2.00"),
                BigDecimal.ZERO, new BigDecimal("150.00"), null, "COD Handling Fee"
        ));
        var preview = paymentPricingService.preview(new BigDecimal("1000.00"));
        assertEquals(new BigDecimal("1000.00"), preview.upiPayableAmount());
        assertEquals(new BigDecimal("40.00"), preview.codFee());
        assertEquals(new BigDecimal("1040.00"), preview.codPayableAmount());

        // Percentage mode with cap
        paymentPricingService.updateConfig(new PaymentPricingService.PaymentPricingUpdateRequest(
                true, "PERCENTAGE", new BigDecimal("40.00"), new BigDecimal("5.00"),
                new BigDecimal("20.00"), new BigDecimal("100.00"), null, "COD 5% Fee"
        ));
        assertEquals(new BigDecimal("50.00"), paymentPricingService.calculateCodFee(new BigDecimal("1000.00"), "COD"));
        assertEquals(new BigDecimal("100.00"), paymentPricingService.calculateCodFee(new BigDecimal("5000.00"), "COD"));
        assertEquals(new BigDecimal("0.00"), paymentPricingService.calculateCodFee(new BigDecimal("1000.00"), "UPI"));
    }

    @Test
    void testWelcomeOfferEligibilityAndAntiAbuse() {
        welcomeOfferService.updateConfig(new WelcomeOfferService.WelcomeOfferUpdateRequest(
                true, "DIRECT_PERCENTAGE", new BigDecimal("10.00"), "WELCOME10",
                new BigDecimal("500.00"), new BigDecimal("200.00"),
                "Welcome!", "First order 10% off", null, null
        ));

        Customer c1 = customerRepository.save(new Customer(null, "first.user+1@gmail.com", "+919876500001", "Asha", "Nair", false));
        var elig1 = welcomeOfferService.checkEligibility(c1, new BigDecimal("1000.00"));
        assertTrue(elig1.eligible());
        assertEquals(new BigDecimal("100.00"), elig1.estimatedDiscount());

        welcomeOfferService.recordRedemption(c1, null, new BigDecimal("100.00"), null);

        // Same customer cannot redeem twice
        assertFalse(welcomeOfferService.checkEligibility(c1, new BigDecimal("1000.00")).eligible());

        // Alias email / same phone blocked by anti-abuse normalization
        Customer c2 = customerRepository.save(new Customer(null, "firstuser+2@gmail.com", "9876500001", "Asha", "Clone", false));
        assertFalse(welcomeOfferService.checkEligibility(c2, new BigDecimal("1000.00")).eligible());
    }

    @Test
    void testWhatsAppConsentAndPetNotificationSegmentation() {
        Customer cust = customerRepository.save(new Customer(null, "bruno.owner@example.com", "9876511111", "Rahul", "Menon", false));
        petProfileRepository.save(new PetProfile(cust, "Bruno", "Dog", "Labrador", null, "Male", null, "Adult", "Grain-free kibble", null));

        // Initially no consent -> campaign sends 0
        MarketingCampaign cBefore = marketingService.sendTargetedCampaign(
                new MarketingService.SendCampaignRequest("Bruno Offer", "WHATSAPP", "Dog", "dog-food", "{{petName}}'s favourite food is discounted!"),
                "admin@novapetzlife.com"
        );
        assertEquals(0, cBefore.getTargetCount());

        // Customer opts in to WhatsApp & registers push subscription
        CustomerMarketingConsent consent = marketingService.updateConsent(
                cust,
                new MarketingService.ConsentUpdateRequest(true, "9876511111", true, "PET_PROFILE"),
                "127.0.0.1"
        );
        assertTrue(consent.getWhatsappOptIn());
        assertNotNull(consent.getWhatsappConsentedAt());

        marketingService.registerPushSubscription(cust, new MarketingService.PushSubscribeRequest(
                "https://fcm.googleapis.com/fcm/send/test-endpoint-123", "p256dh", "auth", "TestBrowser"
        ));

        MarketingCampaign cAfter = marketingService.sendTargetedCampaign(
                new MarketingService.SendCampaignRequest("Bruno Offer", "BOTH", "Dog", "dog-food", "{{petName}}'s favourite food is available with a special discount today!"),
                "admin@novapetzlife.com"
        );
        assertEquals(1, cAfter.getTargetCount());
        assertTrue(cAfter.getSentCount() >= 2);

        // Withdraw WhatsApp consent
        CustomerMarketingConsent withdrawn = marketingService.withdrawWhatsAppConsent(cust);
        assertFalse(withdrawn.getWhatsappOptIn());
        assertNotNull(withdrawn.getWhatsappWithdrawnAt());

        // Deactivate push & cleanup
        marketingService.deactivatePushSubscription(cust, "https://fcm.googleapis.com/fcm/send/test-endpoint-123");
        long cleaned = marketingService.cleanupExpiredSubscriptions();
        assertTrue(cleaned >= 1);
    }

    @Test
    void testStrictConsentIndependenceBetweenWhatsAppAndPush() {
        Customer custA = customerRepository.save(new Customer(null, "wa.only@example.com", "9876522222", "Meera", "K", false));
        CustomerMarketingConsent waOnly = marketingService.updateConsent(
                custA,
                new MarketingService.ConsentUpdateRequest(true, "9876522222", null, "CHECKOUT"),
                "127.0.0.1"
        );
        assertTrue(waOnly.getWhatsappOptIn());
        assertFalse(waOnly.getPushOptIn(), "WhatsApp opt-in must NEVER auto-enable browser push");

        Customer custB = customerRepository.save(new Customer(null, "push.only@example.com", "9876533333", "Kiran", "S", false));
        marketingService.registerPushSubscription(custB, new MarketingService.PushSubscribeRequest(
                "https://fcm.googleapis.com/fcm/send/push-only-endpoint", "k1", "a1", "Chrome"
        ));
        CustomerMarketingConsent pushOnly = marketingService.getOrDefaultConsent(custB.getId());
        assertTrue(pushOnly.getPushOptIn());
        assertFalse(pushOnly.getWhatsappOptIn(), "Browser push permission must NEVER auto-enable WhatsApp marketing");

        CustomerMarketingConsent disabled = marketingService.disablePushNotifications(custB);
        assertFalse(disabled.getPushOptIn());
        assertFalse(disabled.getWhatsappOptIn());
    }

    @Test
    void testEndToEndCheckoutWithQuantityWelcomeAndCodFeeAndSingleUseEnforcement() {
        welcomeOfferService.updateConfig(new WelcomeOfferService.WelcomeOfferUpdateRequest(
                true, "DIRECT_PERCENTAGE", new BigDecimal("10.00"), "WELCOME10",
                new BigDecimal("100.00"), new BigDecimal("500.00"),
                "Welcome!", "10% off first order", null, null
        ));
        quantityDiscountService.createRule(new QuantityDiscountService.QuantityDiscountRequest(
                "E2E Bundle 3+", null, 3, "PERCENTAGE", new BigDecimal("20.00"),
                BigDecimal.ZERO, null, null, null, null, null, false, true, 10, null, null
        ));
        paymentPricingService.updateConfig(new PaymentPricingService.PaymentPricingUpdateRequest(
                true, "FIXED", new BigDecimal("45.00"), new BigDecimal("2.00"),
                BigDecimal.ZERO, new BigDecimal("150.00"), null, "COD Handling Fee"
        ));

        Product product = productRepository.findAll().stream()
                .filter(p -> Boolean.TRUE.equals(p.getIsActive()) && !Boolean.TRUE.equals(p.getIsArchived()))
                .findFirst().orElseThrow();
        Inventory inv = inventoryRepository.findByProductIdAndVariantIsNull(product.getId()).orElseGet(() ->
                inventoryRepository.save(new Inventory(product, null, 50, 5))
        );
        inv.setAvailableStock(50);
        inv.setReservedStock(0);
        inventoryRepository.save(inv);

        Customer cust = customerRepository.save(new Customer(null, "e2e.buyer@example.com", "9876544444", "Diya", "Raj", false));
        AddressCreateRequest addr = new AddressCreateRequest(
                "Diya Raj", "9876544444", "Kuravankonam", null, null,
                "Thiruvananthapuram", "Kerala", "695003",
                new BigDecimal("8.5284"), new BigDecimal("76.9532"), true
        );

        // Order 1: 3 units via COD -> gets 20% qty discount + 10% welcome discount + ₹45 COD fee
        var cart1 = cartService.addItem(cust, null, new AddToCartRequest(product.getId(), null, 3, null));
        var order1 = orderService.checkout(cust, new CheckoutRequest(
                cart1.id(), null, null, null, null, null, null, addr,
                8.5284, 76.9532, "Morning", "COD", null, "E2E test 1"
        ));
        assertTrue(order1.quantityDiscountAmount().compareTo(BigDecimal.ZERO) > 0);
        assertTrue(order1.welcomeDiscountAmount().compareTo(BigDecimal.ZERO) > 0);
        assertEquals(new BigDecimal("45.00"), order1.codFee());
        assertTrue(welcomeOfferRedemptionRepository.existsByCustomerId(cust.getId()));

        // Order 2: Same customer via RAZORPAY (UPI) -> welcome discount must be 0.00 and COD fee 0.00
        var cart2 = cartService.addItem(cust, null, new AddToCartRequest(product.getId(), null, 3, null));
        var order2 = orderService.checkout(cust, new CheckoutRequest(
                cart2.id(), null, null, null, null, null, null, addr,
                8.5284, 76.9532, "Morning", "RAZORPAY", null, "E2E test 2"
        ));
        assertEquals(0, BigDecimal.ZERO.compareTo(order2.welcomeDiscountAmount()));
        assertEquals(0, BigDecimal.ZERO.compareTo(order2.codFee()));
        assertTrue(order2.quantityDiscountAmount().compareTo(BigDecimal.ZERO) > 0);
    }

    @Test
    void testDailyOfferCouponCategoryAndMinPurchaseAtCheckout() {
        Product product = productRepository.findAll().stream()
                .filter(p -> Boolean.TRUE.equals(p.getIsActive())
                        && !Boolean.TRUE.equals(p.getIsArchived())
                        && p.getCategory() != null
                        && p.getCategory().getSlug() != null)
                .findFirst().orElseThrow();

        String catSlug = product.getCategory().getSlug();
        Inventory inv = inventoryRepository.findByProductIdAndVariantIsNull(product.getId()).orElseGet(() ->
                inventoryRepository.save(new Inventory(product, null, 30, 5))
        );
        inv.setAvailableStock(30);
        inv.setReservedStock(0);
        inventoryRepository.save(inv);

        dailyOfferService.createOffer(new DailyOfferService.DailyOfferRequest(
                "Category Daily Deal", "10% off on " + catSlug, "Offer of the Day",
                "DAILYCAT10", "PERCENTAGE", new BigDecimal("10.00"),
                new BigDecimal("100.00"), new BigDecimal("300.00"), catSlug,
                true, null, null, true
        ));

        Customer cust = customerRepository.save(new Customer(null, "daily.buyer@example.com", "9876599999", "Neha", "R", false));
        AddressCreateRequest addr = new AddressCreateRequest(
                "Neha R", "9876599999", "Kuravankonam", null, null,
                "Thiruvananthapuram", "Kerala", "695003",
                new BigDecimal("8.5284"), new BigDecimal("76.9532"), true
        );

        var cart = cartService.addItem(cust, null, new AddToCartRequest(product.getId(), null, 1, null));
        var order = orderService.checkout(cust, new CheckoutRequest(
                cart.id(), null, null, null, null, null, null, addr,
                8.5284, 76.9532, "Morning", "RAZORPAY", "DAILYCAT10", "Daily offer test"
        ));
        assertTrue(order.discountAmount().compareTo(BigDecimal.ZERO) > 0);
    }
}
