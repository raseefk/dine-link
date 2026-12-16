package com.dinelink.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.Map;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "tenants")
public class TenantEntity {

  @Id
  @Column(name = "slug", length = 64, nullable = false)
  private String slug;

  @Column(name = "name", length = 120, nullable = false)
  private String name;

  @Column(name = "tagline", length = 255)
  private String tagline;

  @Column(name = "currency_symbol", length = 8, nullable = false)
  private String currencySymbol = "₹";

  @Column(name = "passcode_hash", length = 120)
  private String passcodeHash;

  @JdbcTypeCode(SqlTypes.JSON)
  @Column(name = "state_json", columnDefinition = "jsonb", nullable = false)
  private Map<String, Object> stateJson;

  @Column(name = "owner_name", length = 120, nullable = false)
  private String ownerName = "";

  @Column(name = "owner_email", length = 160, nullable = false)
  private String ownerEmail = "";

  @Column(name = "owner_phone", length = 48, nullable = false)
  private String ownerPhone = "";

  @Column(name = "city", length = 80, nullable = false)
  private String city = "";

  @Column(name = "country", length = 80, nullable = false)
  private String country = "";

  @Column(name = "address", length = 255, nullable = false)
  private String address = "";

  @Column(name = "tax_id", length = 80, nullable = false)
  private String taxId = "";

  @Column(name = "plan", length = 24, nullable = false)
  private String plan = "trial";

  @Column(name = "billing_cycle", length = 24, nullable = false)
  private String billingCycle = "monthly";

  @Column(name = "status", length = 24, nullable = false)
  private String status = "active";

  @Column(name = "expires_at")
  private Long expiresAt;

  @Column(name = "max_zones", nullable = false)
  private int maxZones = 4;

  @Column(name = "max_tables", nullable = false)
  private int maxTables = 40;

  @Column(name = "notes", length = 600, nullable = false)
  private String notes = "";

  @Column(name = "suspended_reason", length = 255, nullable = false)
  private String suspendedReason = "";

  @Column(name = "suspended_at")
  private Long suspendedAt;

  @Column(name = "created_at", nullable = false)
  private long createdAt;

  @Column(name = "updated_at", nullable = false)
  private long updatedAt;

  public String computeEffectiveStatus() {
    if ("suspended".equalsIgnoreCase(this.status)) {
      return "suspended";
    }
    if (this.expiresAt != null && this.expiresAt > 0 && System.currentTimeMillis() > this.expiresAt) {
      return "expired";
    }
    return "active";
  }

  public String getSlug() {
    return slug;
  }

  public void setSlug(String slug) {
    this.slug = slug;
  }

  public String getName() {
    return name;
  }

  public void setName(String name) {
    this.name = name;
  }

  public String getTagline() {
    return tagline;
  }

  public void setTagline(String tagline) {
    this.tagline = tagline;
  }

  public String getCurrencySymbol() {
    return currencySymbol;
  }

  public void setCurrencySymbol(String currencySymbol) {
    this.currencySymbol = currencySymbol;
  }

  public String getPasscodeHash() {
    return passcodeHash;
  }

  public void setPasscodeHash(String passcodeHash) {
    this.passcodeHash = passcodeHash;
  }

  public Map<String, Object> getStateJson() {
    return stateJson;
  }

  public void setStateJson(Map<String, Object> stateJson) {
    this.stateJson = stateJson;
  }

  public String getOwnerName() {
    return ownerName;
  }

  public void setOwnerName(String ownerName) {
    this.ownerName = ownerName;
  }

  public String getOwnerEmail() {
    return ownerEmail;
  }

  public void setOwnerEmail(String ownerEmail) {
    this.ownerEmail = ownerEmail;
  }

  public String getOwnerPhone() {
    return ownerPhone;
  }

  public void setOwnerPhone(String ownerPhone) {
    this.ownerPhone = ownerPhone;
  }

  public String getCity() {
    return city;
  }

  public void setCity(String city) {
    this.city = city;
  }

  public String getCountry() {
    return country;
  }

  public void setCountry(String country) {
    this.country = country;
  }

  public String getAddress() {
    return address;
  }

  public void setAddress(String address) {
    this.address = address;
  }

  public String getTaxId() {
    return taxId;
  }

  public void setTaxId(String taxId) {
    this.taxId = taxId;
  }

  public String getPlan() {
    return plan;
  }

  public void setPlan(String plan) {
    this.plan = plan;
  }

  public String getBillingCycle() {
    return billingCycle;
  }

  public void setBillingCycle(String billingCycle) {
    this.billingCycle = billingCycle;
  }

  public String getStatus() {
    return status;
  }

  public void setStatus(String status) {
    this.status = status;
  }

  public Long getExpiresAt() {
    return expiresAt;
  }

  public void setExpiresAt(Long expiresAt) {
    this.expiresAt = expiresAt;
  }

  public int getMaxZones() {
    return maxZones;
  }

  public void setMaxZones(int maxZones) {
    this.maxZones = maxZones;
  }

  public int getMaxTables() {
    return maxTables;
  }

  public void setMaxTables(int maxTables) {
    this.maxTables = maxTables;
  }

  public String getNotes() {
    return notes;
  }

  public void setNotes(String notes) {
    this.notes = notes;
  }

  public String getSuspendedReason() {
    return suspendedReason;
  }

  public void setSuspendedReason(String suspendedReason) {
    this.suspendedReason = suspendedReason;
  }

  public Long getSuspendedAt() {
    return suspendedAt;
  }

  public void setSuspendedAt(Long suspendedAt) {
    this.suspendedAt = suspendedAt;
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
