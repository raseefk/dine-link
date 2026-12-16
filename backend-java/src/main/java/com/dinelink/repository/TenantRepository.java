package com.dinelink.repository;

import com.dinelink.entity.TenantEntity;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TenantRepository extends JpaRepository<TenantEntity, String> {

  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("select t from TenantEntity t where t.slug = :slug")
  Optional<TenantEntity> findBySlugForUpdate(@Param("slug") String slug);

  List<TenantEntity> findAllByOrderByCreatedAtAsc();
}
