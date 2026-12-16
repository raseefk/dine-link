package com.dinelink.repository;

import com.dinelink.entity.TenantOrderEntity;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TenantOrderRepository extends JpaRepository<TenantOrderEntity, String> {

  Optional<TenantOrderEntity> findByIdAndTenantSlug(String id, String tenantSlug);

  List<TenantOrderEntity> findByTenantSlugAndTableIdAndPaymentStatusNot(
      String tenantSlug, String tableId, String paymentStatus);

  void deleteByTenantSlug(String tenantSlug);
}
