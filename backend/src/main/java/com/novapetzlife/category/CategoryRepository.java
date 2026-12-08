package com.novapetzlife.category;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface CategoryRepository extends JpaRepository<Category, Long> {
    Optional<Category> findBySlug(String slug);
    boolean existsBySlug(String slug);
    List<Category> findByParentIsNullAndIsActiveTrueOrderByDisplayOrderAsc();
    List<Category> findByParentIdAndIsActiveTrueOrderByDisplayOrderAsc(Long parentId);
    List<Category> findByIsActiveTrueOrderByDisplayOrderAsc();

    @Query("""
        SELECT DISTINCT c FROM Category c
        WHERE c.isActive = true
        AND (
            EXISTS (SELECT 1 FROM Product p WHERE p.category = c AND p.isActive = true AND (p.isArchived = false OR p.isArchived IS NULL))
            OR EXISTS (SELECT 1 FROM Product p WHERE p.category.parent = c AND p.isActive = true AND (p.isArchived = false OR p.isArchived IS NULL))
        )
        ORDER BY c.displayOrder ASC
    """)
    List<Category> findActiveCategoriesWithProducts();
}
