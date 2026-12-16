package com.dinelink.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "system_admin_sessions")
public class SystemAdminSessionEntity {

  @Id
  @Column(name = "token_hash", length = 64, nullable = false)
  private String tokenHash;

  @Column(name = "username", length = 64, nullable = false)
  private String username = "sysadmin";

  @Column(name = "expires_at", nullable = false)
  private long expiresAt;

  @Column(name = "created_at", nullable = false)
  private long createdAt;

  public String getTokenHash() {
    return tokenHash;
  }

  public void setTokenHash(String tokenHash) {
    this.tokenHash = tokenHash;
  }

  public String getUsername() {
    return username;
  }

  public void setUsername(String username) {
    this.username = username;
  }

  public long getExpiresAt() {
    return expiresAt;
  }

  public void setExpiresAt(long expiresAt) {
    this.expiresAt = expiresAt;
  }

  public long getCreatedAt() {
    return createdAt;
  }

  public void setCreatedAt(long createdAt) {
    this.createdAt = createdAt;
  }
}
