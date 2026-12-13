package com.novapetzlife.category;

import com.novapetzlife.brand.Brand;
import com.novapetzlife.brand.BrandRepository;
import com.novapetzlife.product.Product;
import com.novapetzlife.product.ProductRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.util.UUID;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CategoryDeletionIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private CategoryRepository categoryRepository;

    @Autowired
    private ProductRepository productRepository;

    @Autowired
    private BrandRepository brandRepository;

    @Test
    @WithMockUser(username = "superadmin", authorities = {"ROLE_SUPER_ADMIN"})
    @DisplayName("Unused category can be deleted and child subcategories are detached safely")
    void testDeleteUnusedCategoryDetachesSubcategories() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 6);
        Category parent = categoryRepository.save(new Category("Parent " + suffix, "parent-" + suffix, "Parent desc", null, 1));
        Category child = categoryRepository.save(new Category("Child " + suffix, "child-" + suffix, "Child desc", parent, 2));

        mockMvc.perform(delete("/api/v1/admin/categories/" + parent.getId())
                        .accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        assertFalse(categoryRepository.existsById(parent.getId()), "Deleted parent category must no longer exist");
        Category refreshedChild = categoryRepository.findById(child.getId()).orElseThrow();
        assertNull(refreshedChild.getParent(), "Child subcategory must be preserved and detached as top-level");
    }

    @Test
    @WithMockUser(username = "superadmin", authorities = {"ROLE_SUPER_ADMIN"})
    @DisplayName("Category with assigned products cannot be deleted and returns 400 with clear message")
    void testDeleteCategoryWithProductsRejected() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 6);
        Category category = categoryRepository.save(new Category("Used Cat " + suffix, "used-cat-" + suffix, "Used desc", null, 1));
        Brand brand = brandRepository.save(new Brand("Brand " + suffix, "brand-" + suffix, "Brand desc"));

        Product product = new Product(
                brand, category, "Test Product " + suffix, "test-prod-" + suffix, "SKU-" + suffix,
                new BigDecimal("199.00"), new BigDecimal("149.00")
        );
        productRepository.save(product);

        mockMvc.perform(delete("/api/v1/admin/categories/" + category.getId())
                        .accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.message", containsString("product(s) are assigned to it")));

        assertTrue(categoryRepository.existsById(category.getId()), "Category with products must remain intact");
    }
}
