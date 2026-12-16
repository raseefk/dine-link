package com.dinelink.repository;

import com.dinelink.entity.StaffSessionEntity;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface StaffSessionRepository extends JpaRepository<StaffSessionEntity, String> {

  Optional<StaffSessionEntity> findByTokenHashAndTenantSlug(String tokenHash, String tenantSlug);

  void deleteByTenantSlug(String tenantSlug);

  void deleteByUserId(String userId);

  @Modifying
  @Query("delete from StaffSessionEntity s where s.expiresAt < :now")
  int deleteExpired(@Param("now") long now);
}
