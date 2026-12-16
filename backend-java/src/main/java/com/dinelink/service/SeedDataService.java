package com.dinelink.service;

import com.dinelink.entity.TenantEntity;
import com.dinelink.repository.TenantRepository;
import com.dinelink.security.TenantAuthService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.io.InputStream;
import java.util.Map;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SeedDataService {

  private static final TypeReference<Map<String, Object>> MAP_TYPE = new TypeReference<>() {};

  private final ObjectMapper objectMapper;
  private final TenantRepository tenantRepository;
  private final ObjectNode baseSeedTemplate;

  public SeedDataService(ObjectMapper objectMapper, TenantRepository tenantRepository) {
    this.objectMapper = objectMapper;
    this.tenantRepository = tenantRepository;
    this.baseSeedTemplate = loadSeedTemplate(objectMapper);
  }

  private static ObjectNode loadSeedTemplate(ObjectMapper mapper) {
    ClassPathResource res = new ClassPathResource("seed/default-tenant-state.json");
    try (InputStream in = res.getInputStream()) {
      return (ObjectNode) mapper.readTree(in);
    } catch (IOException ex) {
      throw new IllegalStateException("Failed to load seed/default-tenant-state.json", ex);
    }
  }

  @EventListener(ApplicationReadyEvent.class)
  @Transactional
  public void seedDefaultTenantIfMissing() {
    if (tenantRepository.existsById(TenantAuthService.DEFAULT_TENANT_SLUG)) {
      return;
    }
    long now = System.currentTimeMillis();
    TenantEntity entity = new TenantEntity();
    entity.setSlug(TenantAuthService.DEFAULT_TENANT_SLUG);
    entity.setName("Cafe Nook & Palma");
    entity.setTagline("All-Day Artisanal Dining & Poolside Cabana Service");
    entity.setCurrencySymbol("₹");
    entity.setPasscodeHash(null);
    entity.setOwnerName("Cafe Nook Team");
    entity.setOwnerEmail("hello@cafenook.local");
    entity.setCity("Bengaluru");
    entity.setCountry("India");
    entity.setPlan("enterprise");
    entity.setBillingCycle("annual");
    entity.setStatus("active");
    entity.setExpiresAt(null);
    entity.setMaxZones(10);
    entity.setMaxTables(100);
    entity.setCreatedAt(now);
    entity.setUpdatedAt(now);

    ObjectNode state = createDefaultCafeNookState(now);
    entity.setStateJson(toMap(state));
    tenantRepository.save(entity);
  }

  public ObjectNode createDefaultCafeNookState(long createdAt) {
    ObjectNode state = baseSeedTemplate.deepCopy();
    ObjectNode tenant = objectMapper.createObjectNode();
    tenant.put("slug", TenantAuthService.DEFAULT_TENANT_SLUG);
    tenant.put("name", "Cafe Nook & Palma");
    tenant.put("tagline", "All-Day Artisanal Dining & Poolside Cabana Service");
    tenant.put("currencySymbol", "₹");
    tenant.put("createdAt", createdAt);
    state.set("tenant", tenant);
    return state;
  }

  public ObjectNode createTenantStarterState(
      String name, String slug, String currencySymbol, long createdAt) {
    ObjectNode base = baseSeedTemplate.deepCopy();
    ObjectNode state = objectMapper.createObjectNode();

    ObjectNode tenantSummary = objectMapper.createObjectNode();
    tenantSummary.put("slug", slug);
    tenantSummary.put("name", name);
    tenantSummary.put("tagline", "Digital QR Menu & Live Table Service");
    tenantSummary.put("currencySymbol", currencySymbol);
    tenantSummary.put("createdAt", createdAt);
    state.set("tenant", tenantSummary);

    String floorId = "fl-main-1";
    String roomId = "rm-main-1";
    ArrayNode floors = objectMapper.createArrayNode();
    ObjectNode floor = objectMapper.createObjectNode();
    floor.put("id", floorId);
    floor.put("name", "Ground Floor");
    floor.put("level", "G");
    floor.put("description", name + " primary dining floor");
    floors.add(floor);

    ArrayNode rooms = objectMapper.createArrayNode();
    ObjectNode room = objectMapper.createObjectNode();
    room.put("id", roomId);
    room.put("floorId", floorId);
    room.put("name", "Main Dining Room");
    room.put("description", "Primary indoor seating");
    rooms.add(room);

    ArrayNode tables = objectMapper.createArrayNode();
    for (int i = 1; i <= 4; i++) {
      ObjectNode tb = objectMapper.createObjectNode();
      tb.put("id", "t" + i);
      tb.put("code", "T" + i);
      tb.put("name", "Table " + i);
      tb.put("subtitle", "Main Dining Room");
      tb.put("floorId", floorId);
      tb.put("roomId", roomId);
      tb.put("seats", i % 2 == 0 ? 4 : 2);
      tables.add(tb);
    }

    ObjectNode diningZone = objectMapper.createObjectNode();
    diningZone.put("id", "dining");
    diningZone.put("venueName", name);
    diningZone.put("venueSlug", slug);
    diningZone.put("zoneLabel", "Main Dining");
    diningZone.put("currencySymbol", currencySymbol);
    diningZone.put("defaultTableId", "t1");
    diningZone.set("floors", floors);
    diningZone.set("rooms", rooms);
    diningZone.set("tables", tables);
    diningZone.set("pagerButtons", base.path("zones").path("dining").path("pagerButtons").deepCopy());
    diningZone.put("presetName", "Full-Service Restaurant");
    diningZone.put("kotTarget", "Kitchen");
    diningZone.put("openStatus", "Open Now");
    diningZone.put("subHeaderSuffix", "Freshly prepared to order");
    diningZone.put("supportsRoomCharge", false);
    diningZone.put("menuTemplate", "dining");

    ObjectNode zones = objectMapper.createObjectNode();
    zones.set("dining", diningZone);
    state.set("zones", zones);

    ArrayNode starterMenu = objectMapper.createArrayNode();
    int added = 0;
    for (JsonNode item : base.path("menuItems")) {
      if (item.isObject() && "dining".equals(item.path("zoneId").asText(""))) {
        ObjectNode copy = ((ObjectNode) item).deepCopy();
        copy.put("id", slug + "-" + copy.path("id").asText("dish-" + added));
        copy.put("zoneId", "dining");
        copy.set("reviews", objectMapper.createArrayNode());
        copy.put("orderedToday", 0);
        copy.put("viewsCount", 0);
        starterMenu.add(copy);
        if (++added >= 4) break;
      }
    }
    state.set("menuItems", starterMenu);
    state.set("tags", base.path("tags").deepCopy());
    state.set("promotions", objectMapper.createArrayNode());
    state.set("pings", objectMapper.createArrayNode());
    state.set("orders", objectMapper.createArrayNode());
    state.set("schedules", base.path("schedules").deepCopy());

    ObjectNode announcement = objectMapper.createObjectNode();
    announcement.put(
        "text", "Welcome to " + name + "! Scan, order, or tap for instant table service.");
    announcement.put("active", true);
    announcement.put("updatedAt", "Just now");
    state.set("announcement", announcement);

    state.set("vouchers", objectMapper.createArrayNode());

    ObjectNode settings = (ObjectNode) base.path("settings").deepCopy();
    settings.put("webhookUrl", "");
    state.set("settings", settings);

    ObjectNode analytics = objectMapper.createObjectNode();
    analytics.put("upsellLiftAmount", 0);
    analytics.put("upsellAttachPercent", 0);
    analytics.put("avgResponseSeconds", 0);
    analytics.put("resolvedCount", 0);
    analytics.put("totalResponseSeconds", 0);
    analytics.set("peakHours", objectMapper.createArrayNode());
    state.set("analytics", analytics);

    state.set("webhookEvents", objectMapper.createArrayNode());
    state.set("tableSessions", objectMapper.createObjectNode());
    return state;
  }

  public ObjectNode sanitizePublicState(ObjectNode fullState) {
    return sanitizePublicState(fullState, null);
  }

  public ObjectNode sanitizePublicState(ObjectNode fullState, String qrTableId) {
    ObjectNode pub = fullState.deepCopy();
    if (pub.has("settings") && pub.get("settings").isObject()) {
      ((ObjectNode) pub.get("settings")).put("webhookUrl", "");
    }
    pub.set("webhookEvents", objectMapper.createArrayNode());

    if (qrTableId != null && !qrTableId.isBlank()) {
      ArrayNode filteredOrders = objectMapper.createArrayNode();
      if (pub.path("orders").isArray()) {
        for (JsonNode o : pub.path("orders")) {
          if (qrTableId.equals(o.path("tableId").asText(""))) {
            filteredOrders.add(o);
          }
        }
      }
      pub.set("orders", filteredOrders);

      ArrayNode filteredPings = objectMapper.createArrayNode();
      if (pub.path("pings").isArray()) {
        for (JsonNode p : pub.path("pings")) {
          if (qrTableId.equals(p.path("tableId").asText(""))) {
            filteredPings.add(p);
          }
        }
      }
      pub.set("pings", filteredPings);
    }

    int avgResp = pub.path("analytics").path("avgResponseSeconds").asInt(0);
    ObjectNode cleanAnalytics = objectMapper.createObjectNode();
    cleanAnalytics.put("upsellLiftAmount", 0);
    cleanAnalytics.put("upsellAttachPercent", 0);
    cleanAnalytics.put("avgResponseSeconds", avgResp);
    cleanAnalytics.put("resolvedCount", 0);
    cleanAnalytics.put("totalResponseSeconds", 0);
    cleanAnalytics.set("peakHours", objectMapper.createArrayNode());
    pub.set("analytics", cleanAnalytics);
    return pub;
  }

  public ObjectNode toObjectNode(Map<String, Object> map) {
    return objectMapper.valueToTree(map);
  }

  public Map<String, Object> toMap(ObjectNode node) {
    return objectMapper.convertValue(node, MAP_TYPE);
  }
}
