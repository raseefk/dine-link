package com.dinelink.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "system_admin_config")
public class SystemAdminConfigEntity {

  @Id
  @Column(name = "id", nullable = false)
  private short id = 1;

  @Column(name = "username", length = 64, nullable = false)
  private String username = "sysadmin";

  @Column(name = "passcode_hash", length = 120, nullable = false)
  private String passcodeHash;

  @Column(name = "created_at", nullable = false)
  private long createdAt;

  @Column(name = "updated_at", nullable = false)
  private long updatedAt;

  public short getId() {
    return id;
  }

  public void setId(short id) {
    this.id = id;
  }

  public String getUsername() {
    return username;
  }

  public void setUsername(String username) {
    this.username = username;
  }

  public String getPasscodeHash() {
    return passcodeHash;
  }

  public void setPasscodeHash(String passcodeHash) {
    this.passcodeHash = passcodeHash;
  }

  public long getCreatedAt() {
    return createdAt;
  }

  public void setCreatedAt(long createdAt) {
    this.createdAt = createdAt;
  }

  public long getUpdatedAt() {
    return updatedAt;
  }

  public void setUpdatedAt(long updatedAt) {
    this.updatedAt = updatedAt;
  }
}
