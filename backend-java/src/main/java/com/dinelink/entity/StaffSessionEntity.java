package com.dinelink.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "staff_sessions")
public class StaffSessionEntity {

  @Id
  @Column(name = "token_hash", length = 64, nullable = false)
  private String tokenHash;

  @Column(name = "tenant_slug", length = 64, nullable = false)
  private String tenantSlug;

  @Column(name = "expires_at", nullable = false)
  private long expiresAt;

  @Column(name = "created_at", nullable = false)
  private long createdAt;

  @Column(name = "user_id", length = 64)
  private String userId;

  @Column(name = "user_username", length = 64)
  private String userUsername;

  @Column(name = "user_email", length = 160)
  private String userEmail;

  @Column(name = "user_name", length = 120)
  private String userName;

  @Column(name = "user_role", length = 24)
  private String userRole;

  public String getTokenHash() {
    return tokenHash;
  }

  public void setTokenHash(String tokenHash) {
    this.tokenHash = tokenHash;
  }

  public String getTenantSlug() {
    return tenantSlug;
  }

  public void setTenantSlug(String tenantSlug) {
    this.tenantSlug = tenantSlug;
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

  public String getUserId() {
    return userId;
  }

  public void setUserId(String userId) {
    this.userId = userId;
  }

  public String getUserUsername() {
    return userUsername;
  }

  public void setUserUsername(String userUsername) {
    this.userUsername = userUsername;
  }

  public String getUserEmail() {
    return userEmail;
  }

  public void setUserEmail(String userEmail) {
    this.userEmail = userEmail;
  }

  public String getUserName() {
    return userName;
  }

  public void setUserName(String userName) {
    this.userName = userName;
  }

  public String getUserRole() {
    return userRole;
  }

  public void setUserRole(String userRole) {
    this.userRole = userRole;
  }
}
