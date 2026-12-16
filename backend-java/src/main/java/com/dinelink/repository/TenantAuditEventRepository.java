package com.dinelink.repository;

import com.dinelink.entity.TenantAuditEventEntity;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TenantAuditEventRepository extends JpaRepository<TenantAuditEventEntity, Long> {

  void deleteByTenantSlug(String tenantSlug);
}
