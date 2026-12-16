package com.dinelink.repository;

import com.dinelink.entity.StaffUserEntity;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface StaffUserRepository extends JpaRepository<StaffUserEntity, String> {

  Optional<StaffUserEntity> findByUsernameIgnoreCase(String username);

  boolean existsByUsernameIgnoreCase(String username);

  Optional<StaffUserEntity> findByEmailIgnoreCase(String email);

  boolean existsByEmailIgnoreCase(String email);

  List<StaffUserEntity> findByTenantSlugOrderByCreatedAtAsc(String tenantSlug);

  long countByTenantSlug(String tenantSlug);

  void deleteByTenantSlug(String tenantSlug);
}
