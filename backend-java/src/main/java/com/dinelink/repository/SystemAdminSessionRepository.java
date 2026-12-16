package com.dinelink.repository;

import com.dinelink.entity.SystemAdminSessionEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SystemAdminSessionRepository
    extends JpaRepository<SystemAdminSessionEntity, String> {

  @Modifying
  @Query("delete from SystemAdminSessionEntity s where s.expiresAt < :now")
  int deleteExpired(@Param("now") long now);
}
