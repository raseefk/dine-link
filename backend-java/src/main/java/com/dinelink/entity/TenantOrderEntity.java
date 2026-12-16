package com.dinelink.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.List;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "tenant_orders")
public class TenantOrderEntity {

  @Id
  @Column(name = "id", length = 80, nullable = false)
  private String id;

  @Column(name = "tenant_slug", length = 64, nullable = false)
  private String tenantSlug;

  @Column(name = "ticket_number", length = 32, nullable = false)
  private String ticketNumber;

  @Column(name = "zone_id", length = 64, nullable = false)
  private String zoneId;

  @Column(name = "table_id", length = 64, nullable = false)
  private String tableId;

  @Column(name = "table_code", length = 32, nullable = false)
  private String tableCode;

  @Column(name = "stage", length = 32, nullable = false)
  private String stage;

  @Column(name = "payment_status", length = 32, nullable = false)
  private String paymentStatus;

  @Column(name = "payment_method", length = 32)
  private String paymentMethod;

  @Column(name = "total_amount", nullable = false)
  private int totalAmount;

  @JdbcTypeCode(SqlTypes.JSON)
  @Column(name = "items_json", columnDefinition = "jsonb", nullable = false)
  private List<Object> itemsJson;

  @Column(name = "created_at", nullable = false)
  private long createdAt;

  public String getId() {
    return id;
  }

  public void setId(String id) {
    this.id = id;
  }

  public String getTenantSlug() {
    return tenantSlug;
  }

  public void setTenantSlug(String tenantSlug) {
    this.tenantSlug = tenantSlug;
  }

  public String getTicketNumber() {
    return ticketNumber;
  }

  public void setTicketNumber(String ticketNumber) {
    this.ticketNumber = ticketNumber;
  }

  public String getZoneId() {
    return zoneId;
  }

  public void setZoneId(String zoneId) {
    this.zoneId = zoneId;
  }

  public String getTableId() {
    return tableId;
  }

  public void setTableId(String tableId) {
    this.tableId = tableId;
  }

  public String getTableCode() {
    return tableCode;
  }

  public void setTableCode(String tableCode) {
    this.tableCode = tableCode;
  }

  public String getStage() {
    return stage;
  }

  public void setStage(String stage) {
    this.stage = stage;
  }

  public String getPaymentStatus() {
    return paymentStatus;
  }

  public void setPaymentStatus(String paymentStatus) {
    this.paymentStatus = paymentStatus;
  }

  public String getPaymentMethod() {
    return paymentMethod;
  }

  public void setPaymentMethod(String paymentMethod) {
    this.paymentMethod = paymentMethod;
  }

  public int getTotalAmount() {
    return totalAmount;
  }

  public void setTotalAmount(int totalAmount) {
    this.totalAmount = totalAmount;
  }

  public List<Object> getItemsJson() {
    return itemsJson;
  }

  public void setItemsJson(List<Object> itemsJson) {
    this.itemsJson = itemsJson;
  }

  public long getCreatedAt() {
    return createdAt;
  }

  public void setCreatedAt(long createdAt) {
    this.createdAt = createdAt;
  }
}
