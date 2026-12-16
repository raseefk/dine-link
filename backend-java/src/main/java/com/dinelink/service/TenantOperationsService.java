package com.dinelink.service;

import com.dinelink.entity.TenantAuditEventEntity;
import com.dinelink.entity.TenantEntity;
import com.dinelink.entity.TenantOrderEntity;
import com.dinelink.repository.TenantAuditEventRepository;
import com.dinelink.repository.TenantOrderRepository;
import com.dinelink.repository.TenantRepository;
import com.dinelink.security.TenantAuthService;
import com.dinelink.security.UrlValidationService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Instant;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

@Service
public class TenantOperationsService {

  private static final TypeReference<List<Object>> LIST_TYPE = new TypeReference<>() {};
  private static final TypeReference<Map<String, Object>> MAP_TYPE = new TypeReference<>() {};
  private static final String DEFAULT_DISH_IMAGE =
      "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=900&auto=format&fit=crop&q=80";

  private final TenantRepository tenantRepository;
  private final TenantOrderRepository orderRepository;
  private final TenantAuditEventRepository auditRepository;
  private final SeedDataService seedDataService;
  private final PricingService pricingService;
  private final SseHubService sseHubService;
  private final UrlValidationService urlValidation;
  private final ObjectMapper objectMapper;

  public TenantOperationsService(
      TenantRepository tenantRepository,
      TenantOrderRepository orderRepository,
      TenantAuditEventRepository auditRepository,
      SeedDataService seedDataService,
      PricingService pricingService,
      SseHubService sseHubService,
      UrlValidationService urlValidation,
      ObjectMapper objectMapper) {
    this.tenantRepository = tenantRepository;
    this.orderRepository = orderRepository;
    this.auditRepository = auditRepository;
    this.seedDataService = seedDataService;
    this.pricingService = pricingService;
    this.sseHubService = sseHubService;
    this.urlValidation = urlValidation;
    this.objectMapper = objectMapper;
  }

  @Transactional(readOnly = true)
  public ObjectNode getStateSnapshot(String tenantSlug, boolean isStaff) {
    return getStateSnapshot(tenantSlug, isStaff, null);
  }

  @Transactional(readOnly = true)
  public ObjectNode getStateSnapshot(String tenantSlug, boolean isStaff, String qrTableId) {
    TenantEntity tenant =
        tenantRepository
            .findById(tenantSlug)
            .orElseThrow(
                () ->
                    new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Restaurant \"" + tenantSlug + "\" not found."));
    ObjectNode full = seedDataService.toObjectNode(tenant.getStateJson());
    return isStaff ? full : seedDataService.sanitizePublicState(full, qrTableId);
  }

  @Transactional
  public ObjectNode resetTenantState(String tenantSlug) {
    TenantEntity tenant = lockTenant(tenantSlug);
    long createdAt = tenant.getCreatedAt();
    ObjectNode fresh =
        TenantAuthService.DEFAULT_TENANT_SLUG.equals(tenantSlug)
            ? seedDataService.createDefaultCafeNookState(createdAt)
            : seedDataService.createTenantStarterState(
                tenant.getName(), tenant.getSlug(), tenant.getCurrencySymbol(), createdAt);
    orderRepository.deleteByTenantSlug(tenantSlug);
    auditRepository.deleteByTenantSlug(tenantSlug);
    saveAndScheduleBroadcast(tenant, fresh);
    return fresh;
  }

  // ==================== PINGS & TABLE SETTLEMENT ====================

  @Transactional
  public ObjectNode createPing(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());

    ObjectNode zone = resolveZone(state, body.path("zoneId").asText("dining"));
    ObjectNode table = resolveTable(zone, body.path("tableId").asText(""));
    String actionLabel = body.path("actionLabel").asText("Service Request").trim();
    if (actionLabel.isEmpty()) actionLabel = "Service Request";

    String locLabel = pricingService.getTableLocationLabel(zone, table);
    String detailText = body.path("detailText").asText("").trim();
    if (detailText.isEmpty()) {
      String roomNum = table.path("roomNumber").asText("");
      detailText = !roomNum.isEmpty() ? ("Room " + roomNum + " • " + locLabel) : locLabel;
    }
    String priority = body.path("priority").asText("");
    if (!"high".equals(priority) && !"normal".equals(priority)) {
      priority = actionLabel.toLowerCase(Locale.ROOT).contains("bill") ? "high" : "normal";
    }

    long now = System.currentTimeMillis();
    ObjectNode newPing = objectMapper.createObjectNode();
    newPing.put("id", "ping-" + now + "-" + shortUid());
    newPing.put("zoneId", zone.path("id").asText("dining"));
    newPing.put("tableId", table.path("id").asText("t1"));
    newPing.put("tableCode", table.path("code").asText("T1"));
    newPing.put("tableLabel", table.path("name").asText("Table") + " • " + locLabel);
    newPing.put("actionLabel", actionLabel);
    newPing.put("detailText", detailText);
    newPing.put("priority", priority);
    newPing.put("createdAt", now);

    ensureArray(state, "pings").insert(0, newPing);

    ObjectNode payload = objectMapper.createObjectNode();
    payload.put("event", "table.service_ping");
    payload.put("venue_id", zone.path("venueSlug").asText("venue").replace('-', '_'));
    payload.put(
        "zone", "cabana".equals(zone.path("id").asText("")) ? "poolside_cabana" : "cafe_dining");
    payload.put("table_id", table.path("id").asText(""));
    payload.put("action_label", actionLabel);
    if (!table.path("roomNumber").asText("").isEmpty()) {
      payload.put("room_charge", table.path("roomNumber").asText());
    }
    payload.put("kot_route", zone.path("kotTarget").asText("Kitchen"));
    payload.put("timestamp", Instant.now().toString());
    pushWebhookEvent(
        tenantSlug,
        state,
        table.path("code").asText("T1") + " • " + actionLabel,
        payload,
        "outbound");

    saveAndScheduleBroadcast(tenant, state);
    return newPing;
  }

  @Transactional
  public ObjectNode resolvePing(String tenantSlug, String pingId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ArrayNode pings = ensureArray(state, "pings");

    int idx = findIndexById(pings, pingId);
    if (idx < 0) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Ping not found");
    }

    ObjectNode ping = (ObjectNode) pings.remove(idx);
    long createdAt = ping.path("createdAt").asLong(System.currentTimeMillis());
    int responseSecs =
        (int) Math.max(4, Math.round((System.currentTimeMillis() - createdAt) / 1000.0));

    ObjectNode analytics = ensureObject(state, "analytics");
    int resolvedCount = analytics.path("resolvedCount").asInt(0) + 1;
    int totalResponse = analytics.path("totalResponseSeconds").asInt(0) + responseSecs;
    analytics.put("resolvedCount", resolvedCount);
    analytics.put("totalResponseSeconds", totalResponse);
    analytics.put("avgResponseSeconds", Math.round((float) totalResponse / resolvedCount));

    if (ping.path("actionLabel").asText("").toLowerCase(Locale.ROOT).contains("bill")) {
      String tableId = ping.path("tableId").asText("");
      String settledMethod = null;
      long now = System.currentTimeMillis();
      for (JsonNode node : ensureArray(state, "orders")) {
        if (!node.isObject()) continue;
        ObjectNode o = (ObjectNode) node;
        if (tableId.equals(o.path("tableId").asText(""))
            && !"paid".equals(o.path("paymentStatus").asText(""))) {
          o.put("paymentStatus", "paid");
          if (!"Served".equals(o.path("stage").asText(""))) {
            o.put("stage", "Served");
            o.put("servedAt", now);
          }
          if (!o.path("paymentMethod").asText("").isEmpty()) {
            settledMethod = o.path("paymentMethod").asText();
          }
          syncOrderRow(tenantSlug, o);
        }
      }
      rotateTableSession(state, tableId, settledMethod);
    }

    saveAndScheduleBroadcast(tenant, state);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("responseSecs", responseSecs);
    return res;
  }

  @Transactional
  public ObjectNode settleTable(String tenantSlug, String tableId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    String method = body != null ? body.path("paymentMethod").asText("Cash") : "Cash";
    if (method.isBlank()) method = "Cash";

    ObjectNode matchedZone = null;
    ObjectNode matchedTable = null;
    ObjectNode zones = ensureObject(state, "zones");
    Iterator<Map.Entry<String, JsonNode>> it = zones.fields();
    while (it.hasNext()) {
      ObjectNode z = (ObjectNode) it.next().getValue();
      for (JsonNode tb : z.path("tables")) {
        if (tb.isObject() && tableId.equals(tb.path("id").asText(""))) {
          matchedZone = z;
          matchedTable = (ObjectNode) tb;
          break;
        }
      }
      if (matchedTable != null) break;
    }

    int settledOrders = 0;
    int settledTotal = 0;
    long now = System.currentTimeMillis();
    for (JsonNode node : ensureArray(state, "orders")) {
      if (!node.isObject()) continue;
      ObjectNode o = (ObjectNode) node;
      if (tableId.equals(o.path("tableId").asText(""))
          && !"paid".equals(o.path("paymentStatus").asText(""))) {
        o.put("paymentStatus", "paid");
        if (o.path("paymentMethod").asText("").isEmpty()) {
          o.put("paymentMethod", method);
        }
        if (!"Served".equals(o.path("stage").asText(""))) {
          o.put("stage", "Served");
          o.put("servedAt", now);
        }
        settledOrders++;
        settledTotal += o.path("totalAmount").asInt(0);
        syncOrderRow(tenantSlug, o);
      }
    }

    ArrayNode oldPings = ensureArray(state, "pings");
    ArrayNode remainingPings = objectMapper.createArrayNode();
    int clearedPings = 0;
    for (JsonNode p : oldPings) {
      if (tableId.equals(p.path("tableId").asText(""))) {
        clearedPings++;
      } else {
        remainingPings.add(p);
      }
    }
    state.set("pings", remainingPings);

    ObjectNode newSession = rotateTableSession(state, tableId, method);

    String tableCode = matchedTable != null ? matchedTable.path("code").asText(tableId) : tableId;
    ObjectNode payload = objectMapper.createObjectNode();
    payload.put("event", "table.settled_and_cleared");
    payload.put(
        "venue_id",
        matchedZone != null ? matchedZone.path("venueSlug").asText("venue").replace('-', '_') : "venue");
    payload.put("zone", matchedZone != null ? matchedZone.path("id").asText("dining") : "dining");
    payload.put("table_id", tableId);
    payload.put("payment_method", method);
    payload.put("settled_orders", settledOrders);
    payload.put("settled_total", settledTotal);
    payload.put("cleared_pings", clearedPings);
    payload.put("next_session_id", newSession.path("sessionId").asText(""));
    payload.put("timestamp", Instant.now().toString());

    pushWebhookEvent(
        tenantSlug,
        state,
        tableCode + " • Settled at Counter (" + method + ") & Table Cleared",
        payload,
        "outbound");

    saveAndScheduleBroadcast(tenant, state);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("tableId", tableId);
    res.put("settledOrders", settledOrders);
    res.put("settledTotal", settledTotal);
    res.put("clearedPings", clearedPings);
    res.set("session", newSession);
    return res;
  }

  // ==================== ORDERS & BILL REQUESTS ====================

  @Transactional
  public ObjectNode createOrder(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());

    ObjectNode zone = resolveZone(state, body.path("zoneId").asText("dining"));
    ObjectNode table = resolveTable(zone, body.path("tableId").asText(""));

    PricingService.ValidatedOrderResult priced =
        pricingService.validateAndPriceItems(state, zone, body.get("items"));

    String cleanNote = body.path("note").asText("").trim();
    if (cleanNote.length() > 240) cleanNote = cleanNote.substring(0, 240);

    ObjectNode session = getOrCreateTableSession(state, table.path("id").asText("t1"));
    ArrayNode orders = ensureArray(state, "orders");
    int nextNum = 1043 + orders.size();
    long now = System.currentTimeMillis();

    ObjectNode ticket = objectMapper.createObjectNode();
    ticket.put("id", "ord-" + now + "-" + shortUid());
    ticket.put("ticketNumber", "#" + nextNum);
    ticket.put("zoneId", zone.path("id").asText("dining"));
    ticket.put("tableId", table.path("id").asText("t1"));
    ticket.put("tableCode", table.path("code").asText("T1"));
    ticket.put("sessionId", session.path("sessionId").asText(""));
    ticket.put("timestampLabel", pricingService.formatTimeNow());
    ticket.put("createdAt", now);
    ticket.put("stage", "New");
    ticket.put("kotTarget", zone.path("kotTarget").asText("Kitchen"));
    ticket.set("items", priced.items());
    if (!cleanNote.isEmpty()) {
      ticket.put("note", cleanNote);
    }
    if (priced.hasCombo()) {
      ticket.put("upsellTag", "★ Smart Combo Upsell");
    }
    ticket.put("totalAmount", priced.totalAmount());
    ticket.put("paymentStatus", "unpaid");

    orders.insert(0, ticket);
    syncOrderRow(tenantSlug, ticket);

    ArrayNode menuItems = ensureArray(state, "menuItems");
    ObjectNode analytics = ensureObject(state, "analytics");
    for (JsonNode oi : priced.items()) {
      int qty = oi.path("qty").asInt(1);
      String menuItemId = oi.path("menuItemId").asText("");
      if (!menuItemId.isEmpty()) {
        ObjectNode dish = findById(menuItems, menuItemId);
        if (dish != null) {
          dish.put("orderedToday", dish.path("orderedToday").asInt(0) + qty);
        }
      }
      if (oi.path("isCombo").asBoolean(false)) {
        int delta = ("dining".equals(zone.path("id").asText("")) ? 80 : 6) * qty;
        analytics.put("upsellLiftAmount", analytics.path("upsellLiftAmount").asInt(0) + delta);
      }
    }

    ArrayNode itemSummary = objectMapper.createArrayNode();
    for (JsonNode oi : priced.items()) {
      ObjectNode s = objectMapper.createObjectNode();
      s.put("name", oi.path("name").asText(""));
      s.put("qty", oi.path("qty").asInt(1));
      s.put("price", oi.path("price").asInt(0));
      itemSummary.add(s);
    }

    boolean zoneKotRouting = state.path("settings").path("zoneKotRouting").asBoolean(true);
    ObjectNode payload = objectMapper.createObjectNode();
    payload.put("event", "order.pending_verification");
    payload.put("venue_id", zone.path("venueSlug").asText("venue").replace('-', '_'));
    payload.put("zone", zone.path("id").asText("dining"));
    payload.put("table_id", table.path("id").asText(""));
    payload.put("ticket_number", ticket.path("ticketNumber").asText(""));
    payload.put(
        "kot_route", zoneKotRouting ? zone.path("kotTarget").asText("Kitchen") : "Main Counter");
    payload.set("items", itemSummary);
    payload.put("total", priced.totalAmount());
    payload.put("currency", zone.path("currencySymbol").asText("₹"));
    payload.put("timestamp", Instant.now().toString());

    pushWebhookEvent(
        tenantSlug,
        state,
        table.path("code").asText("T1")
            + " • Order "
            + ticket.path("ticketNumber").asText("")
            + " → Counter Verification",
        payload,
        "outbound");

    saveAndScheduleBroadcast(tenant, state);
    return ticket;
  }

  @Transactional
  public ObjectNode advanceOrder(String tenantSlug, String orderId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode order = findById(ensureArray(state, "orders"), orderId);
    if (order == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found");
    }

    ObjectNode zone = resolveZone(state, order.path("zoneId").asText("dining"));
    String stage = order.path("stage").asText("New");
    long now = System.currentTimeMillis();

    if ("New".equals(stage)) {
      order.put("stage", "Sent to Kitchen");
      order.put("verifiedAt", now);
      boolean zoneKotRouting = state.path("settings").path("zoneKotRouting").asBoolean(true);
      ObjectNode payload = objectMapper.createObjectNode();
      payload.put("event", "order.sent_to_kitchen");
      payload.put("venue_id", zone.path("venueSlug").asText("venue").replace('-', '_'));
      payload.put("zone", zone.path("id").asText("dining"));
      payload.put("table_id", order.path("tableId").asText(""));
      payload.put("ticket_number", order.path("ticketNumber").asText(""));
      payload.put(
          "kot_route",
          zoneKotRouting ? order.path("kotTarget").asText("Kitchen") : "Main Counter");
      payload.set("items", order.path("items").deepCopy());
      payload.put("total", order.path("totalAmount").asInt(0));
      payload.put("timestamp", Instant.now().toString());
      pushWebhookEvent(
          tenantSlug,
          state,
          order.path("tableCode").asText("")
              + " • Verified "
              + order.path("ticketNumber").asText("")
              + " → "
              + order.path("kotTarget").asText("Kitchen"),
          payload,
          "outbound");
    } else if ("Sent to Kitchen".equals(stage)) {
      order.put("stage", "Preparing");
      order.put("preparingAt", now);
      ObjectNode payload = objectMapper.createObjectNode();
      payload.put("event", "order.preparing");
      payload.put("venue_id", zone.path("venueSlug").asText("venue").replace('-', '_'));
      payload.put("zone", zone.path("id").asText("dining"));
      payload.put("table_id", order.path("tableId").asText(""));
      payload.put("ticket_number", order.path("ticketNumber").asText(""));
      payload.put("kot_route", order.path("kotTarget").asText("Kitchen"));
      payload.put("timestamp", Instant.now().toString());
      pushWebhookEvent(
          tenantSlug,
          state,
          order.path("tableCode").asText("")
              + " • "
              + order.path("ticketNumber").asText("")
              + " Preparing",
          payload,
          "outbound");
    } else if ("Preparing".equals(stage)) {
      order.put("stage", "Served");
      order.put("servedAt", now);
    }

    syncOrderRow(tenantSlug, order);
    saveAndScheduleBroadcast(tenant, state);
    return order;
  }

  @Transactional
  public ObjectNode requestBill(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());

    ObjectNode zone = resolveZone(state, body.path("zoneId").asText("dining"));
    ObjectNode table = resolveTable(zone, body.path("tableId").asText(""));
    String paymentMethod = body.path("paymentMethod").asText("Card / Tap");
    String voucherCode = body.path("voucherCode").asText("").trim();

    int discount = 0;
    String appliedCode = null;
    if (!voucherCode.isEmpty()) {
      for (JsonNode vNode : ensureArray(state, "vouchers")) {
        if (!vNode.isObject()) continue;
        ObjectNode v = (ObjectNode) vNode;
        if (v.path("code").asText("").equalsIgnoreCase(voucherCode)
            && "active".equals(v.path("status").asText(""))) {
          v.put("status", "redeemed");
          v.put("redeemedTable", table.path("code").asText("T1"));
          v.put("redeemedAt", pricingService.formatTimeNow());
          discount = v.path("discountAmount").asInt(0);
          appliedCode = v.path("code").asText();
          break;
        }
      }
    }

    String tableId = table.path("id").asText("t1");
    int subtotal = 0;
    for (JsonNode node : ensureArray(state, "orders")) {
      if (!node.isObject()) continue;
      ObjectNode o = (ObjectNode) node;
      if (tableId.equals(o.path("tableId").asText(""))
          && !"paid".equals(o.path("paymentStatus").asText(""))) {
        subtotal += o.path("totalAmount").asInt(0);
        o.put("paymentStatus", "bill_requested");
        o.put("paymentMethod", paymentMethod);
        if (appliedCode != null) {
          o.put("voucherCode", appliedCode);
          o.put("discountAmount", discount);
        }
        syncOrderRow(tenantSlug, o);
      }
    }
    int finalTotal = Math.max(0, subtotal - discount);

    String billLoc = pricingService.getTableLocationLabel(zone, table);
    long now = System.currentTimeMillis();
    ObjectNode billPing = objectMapper.createObjectNode();
    billPing.put("id", "ping-bill-" + now);
    billPing.put("zoneId", zone.path("id").asText("dining"));
    billPing.put("tableId", tableId);
    billPing.put("tableCode", table.path("code").asText("T1"));
    billPing.put("tableLabel", table.path("name").asText("Table") + " • " + billLoc);
    billPing.put("actionLabel", "Requesting Bill (" + paymentMethod + ")");
    billPing.put(
        "detailText",
        zone.path("currencySymbol").asText("₹")
            + finalTotal
            + (appliedCode != null ? " (Voucher " + appliedCode + ")" : "")
            + " • Google Review nudge queued");
    billPing.put("priority", "high");
    billPing.put("createdAt", now);
    ensureArray(state, "pings").insert(0, billPing);

    ObjectNode payload = objectMapper.createObjectNode();
    payload.put("event", "table.bill_requested");
    payload.put("venue_id", zone.path("venueSlug").asText("venue").replace('-', '_'));
    payload.put("zone", zone.path("id").asText("dining"));
    payload.put("table_id", tableId);
    payload.put("payment_method", paymentMethod);
    if ("Room Charge".equals(paymentMethod) && !table.path("roomNumber").asText("").isEmpty()) {
      payload.put("room_charge", table.path("roomNumber").asText());
    }
    if (appliedCode != null) {
      payload.put("voucher_redeemed", appliedCode);
      payload.put("discount", discount);
    }
    payload.put("amount_due", finalTotal);
    payload.put("timestamp", Instant.now().toString());
    pushWebhookEvent(
        tenantSlug,
        state,
        table.path("code").asText("T1") + " • Bill Requested (" + paymentMethod + ")",
        payload,
        "outbound");

    saveAndScheduleBroadcast(tenant, state);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("finalTotal", finalTotal);
    res.put("discount", discount);
    if (appliedCode != null) res.put("appliedCode", appliedCode);
    return res;
  }

  // ==================== MENU CRUD, STOCK, VOTES, SCHEDULE ====================

  @Transactional
  public ObjectNode updateStock(String tenantSlug, String itemId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode item = findById(ensureArray(state, "menuItems"), itemId);
    if (item == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Menu item not found");
    }

    String stockStatus = body.path("stockStatus").asText("in_stock");
    item.put("stockStatus", stockStatus);
    if (body.has("scarcityLabel") && body.get("scarcityLabel").isTextual()) {
      item.put("scarcityLabel", body.get("scarcityLabel").asText());
    } else if ("low_stock".equals(stockStatus) && item.path("scarcityLabel").asText("").isEmpty()) {
      item.put("scarcityLabel", "Only 3 left");
    }

    ObjectNode payload = objectMapper.createObjectNode();
    payload.put("event", "menu.stock_updated");
    payload.put("item_id", item.path("id").asText(""));
    payload.put("item_name", item.path("name").asText(""));
    payload.put("zone", item.path("zoneId").asText(""));
    payload.put("stock_status", stockStatus);
    payload.put("two_way_pos_sync", state.path("settings").path("twoWay86Sync").asBoolean(true));
    payload.put("timestamp", Instant.now().toString());
    pushWebhookEvent(
        tenantSlug,
        state,
        "2-Way Stock Sync • " + item.path("name").asText("") + " → " + stockStatus,
        payload,
        "outbound");

    saveAndScheduleBroadcast(tenant, state);
    return item;
  }

  @Transactional
  public ObjectNode voteMenuItem(String tenantSlug, String itemId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode item = findById(ensureArray(state, "menuItems"), itemId);
    if (item == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Menu item not found");
    }

    int r = Math.min(5, Math.max(1, body.path("rating").asInt(5)));
    double curRating = item.path("rating").asDouble(4.8);
    int curVotes = item.path("votesCount").asInt(0);
    double newRating = Math.round(((curRating * curVotes + r) / (curVotes + 1)) * 10.0) / 10.0;
    item.put("votesCount", curVotes + 1);
    item.put("rating", newRating);

    String comment = body.path("comment").asText("").trim();
    if (!comment.isEmpty()) {
      String author = body.path("author").asText("").trim();
      ObjectNode rev = objectMapper.createObjectNode();
      rev.put("id", "rev-" + System.currentTimeMillis());
      rev.put("author", author.isEmpty() ? "Table Guest" : author);
      rev.put("rating", r);
      rev.put("comment", comment);
      rev.put("createdAt", pricingService.formatTimeNow());
      ensureArray(item, "reviews").insert(0, rev);
    }

    saveAndScheduleBroadcast(tenant, state);
    return item;
  }

  @Transactional
  public ObjectNode createMenuItem(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());

    String cleanName = body.path("name").asText("").trim();
    if (cleanName.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Dish name is required");
    }

    ObjectNode zones = ensureObject(state, "zones");
    String reqZoneId = body.path("zoneId").asText("");
    String zoneId =
        (!reqZoneId.isEmpty() && zones.has(reqZoneId))
            ? reqZoneId
            : (zones.fieldNames().hasNext() ? zones.fieldNames().next() : "dining");

    ArrayNode cleanPortions = sanitizePortions(body.get("portions"));
    ArrayNode cleanGroups = sanitizeOptionGroups(body.get("optionGroups"));

    int price = Math.max(1, body.path("price").asInt(100));
    if (!cleanPortions.isEmpty()) {
      for (JsonNode p : cleanPortions) {
        if (p.path("isDefault").asBoolean(false)) {
          price = Math.max(1, p.path("price").asInt(price));
          break;
        }
      }
    }

    String slugBase = urlValidation.sanitizeSlug(cleanName);
    if (slugBase.isEmpty()) slugBase = "dish";
    if (slugBase.length() > 28) slugBase = slugBase.substring(0, 28);
    ArrayNode menuItems = ensureArray(state, "menuItems");
    String id = "dish-" + slugBase;
    while (findById(menuItems, id) != null) {
      id = "dish-" + slugBase + "-" + (100 + (int) (Math.random() * 899));
    }

    int promoPct = Math.min(80, Math.max(0, body.path("promoDiscountPercent").asInt(0)));
    boolean isGoldenPick = body.path("isGoldenPick").asBoolean(false);
    if (isGoldenPick) {
      for (JsonNode m : menuItems) {
        if (m.isObject() && zoneId.equals(m.path("zoneId").asText(""))) {
          ((ObjectNode) m).put("isGoldenPick", false);
        }
      }
    }

    String safeImg = urlValidation.sanitizeImageUrl(body.path("imageUrl").asText(""));
    ObjectNode item = objectMapper.createObjectNode();
    item.put("id", id);
    item.put("zoneId", zoneId);
    item.put("name", cleanName);
    String desc = body.path("description").asText("").trim();
    item.put("description", desc.isEmpty() ? "Freshly prepared to order." : desc);
    item.put("price", price);
    item.put("imageUrl", safeImg != null ? safeImg : DEFAULT_DISH_IMAGE);

    ArrayNode tags = objectMapper.createArrayNode();
    if (body.has("categoryTags") && body.get("categoryTags").isArray() && !body.get("categoryTags").isEmpty()) {
      for (JsonNode t : body.get("categoryTags")) {
        if (t.isTextual() && !t.asText().isBlank()) tags.add(t.asText().trim());
      }
    }
    if (tags.isEmpty()) tags.add("signature");
    item.set("categoryTags", tags);

    String badge = body.path("badgeLabel").asText("").trim();
    item.put("badgeLabel", badge.isEmpty() ? "Chef Special" : badge);
    String scarcity = body.path("scarcityLabel").asText("").trim();
    item.put("scarcityLabel", scarcity.isEmpty() ? "Only 4 left" : scarcity);
    String restock = body.path("restockNote").asText("").trim();
    item.put("restockNote", restock.isEmpty() ? "Restocking soon" : restock);
    item.put("stockStatus", body.path("stockStatus").asText("in_stock"));
    item.put("isGoldenPick", isGoldenPick);
    item.put("rating", 4.8);
    item.put("votesCount", 1);
    item.put("orderedToday", 0);
    item.put("viewsCount", 1);
    item.put("scheduleId", body.path("scheduleId").asText("all"));

    ArrayNode mods = objectMapper.createArrayNode();
    if (body.has("modifiers") && body.get("modifiers").isArray()) {
      for (JsonNode m : body.get("modifiers")) {
        if (m.isTextual() && !m.asText().trim().isEmpty()) mods.add(m.asText().trim());
      }
    }
    item.set("modifiers", mods);

    if (!cleanPortions.isEmpty()) item.set("portions", cleanPortions);
    if (!cleanGroups.isEmpty()) item.set("optionGroups", cleanGroups);
    if (promoPct > 0) {
      item.put("promoDiscountPercent", promoPct);
      String promoLabel = body.path("promoLabel").asText("").trim();
      item.put("promoLabel", promoLabel.isEmpty() ? promoPct + "% Off" : promoLabel);
    }
    applyComboOfferIfPresent(item, body.get("comboOffer"), price);
    item.set("reviews", objectMapper.createArrayNode());

    menuItems.insert(0, item);
    saveAndScheduleBroadcast(tenant, state);
    return item;
  }

  @Transactional
  public ObjectNode updateMenuItem(String tenantSlug, String itemId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ArrayNode menuItems = ensureArray(state, "menuItems");
    ObjectNode item = findById(menuItems, itemId);
    if (item == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Menu item not found");
    }

    if (body.has("name") && body.get("name").isTextual() && !body.get("name").asText().trim().isEmpty()) {
      item.put("name", body.get("name").asText().trim());
    }
    if (body.has("description") && body.get("description").isTextual()) {
      item.put("description", body.get("description").asText().trim());
    }
    if (body.has("price") && body.get("price").isNumber() && body.get("price").asInt() > 0) {
      item.put("price", body.get("price").asInt());
    }
    if (body.has("zoneId") && ensureObject(state, "zones").has(body.get("zoneId").asText(""))) {
      item.put("zoneId", body.get("zoneId").asText());
    }
    if (body.has("imageUrl") && body.get("imageUrl").isTextual()) {
      String safeImg = urlValidation.sanitizeImageUrl(body.get("imageUrl").asText());
      if (safeImg != null) item.put("imageUrl", safeImg);
    }
    if (body.has("categoryTags") && body.get("categoryTags").isArray()) {
      ArrayNode tags = objectMapper.createArrayNode();
      for (JsonNode t : body.get("categoryTags")) {
        if (t.isTextual() && !t.asText().trim().isEmpty()) tags.add(t.asText().trim());
      }
      if (tags.isEmpty()) tags.add("signature");
      item.set("categoryTags", tags);
    }
    if (body.has("badgeLabel") && body.get("badgeLabel").isTextual() && !body.get("badgeLabel").asText().trim().isEmpty()) {
      item.put("badgeLabel", body.get("badgeLabel").asText().trim());
    }
    if (body.has("scarcityLabel") && body.get("scarcityLabel").isTextual()) {
      item.put("scarcityLabel", body.get("scarcityLabel").asText().trim());
    }
    if (body.has("restockNote") && body.get("restockNote").isTextual()) {
      item.put("restockNote", body.get("restockNote").asText().trim());
    }
    if (body.has("stockStatus") && body.get("stockStatus").isTextual()) {
      item.put("stockStatus", body.get("stockStatus").asText());
    }
    if (body.has("isGoldenPick") && body.get("isGoldenPick").isBoolean()) {
      boolean golden = body.get("isGoldenPick").asBoolean();
      if (golden) {
        String zId = item.path("zoneId").asText("");
        for (JsonNode m : menuItems) {
          if (m.isObject()
              && zId.equals(m.path("zoneId").asText(""))
              && !itemId.equals(m.path("id").asText(""))) {
            ((ObjectNode) m).put("isGoldenPick", false);
          }
        }
      }
      item.put("isGoldenPick", golden);
    }
    if (body.has("scheduleId") && body.get("scheduleId").isTextual()) {
      String sId = body.get("scheduleId").asText();
      if ("all".equals(sId) || findById(ensureArray(state, "schedules"), sId) != null) {
        item.put("scheduleId", sId);
      }
    }
    if (body.has("modifiers") && body.get("modifiers").isArray()) {
      ArrayNode mods = objectMapper.createArrayNode();
      for (JsonNode m : body.get("modifiers")) {
        if (m.isTextual() && !m.asText().trim().isEmpty()) mods.add(m.asText().trim());
      }
      item.set("modifiers", mods);
    }
    if (body.has("portions") && body.get("portions").isArray()) {
      ArrayNode cleanPortions = sanitizePortions(body.get("portions"));
      if (!cleanPortions.isEmpty()) {
        item.set("portions", cleanPortions);
        for (JsonNode p : cleanPortions) {
          if (p.path("isDefault").asBoolean(false)) {
            item.put("price", p.path("price").asInt(item.path("price").asInt(100)));
            break;
          }
        }
      } else {
        item.remove("portions");
      }
    }
    if (body.has("optionGroups") && body.get("optionGroups").isArray()) {
      ArrayNode cleanGroups = sanitizeOptionGroups(body.get("optionGroups"));
      if (!cleanGroups.isEmpty()) item.set("optionGroups", cleanGroups);
      else item.remove("optionGroups");
    }
    if (body.has("promoDiscountPercent") && body.get("promoDiscountPercent").isNumber()) {
      int pct = Math.min(80, Math.max(0, body.get("promoDiscountPercent").asInt()));
      if (pct > 0) {
        item.put("promoDiscountPercent", pct);
        String pLabel = body.path("promoLabel").asText("").trim();
        item.put("promoLabel", pLabel.isEmpty() ? pct + "% Off" : pLabel);
      } else {
        item.remove("promoDiscountPercent");
        item.remove("promoLabel");
      }
    } else if (body.has("promoLabel")
        && body.get("promoLabel").isTextual()
        && item.path("promoDiscountPercent").asInt(0) > 0) {
      String pLabel = body.get("promoLabel").asText().trim();
      item.put(
          "promoLabel",
          pLabel.isEmpty() ? item.path("promoDiscountPercent").asInt() + "% Off" : pLabel);
    }
    if (body.has("comboOffer")) {
      if (body.get("comboOffer").isNull()) {
        item.remove("comboOffer");
      } else {
        applyComboOfferIfPresent(item, body.get("comboOffer"), item.path("price").asInt(100));
      }
    }

    saveAndScheduleBroadcast(tenant, state);
    return item;
  }

  @Transactional
  public void deleteMenuItem(String tenantSlug, String itemId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ArrayNode menuItems = ensureArray(state, "menuItems");
    int idx = findIndexById(menuItems, itemId);
    if (idx < 0) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Menu item not found");
    }
    menuItems.remove(idx);
    saveAndScheduleBroadcast(tenant, state);
  }

  @Transactional
  public ObjectNode assignMenuSchedule(String tenantSlug, String itemId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode item = findById(ensureArray(state, "menuItems"), itemId);
    if (item == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Menu item not found");
    }
    String scheduleId = body.path("scheduleId").asText("");
    if ("all".equals(scheduleId) || findById(ensureArray(state, "schedules"), scheduleId) != null) {
      item.put("scheduleId", scheduleId);
    }
    saveAndScheduleBroadcast(tenant, state);
    return item;
  }

  // ==================== ZONES / FLOORS / ROOMS / TABLES ====================

  @Transactional
  public ObjectNode createZone(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zones = ensureObject(state, "zones");

    String cleanVenue = body.path("venueName").asText("").trim();
    if (cleanVenue.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Zone / Venue name is required");
    }

    int count = Math.min(30, Math.max(1, body.path("tableCount").asInt(4)));
    if (tenant.getMaxZones() > 0 && zones.size() >= tenant.getMaxZones()) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN,
          "Zone limit reached (" + tenant.getMaxZones() + " max on your current plan).");
    }
    int existingTables = 0;
    for (var it = zones.elements(); it.hasNext(); ) {
      JsonNode tArr = it.next().path("tables");
      if (tArr.isArray()) existingTables += tArr.size();
    }
    if (tenant.getMaxTables() > 0 && existingTables + count > tenant.getMaxTables()) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN,
          "Table limit reached (" + tenant.getMaxTables() + " max across all zones on your current plan).");
    }

    String baseSlug = urlValidation.sanitizeSlug(cleanVenue);
    if (baseSlug.isEmpty()) baseSlug = "zone";
    String zoneId = baseSlug;
    int suffix = 2;
    while (zones.has(zoneId)) {
      zoneId = baseSlug + "-" + (suffix++);
    }

    String codePrefix = body.path("tablePrefix").asText("T").trim().toUpperCase(Locale.ROOT);
    if (codePrefix.isEmpty()) codePrefix = "T";
    if (codePrefix.length() > 4) codePrefix = codePrefix.substring(0, 4);

    String labelPrefix = body.path("tableNamePrefix").asText("Table").trim();
    if (labelPrefix.isEmpty()) labelPrefix = "Table";
    String idPrefix = urlValidation.sanitizeSlug(labelPrefix);
    if (idPrefix.isEmpty()) idPrefix = "t";

    boolean supportsRoomCharge = body.path("supportsRoomCharge").asBoolean(false);
    String kotTarget = "Bar".equals(body.path("kotTarget").asText("")) ? "Bar" : "Kitchen";

    ObjectNode starterFloor = objectMapper.createObjectNode();
    starterFloor.put("id", "fl-" + zoneId + "-1");
    starterFloor.put("name", "Ground Floor");
    starterFloor.put("level", "G");
    starterFloor.put("description", cleanVenue + " main level");

    ObjectNode starterRoom = objectMapper.createObjectNode();
    starterRoom.put("id", "rm-" + zoneId + "-1");
    starterRoom.put("floorId", starterFloor.path("id").asText());
    starterRoom.put("name", "Main Hall");
    starterRoom.put("description", cleanVenue + " primary seating");

    ArrayNode tables = objectMapper.createArrayNode();
    for (int i = 1; i <= count; i++) {
      ObjectNode tb = objectMapper.createObjectNode();
      tb.put("id", idPrefix + "-" + i);
      tb.put("code", codePrefix + i);
      tb.put("name", labelPrefix + " " + i);
      tb.put("subtitle", "Main Hall");
      tb.put("floorId", starterFloor.path("id").asText());
      tb.put("roomId", starterRoom.path("id").asText());
      tb.put("seats", 4);
      if (supportsRoomCharge) {
        tb.put("roomNumber", String.valueOf(300 + i));
      }
      tables.add(tb);
    }

    ObjectNode newZone = objectMapper.createObjectNode();
    newZone.put("id", zoneId);
    newZone.put("venueName", cleanVenue);
    newZone.put("venueSlug", zoneId);
    String zLabel = body.path("zoneLabel").asText("").trim();
    newZone.put(
        "zoneLabel",
        zLabel.isEmpty() ? cleanVenue + " (" + codePrefix + "1–" + codePrefix + count + ")" : zLabel);
    newZone.put("currencySymbol", body.path("currencySymbol").asText(tenant.getCurrencySymbol()));
    newZone.put("defaultTableId", tables.get(0).path("id").asText());

    ArrayNode floors = objectMapper.createArrayNode();
    floors.add(starterFloor);
    newZone.set("floors", floors);

    ArrayNode rooms = objectMapper.createArrayNode();
    rooms.add(starterRoom);
    newZone.set("rooms", rooms);
    newZone.set("tables", tables);

    if (body.has("pagerButtons") && body.get("pagerButtons").isArray() && body.get("pagerButtons").size() >= 2) {
      ArrayNode btns = objectMapper.createArrayNode();
      for (int i = 0; i < Math.min(3, body.get("pagerButtons").size()); i++) {
        btns.add(body.get("pagerButtons").get(i).deepCopy());
      }
      newZone.set("pagerButtons", btns);
    } else {
      ArrayNode btns = objectMapper.createArrayNode();
      ObjectNode b1 = objectMapper.createObjectNode();
      b1.put("id", "btn-1");
      b1.put("label", "Bar".equals(kotTarget) ? "Attendant" : "Waiter");
      b1.put("icon", "Bar".equals(kotTarget) ? "local_bar" : "room_service");
      b1.put("colorTone", "terracotta");
      ObjectNode b2 = objectMapper.createObjectNode();
      b2.put("id", "btn-2");
      b2.put("label", "Bar".equals(kotTarget) ? "Ice / Water" : "Water");
      b2.put("icon", "Bar".equals(kotTarget) ? "ac_unit" : "water_drop");
      b2.put("colorTone", "basil");
      btns.add(b1);
      btns.add(b2);
      newZone.set("pagerButtons", btns);
    }

    String presetName = body.path("presetName").asText("").trim();
    newZone.put(
        "presetName",
        presetName.isEmpty() ? ("Bar".equals(kotTarget) ? "Bar / Lounge" : "Dining Preset") : presetName);
    newZone.put("kotTarget", kotTarget);
    newZone.put("openStatus", "Live Menu");
    newZone.put(
        "subHeaderSuffix",
        supportsRoomCharge ? "Instant QR Menu • Room Charge Ready" : "All-Day Live QR Menu");
    newZone.put("supportsRoomCharge", supportsRoomCharge);
    String template = body.path("menuTemplate").asText("");
    if (!"dining".equals(template) && !"cabana".equals(template) && !"all".equals(template)) {
      template = "Bar".equals(kotTarget) ? "cabana" : "dining";
    }
    newZone.put("menuTemplate", template);

    zones.set(zoneId, newZone);
    saveAndScheduleBroadcast(tenant, state);
    return newZone;
  }

  @Transactional
  public ObjectNode updateZone(String tenantSlug, String zoneId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);

    if (body.has("venueName") && !body.path("venueName").asText("").trim().isEmpty()) {
      zone.put("venueName", body.path("venueName").asText().trim());
    }
    if (body.has("zoneLabel") && !body.path("zoneLabel").asText("").trim().isEmpty()) {
      zone.put("zoneLabel", body.path("zoneLabel").asText().trim());
    }
    if (body.has("currencySymbol") && !body.path("currencySymbol").asText("").trim().isEmpty()) {
      zone.put("currencySymbol", body.path("currencySymbol").asText());
    }
    String kot = body.path("kotTarget").asText("");
    if ("Kitchen".equals(kot) || "Bar".equals(kot)) zone.put("kotTarget", kot);
    if (body.has("supportsRoomCharge") && body.get("supportsRoomCharge").isBoolean()) {
      zone.put("supportsRoomCharge", body.get("supportsRoomCharge").asBoolean());
    }
    String tmpl = body.path("menuTemplate").asText("");
    if ("dining".equals(tmpl) || "cabana".equals(tmpl) || "all".equals(tmpl)) {
      zone.put("menuTemplate", tmpl);
    }

    saveAndScheduleBroadcast(tenant, state);
    return zone;
  }

  @Transactional
  public void deleteZone(String tenantSlug, String zoneId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zones = ensureObject(state, "zones");
    if (!zones.has(zoneId)) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Zone not found");
    }
    if (zones.size() <= 1) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "At least one zone must remain active");
    }
    zones.remove(zoneId);
    saveAndScheduleBroadcast(tenant, state);
  }

  @Transactional
  public ObjectNode updateZoneButtons(String tenantSlug, String zoneId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);

    if (body.has("pagerButtons")
        && body.get("pagerButtons").isArray()
        && body.get("pagerButtons").size() >= 2) {
      ArrayNode btns = objectMapper.createArrayNode();
      for (int i = 0; i < Math.min(3, body.get("pagerButtons").size()); i++) {
        btns.add(body.get("pagerButtons").get(i).deepCopy());
      }
      zone.set("pagerButtons", btns);
    }
    if (body.has("presetName") && !body.path("presetName").asText("").isEmpty()) {
      zone.put("presetName", body.path("presetName").asText());
    }
    saveAndScheduleBroadcast(tenant, state);
    return zone;
  }

  @Transactional
  public ObjectNode createFloor(String tenantSlug, String zoneId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);

    String cleanName = body.path("name").asText("").trim();
    if (cleanName.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Floor name is required");
    }
    ArrayNode floors = ensureArray(zone, "floors");
    String slug = urlValidation.sanitizeSlug(cleanName);
    if (slug.isEmpty()) slug = "floor";
    if (slug.length() > 20) slug = slug.substring(0, 20);
    String id = "fl-" + slug;
    while (findById(floors, id) != null) {
      id = "fl-" + slug + "-" + (10 + (int) (Math.random() * 89));
    }
    String level = body.path("level").asText("").trim();
    ObjectNode floor = objectMapper.createObjectNode();
    floor.put("id", id);
    floor.put("name", cleanName);
    floor.put("level", level.isEmpty() ? "F" + (floors.size() + 1) : level);
    floor.put("description", body.path("description").asText("").trim());
    floors.add(floor);
    saveAndScheduleBroadcast(tenant, state);
    return floor;
  }

  @Transactional
  public ObjectNode updateFloor(String tenantSlug, String zoneId, String floorId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);
    ObjectNode floor = findById(ensureArray(zone, "floors"), floorId);
    if (floor == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Floor not found");
    }
    if (body.has("name") && !body.path("name").asText("").trim().isEmpty()) {
      floor.put("name", body.path("name").asText().trim());
    }
    if (body.has("level") && body.get("level").isTextual()) {
      floor.put("level", body.get("level").asText().trim());
    }
    if (body.has("description") && body.get("description").isTextual()) {
      floor.put("description", body.get("description").asText().trim());
    }
    saveAndScheduleBroadcast(tenant, state);
    return floor;
  }

  @Transactional
  public void deleteFloor(String tenantSlug, String zoneId, String floorId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);
    ArrayNode floors = ensureArray(zone, "floors");
    int idx = findIndexById(floors, floorId);
    if (idx < 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Floor not found");
    if (floors.size() <= 1) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "A zone must keep at least one floor");
    }

    ArrayNode remainingTables = objectMapper.createArrayNode();
    for (JsonNode tb : ensureArray(zone, "tables")) {
      if (!floorId.equals(tb.path("floorId").asText(""))) remainingTables.add(tb);
    }
    if (remainingTables.isEmpty()) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST,
          "Keep at least one table on another floor before deleting this floor");
    }

    floors.remove(idx);
    ArrayNode remainingRooms = objectMapper.createArrayNode();
    for (JsonNode rm : ensureArray(zone, "rooms")) {
      if (!floorId.equals(rm.path("floorId").asText(""))) remainingRooms.add(rm);
    }
    zone.set("rooms", remainingRooms);
    zone.set("tables", remainingTables);
    syncDefaultTableId(zone);
    saveAndScheduleBroadcast(tenant, state);
  }

  @Transactional
  public ObjectNode createRoom(String tenantSlug, String zoneId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);

    String cleanName = body.path("name").asText("").trim();
    if (cleanName.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Room name is required");
    }
    ArrayNode floors = ensureArray(zone, "floors");
    String reqFloor = body.path("floorId").asText("");
    String targetFloorId =
        (!reqFloor.isEmpty() && findById(floors, reqFloor) != null)
            ? reqFloor
            : (floors.isEmpty() ? "" : floors.get(0).path("id").asText(""));
    if (targetFloorId.isEmpty()) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Create a floor first before adding a room");
    }

    ArrayNode rooms = ensureArray(zone, "rooms");
    String slug = urlValidation.sanitizeSlug(cleanName);
    if (slug.isEmpty()) slug = "room";
    if (slug.length() > 20) slug = slug.substring(0, 20);
    String id = "rm-" + slug;
    while (findById(rooms, id) != null) {
      id = "rm-" + slug + "-" + (10 + (int) (Math.random() * 89));
    }

    ObjectNode room = objectMapper.createObjectNode();
    room.put("id", id);
    room.put("floorId", targetFloorId);
    room.put("name", cleanName);
    room.put("description", body.path("description").asText("").trim());
    rooms.add(room);
    saveAndScheduleBroadcast(tenant, state);
    return room;
  }

  @Transactional
  public ObjectNode updateRoom(String tenantSlug, String zoneId, String roomId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);
    ObjectNode room = findById(ensureArray(zone, "rooms"), roomId);
    if (room == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Room not found");

    if (body.has("name") && !body.path("name").asText("").trim().isEmpty()) {
      room.put("name", body.path("name").asText().trim());
    }
    if (body.has("description") && body.get("description").isTextual()) {
      room.put("description", body.get("description").asText().trim());
    }
    String newFloorId = body.path("floorId").asText("");
    if (!newFloorId.isEmpty()
        && findById(ensureArray(zone, "floors"), newFloorId) != null
        && !newFloorId.equals(room.path("floorId").asText(""))) {
      room.put("floorId", newFloorId);
      for (JsonNode tb : ensureArray(zone, "tables")) {
        if (tb.isObject() && roomId.equals(tb.path("roomId").asText(""))) {
          ((ObjectNode) tb).put("floorId", newFloorId);
        }
      }
    }
    saveAndScheduleBroadcast(tenant, state);
    return room;
  }

  @Transactional
  public void deleteRoom(String tenantSlug, String zoneId, String roomId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);
    ArrayNode rooms = ensureArray(zone, "rooms");
    int idx = findIndexById(rooms, roomId);
    if (idx < 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Room not found");

    ArrayNode remainingTables = objectMapper.createArrayNode();
    for (JsonNode tb : ensureArray(zone, "tables")) {
      if (!roomId.equals(tb.path("roomId").asText(""))) remainingTables.add(tb);
    }
    if (remainingTables.isEmpty()) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST,
          "Keep at least one table in another room before deleting this room");
    }
    rooms.remove(idx);
    zone.set("tables", remainingTables);
    syncDefaultTableId(zone);
    saveAndScheduleBroadcast(tenant, state);
  }

  @Transactional
  public ObjectNode createTables(String tenantSlug, String zoneId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);

    ArrayNode rooms = ensureArray(zone, "rooms");
    ArrayNode floors = ensureArray(zone, "floors");
    ArrayNode tables = ensureArray(zone, "tables");

    String reqRoomId = body.path("roomId").asText("");
    String reqFloorId = body.path("floorId").asText("");
    ObjectNode resolvedRoom = !reqRoomId.isEmpty() ? findById(rooms, reqRoomId) : null;
    if (resolvedRoom == null && !reqFloorId.isEmpty()) {
      for (JsonNode r : rooms) {
        if (r.isObject() && reqFloorId.equals(r.path("floorId").asText(""))) {
          resolvedRoom = (ObjectNode) r;
          break;
        }
      }
    }
    if (resolvedRoom == null && !rooms.isEmpty()) {
      resolvedRoom = (ObjectNode) rooms.get(0);
    }

    String resolvedFloorId =
        resolvedRoom != null
            ? resolvedRoom.path("floorId").asText("")
            : (!reqFloorId.isEmpty()
                ? reqFloorId
                : (floors.isEmpty() ? "" : floors.get(0).path("id").asText("")));
    String resolvedRoomId = resolvedRoom != null ? resolvedRoom.path("id").asText("") : "";
    String defaultSubtitle =
        resolvedRoom != null
            ? resolvedRoom.path("name").asText(zone.path("venueName").asText(""))
            : zone.path("venueName").asText("");

    int existingTables = 0;
    for (var it = ensureObject(state, "zones").elements(); it.hasNext(); ) {
      JsonNode tArr = it.next().path("tables");
      if (tArr.isArray()) existingTables += tArr.size();
    }

    if ("batch".equals(body.path("mode").asText(""))) {
      int batchCount = Math.min(25, Math.max(1, body.path("count").asInt(4)));
      if (tenant.getMaxTables() > 0 && existingTables + batchCount > tenant.getMaxTables()) {
        throw new ResponseStatusException(
            HttpStatus.FORBIDDEN,
            "Table limit reached (" + tenant.getMaxTables() + " max across all zones on your current plan).");
      }
      String codePfx = body.path("prefix").asText("T").trim().toUpperCase(Locale.ROOT);
      if (codePfx.isEmpty()) codePfx = "T";
      if (codePfx.length() > 4) codePfx = codePfx.substring(0, 4);
      String labelPfx = body.path("namePrefix").asText("Table").trim();
      if (labelPfx.isEmpty()) labelPfx = "Table";
      String idPfx = urlValidation.sanitizeSlug(labelPfx);
      if (idPfx.isEmpty()) idPfx = "t";

      int startNum = 1;
      for (JsonNode tb : tables) {
        String c = tb.path("code").asText("");
        String digits = c.replaceAll("^.*?(\\d+)$", "$1");
        if (!digits.equals(c) && digits.matches("\\d+")) {
          startNum = Math.max(startNum, Integer.parseInt(digits) + 1);
        }
      }

      ArrayNode added = objectMapper.createArrayNode();
      int seats = Math.max(1, body.path("seats").asInt(4));
      String sub = body.path("subtitle").asText("").trim();
      boolean roomCharge = zone.path("supportsRoomCharge").asBoolean(false);

      for (int i = 0; i < batchCount; i++) {
        int n = startNum + i;
        String id = idPfx + "-" + n;
        while (findById(tables, id) != null) {
          id = idPfx + "-" + n + "-" + shortUid().substring(0, 2);
        }
        ObjectNode tb = objectMapper.createObjectNode();
        tb.put("id", id);
        tb.put("code", codePfx + n);
        tb.put("name", labelPfx + " " + n);
        tb.put("subtitle", sub.isEmpty() ? defaultSubtitle : sub);
        if (!resolvedFloorId.isEmpty()) tb.put("floorId", resolvedFloorId);
        if (!resolvedRoomId.isEmpty()) tb.put("roomId", resolvedRoomId);
        tb.put("seats", seats);
        if (roomCharge) tb.put("roomNumber", String.valueOf(400 + n));
        tables.add(tb);
        added.add(tb);
      }
      saveAndScheduleBroadcast(tenant, state);
      ObjectNode res = objectMapper.createObjectNode();
      res.set("added", added);
      res.set("tables", tables);
      return res;
    }

    if (tenant.getMaxTables() > 0 && existingTables + 1 > tenant.getMaxTables()) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN,
          "Table limit reached (" + tenant.getMaxTables() + " max across all zones on your current plan).");
    }

    String cleanName = body.path("name").asText("").trim();
    String cleanCode = body.path("code").asText("").trim().toUpperCase(Locale.ROOT);
    if (cleanName.isEmpty() && cleanCode.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Table code or name is required");
    }
    String finalCode =
        !cleanCode.isEmpty()
            ? cleanCode
            : cleanName.substring(0, Math.min(4, cleanName.length())).toUpperCase(Locale.ROOT);
    String finalName = !cleanName.isEmpty() ? cleanName : "Table " + finalCode;
    String id = urlValidation.sanitizeSlug(finalCode);
    if (id.isEmpty()) id = "t-" + System.currentTimeMillis();
    while (findById(tables, id) != null) {
      id = id + "-" + (10 + (int) (Math.random() * 89));
    }

    ObjectNode tb = objectMapper.createObjectNode();
    tb.put("id", id);
    tb.put("code", finalCode);
    tb.put("name", finalName);
    String sub = body.path("subtitle").asText("").trim();
    tb.put("subtitle", sub.isEmpty() ? defaultSubtitle : sub);
    if (!resolvedFloorId.isEmpty()) tb.put("floorId", resolvedFloorId);
    if (!resolvedRoomId.isEmpty()) tb.put("roomId", resolvedRoomId);
    tb.put("seats", Math.max(1, body.path("seats").asInt(4)));
    String roomNum = body.path("roomNumber").asText("").trim();
    if (!roomNum.isEmpty()) tb.put("roomNumber", roomNum);

    tables.add(tb);
    saveAndScheduleBroadcast(tenant, state);
    return tb;
  }

  @Transactional
  public ObjectNode updateTable(String tenantSlug, String zoneId, String tableId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);
    ObjectNode table = findById(ensureArray(zone, "tables"), tableId);
    if (table == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Table not found");

    if (body.has("code") && !body.path("code").asText("").trim().isEmpty()) {
      table.put("code", body.path("code").asText().trim().toUpperCase(Locale.ROOT));
    }
    if (body.has("name") && !body.path("name").asText("").trim().isEmpty()) {
      table.put("name", body.path("name").asText().trim());
    }
    if (body.has("subtitle") && body.get("subtitle").isTextual()) {
      table.put("subtitle", body.get("subtitle").asText().trim());
    }
    if (body.has("seats") && body.get("seats").isNumber() && body.get("seats").asInt() >= 1) {
      table.put("seats", body.get("seats").asInt());
    }
    if (body.has("roomNumber") && body.get("roomNumber").isTextual()) {
      String rn = body.get("roomNumber").asText().trim();
      if (!rn.isEmpty()) table.put("roomNumber", rn);
      else table.remove("roomNumber");
    }
    String reqRoomId = body.path("roomId").asText("");
    String reqFloorId = body.path("floorId").asText("");
    if (!reqRoomId.isEmpty()) {
      ObjectNode targetRoom = findById(ensureArray(zone, "rooms"), reqRoomId);
      if (targetRoom != null) {
        table.put("roomId", targetRoom.path("id").asText());
        table.put("floorId", targetRoom.path("floorId").asText());
      }
    } else if (!reqFloorId.isEmpty() && findById(ensureArray(zone, "floors"), reqFloorId) != null) {
      table.put("floorId", reqFloorId);
    }

    saveAndScheduleBroadcast(tenant, state);
    return table;
  }

  @Transactional
  public ObjectNode deleteTable(String tenantSlug, String zoneId, String tableId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode zone = requireZone(state, zoneId);
    ArrayNode tables = ensureArray(zone, "tables");
    if (tables.size() <= 1) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "A zone must keep at least one table");
    }
    int idx = findIndexById(tables, tableId);
    if (idx < 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Table not found");
    tables.remove(idx);
    syncDefaultTableId(zone);
    saveAndScheduleBroadcast(tenant, state);

    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.set("tables", tables);
    return res;
  }

  // ==================== SETTINGS, ANNOUNCEMENTS, TAGS, SCHEDULES, PROMOS, VOUCHERS, WEBHOOKS ====================

  @Transactional
  public ObjectNode updateSettings(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode settings = ensureObject(state, "settings");

    String dinerMode = body.path("dinerMode").asText("");
    if ("self_order".equals(dinerMode) || "browse_pager".equals(dinerMode)) {
      settings.put("dinerMode", dinerMode);
    }
    String posMode = body.path("posMode").asText("");
    if ("bundled".equals(posMode) || "standalone".equals(posMode)) {
      settings.put("posMode", posMode);
    }
    String timeMode = body.path("timeMenuMode").asText("");
    if ("auto".equals(timeMode) || "manual".equals(timeMode) || "disabled".equals(timeMode)) {
      settings.put("timeMenuMode", timeMode);
    }
    if (body.has("webhookUrl") && body.get("webhookUrl").isTextual()) {
      UrlValidationService.WebhookValidationResult checked =
          urlValidation.validateWebhookUrl(body.get("webhookUrl").asText());
      if (!checked.ok()) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, checked.error());
      }
      settings.put("webhookUrl", checked.url() != null ? checked.url() : "");
    }
    if (body.has("twoWay86Sync") && body.get("twoWay86Sync").isBoolean()) {
      settings.put("twoWay86Sync", body.get("twoWay86Sync").asBoolean());
    }
    if (body.has("zoneKotRouting") && body.get("zoneKotRouting").isBoolean()) {
      settings.put("zoneKotRouting", body.get("zoneKotRouting").asBoolean());
    }
    if (body.has("autoTranslate") && body.get("autoTranslate").isBoolean()) {
      settings.put("autoTranslate", body.get("autoTranslate").asBoolean());
    }
    if (body.has("googleReviewNudge") && body.get("googleReviewNudge").isBoolean()) {
      settings.put("googleReviewNudge", body.get("googleReviewNudge").asBoolean());
    }

    saveAndScheduleBroadcast(tenant, state);
    return settings;
  }

  @Transactional
  public ObjectNode updateAnnouncement(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode ann = ensureObject(state, "announcement");
    if (body.has("text") && body.get("text").isTextual()) {
      ann.put("text", body.get("text").asText());
    }
    if (body.has("active") && body.get("active").isBoolean()) {
      ann.put("active", body.get("active").asBoolean());
    }
    ann.put("updatedAt", pricingService.formatTimeNow());
    saveAndScheduleBroadcast(tenant, state);
    return ann;
  }

  @Transactional
  public ObjectNode createTag(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    String cleanLabel = body.path("label").asText("").trim();
    if (cleanLabel.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Tag label is required");
    }
    String baseId =
        cleanLabel.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "_").replaceAll("^_|_$", "");
    if (baseId.isEmpty()) baseId = "tag";
    if (baseId.length() > 24) baseId = baseId.substring(0, 24);

    ArrayNode tags = ensureArray(state, "tags");
    for (JsonNode t : tags) {
      if (baseId.equals(t.path("id").asText(""))
          || cleanLabel.equalsIgnoreCase(t.path("label").asText(""))) {
        throw new ResponseStatusException(
            HttpStatus.CONFLICT, "A tag with this name already exists");
      }
    }

    ObjectNode tag = objectMapper.createObjectNode();
    tag.put("id", baseId);
    tag.put("label", cleanLabel);
    String icon = body.path("icon").asText("").trim();
    tag.put("icon", icon.isEmpty() ? "sell" : icon);
    tag.put("colorTone", body.path("colorTone").asText("terracotta"));
    tags.add(tag);
    saveAndScheduleBroadcast(tenant, state);
    return tag;
  }

  @Transactional
  public void deleteTag(String tenantSlug, String tagId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ArrayNode tags = ensureArray(state, "tags");
    int idx = findIndexById(tags, tagId);
    if (idx < 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Tag not found");
    if (tags.size() <= 1) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At least one tag must remain");
    }
    tags.remove(idx);
    for (JsonNode m : ensureArray(state, "menuItems")) {
      if (m.isObject() && m.has("categoryTags") && m.get("categoryTags").isArray()) {
        ArrayNode next = objectMapper.createArrayNode();
        for (JsonNode t : m.get("categoryTags")) {
          if (!tagId.equals(t.asText(""))) next.add(t);
        }
        ((ObjectNode) m).set("categoryTags", next);
      }
    }
    saveAndScheduleBroadcast(tenant, state);
  }

  @Transactional
  public ObjectNode createSchedule(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    String cleanName = body.path("name").asText("").trim();
    if (cleanName.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Schedule name is required");
    }

    ArrayNode schedules = ensureArray(state, "schedules");
    String baseId =
        cleanName.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "_").replaceAll("^_|_$", "");
    if (baseId.isEmpty()) baseId = "schedule";
    if (baseId.length() > 24) baseId = baseId.substring(0, 24);
    String id = baseId;
    int suffix = 2;
    while ("all".equals(id) || findById(schedules, id) != null) {
      id = baseId + "_" + (suffix++);
    }

    int startM = body.path("startMinutes").asInt(600);
    if (startM < 0 || startM >= 1440) startM = 600;
    int endM = body.path("endMinutes").asInt(840);
    if (endM < 0 || endM > 1440) endM = 840;
    int disc = Math.min(80, Math.max(0, body.path("discountPercent").asInt(0)));

    String window = pricingService.formatTimeWindow(startM, endM);
    ObjectNode sched = objectMapper.createObjectNode();
    sched.put("id", id);
    sched.put("name", cleanName);
    sched.put("timeWindow", window);
    sched.put("startHour", startM / 60);
    sched.put("endHour", endM / 60);
    sched.put("startMinutes", startM);
    sched.put("endMinutes", endM);
    sched.put("enabled", true);
    sched.put("keepUntilSoldOut", body.path("keepUntilSoldOut").asBoolean(false));
    sched.putNull("extendedUntilMinutes");
    String desc = body.path("description").asText("").trim();
    sched.put("description", desc.isEmpty() ? "Scheduled menu (" + window + ")" : desc);
    sched.put("isActive", false);
    if (disc > 0) sched.put("discountPercent", disc);

    schedules.add(sched);
    saveAndScheduleBroadcast(tenant, state);
    return sched;
  }

  @Transactional
  public void deleteSchedule(String tenantSlug, String scheduleId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ArrayNode schedules = ensureArray(state, "schedules");
    int idx = findIndexById(schedules, scheduleId);
    if (idx < 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Schedule not found");
    if (schedules.size() <= 1) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "At least one schedule must remain");
    }
    schedules.remove(idx);
    for (JsonNode m : ensureArray(state, "menuItems")) {
      if (m.isObject() && scheduleId.equals(m.path("scheduleId").asText(""))) {
        ((ObjectNode) m).put("scheduleId", "all");
      }
    }
    saveAndScheduleBroadcast(tenant, state);
  }

  @Transactional
  public ArrayNode activateSchedule(String tenantSlug, String scheduleId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ArrayNode schedules = ensureArray(state, "schedules");
    ObjectNode found = findById(schedules, scheduleId);
    if (found == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Schedule not found");
    }
    found.put("enabled", true);
    ensureObject(state, "settings").put("timeMenuMode", "manual");
    for (JsonNode s : schedules) {
      if (s.isObject()) {
        ((ObjectNode) s).put("isActive", scheduleId.equals(s.path("id").asText("")));
      }
    }
    ObjectNode zones = ensureObject(state, "zones");
    if (zones.has("dining") && zones.get("dining").isObject()) {
      ((ObjectNode) zones.get("dining"))
          .put(
              "subHeaderSuffix",
              found.path("name").asText("") + " (" + found.path("timeWindow").asText("") + ")");
    }
    saveAndScheduleBroadcast(tenant, state);
    return schedules;
  }

  @Transactional
  public ObjectNode updateSchedule(String tenantSlug, String scheduleId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode found = findById(ensureArray(state, "schedules"), scheduleId);
    if (found == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Schedule not found");
    }

    if (body.has("name") && !body.path("name").asText("").trim().isEmpty()) {
      found.put("name", body.path("name").asText().trim());
    }
    if (body.has("startMinutes") && body.get("startMinutes").isNumber()) {
      int sm = body.get("startMinutes").asInt();
      if (sm >= 0 && sm < 1440) {
        found.put("startMinutes", sm);
        found.put("startHour", sm / 60);
      }
    } else if (body.has("startHour") && body.get("startHour").isNumber()) {
      int sh = body.get("startHour").asInt();
      if (sh >= 0 && sh <= 23) {
        found.put("startHour", sh);
        found.put("startMinutes", sh * 60);
      }
    }
    if (body.has("endMinutes") && body.get("endMinutes").isNumber()) {
      int em = body.get("endMinutes").asInt();
      if (em >= 0 && em <= 1440) {
        found.put("endMinutes", em);
        found.put("endHour", em / 60);
        if (found.has("extendedUntilMinutes")
            && found.get("extendedUntilMinutes").isNumber()
            && found.get("extendedUntilMinutes").asInt() <= em) {
          found.putNull("extendedUntilMinutes");
        }
      }
    } else if (body.has("endHour") && body.get("endHour").isNumber()) {
      int eh = body.get("endHour").asInt();
      if (eh >= 0 && eh <= 23) {
        found.put("endHour", eh);
        found.put("endMinutes", eh * 60);
      }
    }
    if (body.has("enabled") && body.get("enabled").isBoolean()) {
      boolean en = body.get("enabled").asBoolean();
      found.put("enabled", en);
      if (!en && found.path("isActive").asBoolean(false)) {
        found.put("isActive", false);
      }
    }
    if (body.has("keepUntilSoldOut") && body.get("keepUntilSoldOut").isBoolean()) {
      found.put("keepUntilSoldOut", body.get("keepUntilSoldOut").asBoolean());
    }
    if (body.has("extendedUntilMinutes")) {
      if (body.get("extendedUntilMinutes").isNull()) {
        found.putNull("extendedUntilMinutes");
      } else if (body.get("extendedUntilMinutes").isNumber()) {
        int ext = body.get("extendedUntilMinutes").asInt();
        if (ext >= 0 && ext <= 1440) found.put("extendedUntilMinutes", ext);
      }
    }
    if (body.has("description") && body.get("description").isTextual()) {
      found.put("description", body.get("description").asText());
    }
    if (body.has("discountPercent") && body.get("discountPercent").isNumber()) {
      int disc = Math.min(80, Math.max(0, body.get("discountPercent").asInt()));
      if (disc > 0) found.put("discountPercent", disc);
      else found.remove("discountPercent");
    }

    found.put(
        "timeWindow",
        pricingService.formatTimeWindow(
            found.path("startMinutes").asInt(420), found.path("endMinutes").asInt(660)));
    saveAndScheduleBroadcast(tenant, state);
    return found;
  }

  @Transactional
  public ObjectNode createPromotion(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    String cleanTitle = body.path("title").asText("").trim();
    if (cleanTitle.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Promotion title is required");
    }

    String rawType = body.path("promoType").asText("percent_off");
    String promoType =
        ("flat_off".equals(rawType) || "special_deal".equals(rawType)) ? rawType : "percent_off";
    int discVal =
        "percent_off".equals(promoType)
            ? Math.min(80, Math.max(1, body.path("discountValue").asInt(10)))
            : ("flat_off".equals(promoType)
                ? Math.max(1, body.path("discountValue").asInt(50))
                : 0);
    String rawScope = body.path("scope").asText("all");
    String scope = ("zone".equals(rawScope) || "tag".equals(rawScope)) ? rawScope : "all";

    ObjectNode promo = objectMapper.createObjectNode();
    promo.put("id", "promo-" + System.currentTimeMillis());
    promo.put("title", cleanTitle);
    String sub = body.path("subtitle").asText("").trim();
    promo.put("subtitle", sub.isEmpty() ? "Limited-time venue offer" : sub);
    String badge = body.path("badgeText").asText("").trim();
    if (badge.isEmpty()) {
      badge =
          "percent_off".equals(promoType)
              ? discVal + "% Off"
              : ("flat_off".equals(promoType) ? "Flat " + discVal + " Off" : "Special Offer");
    }
    promo.put("badgeText", badge);
    promo.put("promoType", promoType);
    promo.put("discountValue", discVal);
    promo.put("scope", scope);
    if ("zone".equals(scope) && !body.path("zoneId").asText("").isEmpty()) {
      promo.put("zoneId", body.path("zoneId").asText());
    }
    if ("tag".equals(scope) && !body.path("tagId").asText("").isEmpty()) {
      promo.put("tagId", body.path("tagId").asText());
    }
    if (body.path("minOrderAmount").asInt(0) > 0) {
      promo.put("minOrderAmount", body.path("minOrderAmount").asInt());
    }
    promo.put("active", !body.has("active") || body.get("active").asBoolean(true));
    promo.put("createdAt", pricingService.formatTimeNow());

    ensureArray(state, "promotions").insert(0, promo);
    saveAndScheduleBroadcast(tenant, state);
    return promo;
  }

  @Transactional
  public ObjectNode updatePromotion(String tenantSlug, String promoId, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ObjectNode promo = findById(ensureArray(state, "promotions"), promoId);
    if (promo == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Promotion not found");
    }
    if (body.has("title") && !body.path("title").asText("").trim().isEmpty()) {
      promo.put("title", body.path("title").asText().trim());
    }
    if (body.has("subtitle") && body.get("subtitle").isTextual()) {
      promo.put("subtitle", body.get("subtitle").asText().trim());
    }
    if (body.has("badgeText") && !body.path("badgeText").asText("").trim().isEmpty()) {
      promo.put("badgeText", body.path("badgeText").asText().trim());
    }
    if (body.has("active") && body.get("active").isBoolean()) {
      promo.put("active", body.get("active").asBoolean());
    }
    if (body.has("discountValue") && body.get("discountValue").isNumber()) {
      promo.put("discountValue", Math.max(0, body.get("discountValue").asInt()));
    }
    if (body.has("minOrderAmount") && body.get("minOrderAmount").isNumber()) {
      int minAmt = body.get("minOrderAmount").asInt();
      if (minAmt > 0) promo.put("minOrderAmount", minAmt);
      else promo.remove("minOrderAmount");
    }
    saveAndScheduleBroadcast(tenant, state);
    return promo;
  }

  @Transactional
  public void deletePromotion(String tenantSlug, String promoId) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ArrayNode promos = ensureArray(state, "promotions");
    int idx = findIndexById(promos, promoId);
    if (idx < 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Promotion not found");
    promos.remove(idx);
    saveAndScheduleBroadcast(tenant, state);
  }

  @Transactional
  public ObjectNode createVoucher(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());

    String rawCode = body.path("code").asText("");
    int amount = body.path("discountAmount").asInt(0);
    if (rawCode.isBlank() || amount == 0) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Voucher code and amount required");
    }
    if (amount < 1 || amount > 50_000) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Voucher amount must be between 1 and 50,000.");
    }
    String cleanCode =
        rawCode.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9_-]", "");
    if (cleanCode.length() > 24) cleanCode = cleanCode.substring(0, 24);
    if (cleanCode.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Valid voucher code required.");
    }

    ArrayNode vouchers = ensureArray(state, "vouchers");
    for (JsonNode v : vouchers) {
      if (cleanCode.equals(v.path("code").asText(""))) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "Voucher code already exists");
      }
    }

    String title = body.path("title").asText("Prepaid Dining Voucher").trim();
    if (title.length() > 80) title = title.substring(0, 80);
    String currency = body.path("currencySymbol").asText(tenant.getCurrencySymbol());
    if (currency.length() > 4) currency = currency.substring(0, 4);
    String buyer = body.path("buyerName").asText("Online Guest").trim();
    if (buyer.length() > 60) buyer = buyer.substring(0, 60);

    ObjectNode voucher = objectMapper.createObjectNode();
    voucher.put("code", cleanCode);
    voucher.put("title", title.isEmpty() ? "Prepaid Dining Voucher" : title);
    voucher.put("discountAmount", amount);
    voucher.put("currencySymbol", currency);
    voucher.put("status", "active");
    voucher.put("buyerName", buyer.isEmpty() ? "Online Guest" : buyer);

    vouchers.insert(0, voucher);
    saveAndScheduleBroadcast(tenant, state);
    return voucher;
  }

  @Transactional
  public ObjectNode redeemVoucher(String tenantSlug, String rawCode, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    String code = rawCode.toUpperCase(Locale.ROOT);

    ObjectNode voucher = null;
    for (JsonNode v : ensureArray(state, "vouchers")) {
      if (v.isObject() && code.equals(v.path("code").asText(""))) {
        voucher = (ObjectNode) v;
        break;
      }
    }
    if (voucher == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Voucher not found");
    }
    if ("redeemed".equals(voucher.path("status").asText(""))) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Voucher already redeemed");
    }

    voucher.put("status", "redeemed");
    voucher.put(
        "redeemedTable",
        body != null && !body.path("tableCode").asText("").isEmpty()
            ? body.path("tableCode").asText()
            : "Counter");
    voucher.put("redeemedAt", pricingService.formatTimeNow());

    ObjectNode payload = objectMapper.createObjectNode();
    payload.put("event", "voucher.redeemed");
    payload.put("code", voucher.path("code").asText());
    payload.put("amount", voucher.path("discountAmount").asInt());
    payload.put("currency", voucher.path("currencySymbol").asText());
    payload.put("table", voucher.path("redeemedTable").asText());
    payload.put("timestamp", Instant.now().toString());
    pushWebhookEvent(
        tenantSlug,
        state,
        "Voucher " + voucher.path("code").asText() + " Redeemed",
        payload,
        "outbound");

    saveAndScheduleBroadcast(tenant, state);
    return voucher;
  }

  @Transactional
  public ObjectNode testWebhook(String tenantSlug) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());

    ObjectNode payload = objectMapper.createObjectNode();
    payload.put("event", "table.service_ping.test");
    payload.put("venue_id", tenantSlug.replace('-', '_'));
    payload.put("zone", "cafe_dining");
    payload.put("table_id", "t4");
    payload.put("action_label", "Test POS Handshake");
    payload.put("webhook_target", state.path("settings").path("webhookUrl").asText(""));
    payload.put("timestamp", Instant.now().toString());

    pushWebhookEvent(
        tenantSlug, state, "200 OK • Test Table 4 ping delivered to POS", payload, "outbound");
    saveAndScheduleBroadcast(tenant, state);

    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("statusCode", 200);
    res.set("payload", payload);
    return res;
  }

  @Transactional
  public ObjectNode inbound86Webhook(String tenantSlug, ObjectNode body) {
    TenantEntity tenant = lockTenant(tenantSlug);
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    ArrayNode menuItems = ensureArray(state, "menuItems");
    if (menuItems.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No menu items available");
    }

    String menuItemId = body != null ? body.path("menuItemId").asText("") : "";
    ObjectNode target = !menuItemId.isEmpty() ? findById(menuItems, menuItemId) : null;
    if (target == null) {
      for (JsonNode m : menuItems) {
        if (m.isObject() && !"out_of_stock".equals(m.path("stockStatus").asText(""))) {
          target = (ObjectNode) m;
          break;
        }
      }
    }
    if (target == null) target = (ObjectNode) menuItems.get(0);

    String nextStatus =
        "out_of_stock".equals(target.path("stockStatus").asText("")) ? "in_stock" : "out_of_stock";
    target.put("stockStatus", nextStatus);

    ObjectNode payload = objectMapper.createObjectNode();
    payload.put("event", "pos.inventory_sync");
    payload.put("source", "external_pos_webhook");
    payload.put("item_id", target.path("id").asText(""));
    payload.put("item_name", target.path("name").asText(""));
    payload.put("stock_status", nextStatus);
    payload.put("timestamp", Instant.now().toString());

    pushWebhookEvent(
        tenantSlug,
        state,
        "Inbound POS Sync • " + target.path("name").asText("") + " → " + nextStatus,
        payload,
        "inbound");
    saveAndScheduleBroadcast(tenant, state);

    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.set("item", target);
    res.set("payload", payload);
    return res;
  }

  // ==================== INTERNAL HELPERS ====================

  private TenantEntity lockTenant(String tenantSlug) {
    return tenantRepository
        .findBySlugForUpdate(tenantSlug)
        .orElseThrow(
            () ->
                new ResponseStatusException(
                    HttpStatus.NOT_FOUND, "Restaurant \"" + tenantSlug + "\" not found."));
  }

  private void saveAndScheduleBroadcast(TenantEntity tenant, ObjectNode state) {
    tenant.setStateJson(seedDataService.toMap(state));
    tenant.setUpdatedAt(System.currentTimeMillis());
    tenantRepository.save(tenant);

    String slug = tenant.getSlug();
    ObjectNode snapshot = state.deepCopy();
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              sseHubService.broadcast(slug, snapshot);
            }
          });
    } else {
      sseHubService.broadcast(slug, snapshot);
    }
  }

  private void pushWebhookEvent(
      String tenantSlug, ObjectNode state, String summary, ObjectNode payload, String direction) {
    ObjectNode ev = objectMapper.createObjectNode();
    ev.put("id", "wh-" + System.currentTimeMillis() + "-" + shortUid());
    ev.put("direction", direction);
    ev.put("statusCode", 200);
    ev.put("summary", summary);
    ev.set("payload", payload);
    ev.put("timestamp", pricingService.formatTimeNow());

    ArrayNode events = ensureArray(state, "webhookEvents");
    events.insert(0, ev);
    while (events.size() > 20) {
      events.remove(events.size() - 1);
    }

    TenantAuditEventEntity row = new TenantAuditEventEntity();
    row.setTenantSlug(tenantSlug);
    row.setDirection(direction);
    row.setSummary(summary.length() > 255 ? summary.substring(0, 255) : summary);
    row.setPayloadJson(objectMapper.convertValue(payload, MAP_TYPE));
    row.setCreatedAt(System.currentTimeMillis());
    auditRepository.save(row);
  }

  private void syncOrderRow(String tenantSlug, ObjectNode orderNode) {
    String id = orderNode.path("id").asText("");
    if (id.isEmpty()) return;
    TenantOrderEntity row =
        orderRepository.findByIdAndTenantSlug(id, tenantSlug).orElseGet(TenantOrderEntity::new);
    row.setId(id);
    row.setTenantSlug(tenantSlug);
    row.setTicketNumber(orderNode.path("ticketNumber").asText("#0"));
    row.setZoneId(orderNode.path("zoneId").asText("dining"));
    row.setTableId(orderNode.path("tableId").asText("t1"));
    row.setTableCode(orderNode.path("tableCode").asText("T1"));
    row.setStage(orderNode.path("stage").asText("New"));
    row.setPaymentStatus(orderNode.path("paymentStatus").asText("unpaid"));
    String pm = orderNode.path("paymentMethod").asText("");
    row.setPaymentMethod(pm.isEmpty() ? null : pm);
    row.setTotalAmount(orderNode.path("totalAmount").asInt(0));
    row.setItemsJson(objectMapper.convertValue(orderNode.path("items"), LIST_TYPE));
    row.setCreatedAt(orderNode.path("createdAt").asLong(System.currentTimeMillis()));
    orderRepository.save(row);
  }

  private ObjectNode getOrCreateTableSession(ObjectNode state, String tableId) {
    ObjectNode sessions = ensureObject(state, "tableSessions");
    if (!sessions.has(tableId) || !sessions.get(tableId).isObject()) {
      long now = System.currentTimeMillis();
      ObjectNode sess = objectMapper.createObjectNode();
      sess.put("sessionId", "sess-" + tableId + "-" + now);
      sess.put("startedAt", now);
      sessions.set(tableId, sess);
    }
    return (ObjectNode) sessions.get(tableId);
  }

  private ObjectNode rotateTableSession(ObjectNode state, String tableId, String paymentMethod) {
    ObjectNode sessions = ensureObject(state, "tableSessions");
    long now = System.currentTimeMillis();
    ObjectNode sess = objectMapper.createObjectNode();
    sess.put("sessionId", "sess-" + tableId + "-" + now + "-" + shortUid());
    sess.put("startedAt", now);
    sess.put("clearedAt", now);
    if (paymentMethod != null && !paymentMethod.isBlank()) {
      sess.put("lastSettledMethod", paymentMethod);
    }
    sessions.set(tableId, sess);
    return sess;
  }

  private ObjectNode resolveZone(ObjectNode state, String zoneId) {
    ObjectNode zones = ensureObject(state, "zones");
    if (zoneId != null && zones.has(zoneId) && zones.get(zoneId).isObject()) {
      return (ObjectNode) zones.get(zoneId);
    }
    if (zones.has("dining") && zones.get("dining").isObject()) {
      return (ObjectNode) zones.get("dining");
    }
    Iterator<JsonNode> it = zones.elements();
    if (it.hasNext()) {
      return (ObjectNode) it.next();
    }
    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No zones configured for restaurant");
  }

  private ObjectNode requireZone(ObjectNode state, String zoneId) {
    ObjectNode zones = ensureObject(state, "zones");
    if (!zones.has(zoneId) || !zones.get(zoneId).isObject()) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Zone not found");
    }
    return (ObjectNode) zones.get(zoneId);
  }

  private ObjectNode resolveTable(ObjectNode zone, String tableId) {
    ArrayNode tables = ensureArray(zone, "tables");
    if (tableId != null && !tableId.isEmpty()) {
      ObjectNode found = findById(tables, tableId);
      if (found != null) return found;
    }
    if (!tables.isEmpty() && tables.get(0).isObject()) {
      return (ObjectNode) tables.get(0);
    }
    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No tables configured in zone");
  }

  private void syncDefaultTableId(ObjectNode zone) {
    ArrayNode tables = ensureArray(zone, "tables");
    String defId = zone.path("defaultTableId").asText("");
    if (findById(tables, defId) == null && !tables.isEmpty()) {
      zone.put("defaultTableId", tables.get(0).path("id").asText(""));
    }
  }

  private ArrayNode sanitizePortions(JsonNode portionsNode) {
    ArrayNode out = objectMapper.createArrayNode();
    if (portionsNode == null || !portionsNode.isArray()) return out;
    int idx = 0;
    boolean hasDefault = false;
    for (JsonNode p : portionsNode) {
      if (!p.isObject()) continue;
      String name = p.path("name").asText("").trim();
      if (name.isEmpty()) continue;
      ObjectNode clean = objectMapper.createObjectNode();
      String id = p.path("id").asText("").trim();
      clean.put("id", id.isEmpty() ? "por-" + System.currentTimeMillis() + "-" + idx : id);
      clean.put("name", name);
      clean.put("price", Math.max(1, p.path("price").asInt(1)));
      if (p.has("cost") && p.get("cost").isNumber() && p.get("cost").asInt() >= 0) {
        clean.put("cost", p.get("cost").asInt());
      }
      boolean isDef = p.path("isDefault").asBoolean(false);
      clean.put("isDefault", isDef);
      if (isDef) hasDefault = true;
      out.add(clean);
      idx++;
    }
    if (!out.isEmpty() && !hasDefault) {
      ((ObjectNode) out.get(0)).put("isDefault", true);
    }
    return out;
  }

  private ArrayNode sanitizeOptionGroups(JsonNode groupsNode) {
    ArrayNode out = objectMapper.createArrayNode();
    if (groupsNode == null || !groupsNode.isArray()) return out;
    int gIdx = 0;
    for (JsonNode g : groupsNode) {
      if (!g.isObject()) continue;
      String gName = g.path("name").asText("").trim();
      if (gName.isEmpty()) continue;
      ArrayNode choicesOut = objectMapper.createArrayNode();
      int cIdx = 0;
      if (g.has("choices") && g.get("choices").isArray()) {
        for (JsonNode c : g.get("choices")) {
          if (!c.isObject()) continue;
          String label = c.path("label").asText("").trim();
          if (label.isEmpty()) continue;
          ObjectNode cleanC = objectMapper.createObjectNode();
          String cid = c.path("id").asText("").trim();
          cleanC.put(
              "id",
              cid.isEmpty() ? "optc-" + System.currentTimeMillis() + "-" + gIdx + "-" + cIdx : cid);
          cleanC.put("label", label);
          cleanC.put("extraPrice", Math.max(0, c.path("extraPrice").asInt(0)));
          choicesOut.add(cleanC);
          cIdx++;
        }
      }
      if (choicesOut.isEmpty()) continue;
      ObjectNode cleanG = objectMapper.createObjectNode();
      String gid = g.path("id").asText("").trim();
      cleanG.put("id", gid.isEmpty() ? "optgrp-" + System.currentTimeMillis() + "-" + gIdx : gid);
      cleanG.put("name", gName);
      cleanG.put("required", g.path("required").asBoolean(false));
      cleanG.put("multiSelect", g.path("multiSelect").asBoolean(false));
      cleanG.set("choices", choicesOut);
      out.add(cleanG);
      gIdx++;
    }
    return out;
  }

  private void applyComboOfferIfPresent(ObjectNode item, JsonNode comboNode, int fallbackPrice) {
    if (comboNode == null || !comboNode.isObject()) return;
    String addonName = comboNode.path("addonName").asText("").trim();
    if (addonName.isEmpty()) return;
    ObjectNode combo = objectMapper.createObjectNode();
    String title = comboNode.path("title").asText("").trim();
    String subtitle = comboNode.path("subtitle").asText("").trim();
    String icon = comboNode.path("icon").asText("").trim();
    combo.put("title", title.isEmpty() ? "Pair with " + addonName : title);
    combo.put("subtitle", subtitle.isEmpty() ? "Combo Deal" : subtitle);
    combo.put("addonName", addonName);
    combo.put("addonPrice", Math.max(0, comboNode.path("addonPrice").asInt(0)));
    combo.put("bundlePrice", Math.max(1, comboNode.path("bundlePrice").asInt(fallbackPrice)));
    combo.put("icon", icon.isEmpty() ? "local_cafe" : icon);
    item.set("comboOffer", combo);
  }

  private ArrayNode ensureArray(ObjectNode parent, String field) {
    JsonNode existing = parent.get(field);
    if (existing != null && existing.isArray()) return (ArrayNode) existing;
    ArrayNode arr = objectMapper.createArrayNode();
    parent.set(field, arr);
    return arr;
  }

  private ObjectNode ensureObject(ObjectNode parent, String field) {
    JsonNode existing = parent.get(field);
    if (existing != null && existing.isObject()) return (ObjectNode) existing;
    ObjectNode obj = objectMapper.createObjectNode();
    parent.set(field, obj);
    return obj;
  }

  private ObjectNode findById(ArrayNode arr, String id) {
    for (JsonNode n : arr) {
      if (n.isObject() && id.equals(n.path("id").asText(""))) return (ObjectNode) n;
    }
    return null;
  }

  private int findIndexById(ArrayNode arr, String id) {
    for (int i = 0; i < arr.size(); i++) {
      if (arr.get(i).isObject() && id.equals(arr.get(i).path("id").asText(""))) return i;
    }
    return -1;
  }

  private String shortUid() {
    return UUID.randomUUID().toString().substring(0, 4);
  }
}
