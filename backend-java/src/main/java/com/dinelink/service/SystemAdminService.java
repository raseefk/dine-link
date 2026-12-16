package com.dinelink.service;

import com.dinelink.entity.StaffUserEntity;
import com.dinelink.entity.TenantEntity;
import com.dinelink.repository.StaffUserRepository;
import com.dinelink.repository.TenantAuditEventRepository;
import com.dinelink.repository.TenantOrderRepository;
import com.dinelink.repository.TenantRepository;
import com.dinelink.security.QrCryptoService;
import com.dinelink.security.SystemAdminAuthService;
import com.dinelink.security.TenantAuthService;
import com.dinelink.security.UrlValidationService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.Comparator;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class SystemAdminService {

  private static final long THIRTY_DAYS_MS = 30L * 24 * 60 * 60 * 1000;

  private final TenantRepository tenantRepository;
  private final StaffUserRepository staffUserRepository;
  private final TenantOrderRepository orderRepository;
  private final TenantAuditEventRepository auditRepository;
  private final TenantAuthService tenantAuthService;
  private final QrCryptoService qrCryptoService;
  private final SeedDataService seedDataService;
  private final SseHubService sseHubService;
  private final UrlValidationService urlValidation;
  private final ObjectMapper objectMapper;

  public SystemAdminService(
      TenantRepository tenantRepository,
      StaffUserRepository staffUserRepository,
      TenantOrderRepository orderRepository,
      TenantAuditEventRepository auditRepository,
      TenantAuthService tenantAuthService,
      QrCryptoService qrCryptoService,
      SeedDataService seedDataService,
      SseHubService sseHubService,
      UrlValidationService urlValidation,
      ObjectMapper objectMapper) {
    this.tenantRepository = tenantRepository;
    this.staffUserRepository = staffUserRepository;
    this.orderRepository = orderRepository;
    this.auditRepository = auditRepository;
    this.tenantAuthService = tenantAuthService;
    this.qrCryptoService = qrCryptoService;
    this.seedDataService = seedDataService;
    this.sseHubService = sseHubService;
    this.urlValidation = urlValidation;
    this.objectMapper = objectMapper;
  }

  @Transactional(readOnly = true)
  public ArrayNode listAllTenants() {
    List<TenantEntity> all = tenantRepository.findAllByOrderByCreatedAtAsc();
    all.sort(Comparator.comparingLong(TenantEntity::getCreatedAt).reversed());
    ArrayNode arr = objectMapper.createArrayNode();
    for (TenantEntity t : all) {
      arr.add(toAdminRecord(t));
    }
    return arr;
  }

  @Transactional
  public ObjectNode onboardTenant(ObjectNode body) {
    String name = trimMax(body.path("name").asText(""), 80);
    if (name.length() < 2) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Restaurant / tenant name must be at least 2 characters.");
    }
    String passcode = body.path("staffPasscode").asText("").trim();
    if (passcode.length() < 6 || passcode.length() > 64) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Initial staff password must be between 6 and 64 characters.");
    }
    String rawSlug = body.path("slug").asText("");
    String slug = urlValidation.sanitizeSlug(!rawSlug.isBlank() ? rawSlug : name);
    if (slug.length() < 2) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Provide a valid URL slug (letters, numbers, hyphens).");
    }
    if (tenantRepository.existsById(slug)) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "Tenant URL slug \"" + slug + "\" already exists.");
    }

    String rawOwnerUser = body.path("ownerUsername").asText("");
    String ownerUsername = SystemAdminAuthService.normalizeUsername(rawOwnerUser);
    if (ownerUsername.isEmpty()) {
      ownerUsername = slug.replace("-", "_") + "_owner";
    }
    if (!SystemAdminAuthService.isValidUsername(ownerUsername)) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST,
          "Owner username must be 3-64 characters (letters, numbers, dot, underscore, hyphen).");
    }
    if (staffUserRepository.existsByUsernameIgnoreCase(ownerUsername)) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "Username \"" + ownerUsername + "\" is already assigned to another restaurant.");
    }

    String ownerEmail = trimMax(body.path("ownerEmail").asText(""), 160).toLowerCase(Locale.ROOT);
    String ownerName = trimMax(body.path("ownerName").asText(""), 120);
    if (ownerName.isEmpty()) ownerName = name + " Owner";

    String currency = trimMax(body.path("currencySymbol").asText("₹"), 4);
    if (currency.isEmpty()) currency = "₹";
    String tagline = trimMax(body.path("tagline").asText(""), 160);

    long now = System.currentTimeMillis();
    ObjectNode starter = seedDataService.createTenantStarterState(name, slug, currency, now);
    if (!tagline.isEmpty() && starter.has("tenant") && starter.get("tenant").isObject()) {
      ((ObjectNode) starter.get("tenant")).put("tagline", tagline);
    }

    String passwordHash = tenantAuthService.hashPasscode(passcode);

    TenantEntity entity = new TenantEntity();
    entity.setSlug(slug);
    entity.setName(name);
    entity.setTagline(tagline.isEmpty() ? "Digital QR Menu & Live Table Service" : tagline);
    entity.setCurrencySymbol(currency);
    entity.setPasscodeHash(passwordHash);
    entity.setOwnerName(ownerName);
    entity.setOwnerEmail(ownerEmail);
    entity.setOwnerPhone(trimMax(body.path("ownerPhone").asText(""), 48));
    entity.setCity(trimMax(body.path("city").asText(""), 80));
    entity.setCountry(trimMax(body.path("country").asText(""), 80));
    entity.setAddress(trimMax(body.path("address").asText(""), 255));
    entity.setTaxId(trimMax(body.path("taxId").asText(""), 80));
    entity.setPlan(normalizePlan(body.path("plan").asText("trial")));
    entity.setBillingCycle(normalizeBilling(body.path("billingCycle").asText("monthly")));

    String status =
        "suspended".equalsIgnoreCase(body.path("status").asText("active")) ? "suspended" : "active";
    entity.setStatus(status);
    entity.setSuspendedAt("suspended".equals(status) ? now : null);
    entity.setSuspendedReason("");

    if (body.has("expiresAt")) {
      entity.setExpiresAt(
          body.get("expiresAt").isNull() ? null : Math.max(1L, body.get("expiresAt").asLong()));
    } else {
      entity.setExpiresAt(now + THIRTY_DAYS_MS);
    }

    entity.setMaxZones(clamp(body.path("maxZones").asInt(4), 1, 50));
    entity.setMaxTables(clamp(body.path("maxTables").asInt(40), 1, 500));
    entity.setNotes(trimMax(body.path("notes").asText(""), 600));
    entity.setCreatedAt(now);
    entity.setUpdatedAt(now);
    entity.setStateJson(seedDataService.toMap(starter));

    tenantRepository.save(entity);

    // Create the tenant-mapped primary owner staff account
    StaffUserEntity ownerUser = new StaffUserEntity();
    ownerUser.setId("usr-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
    ownerUser.setUsername(ownerUsername);
    ownerUser.setEmail(ownerEmail.isEmpty() ? null : ownerEmail);
    ownerUser.setName(ownerName);
    ownerUser.setRole("owner");
    ownerUser.setTenantSlug(slug);
    ownerUser.setPasswordHash(passwordHash);
    ownerUser.setCreatedAt(now);
    staffUserRepository.save(ownerUser);

    return toAdminRecord(entity);
  }

  @Transactional
  public ObjectNode updateTenant(String rawSlug, ObjectNode body) {
    TenantEntity entity = lockTenantOrThrow(rawSlug);

    if (body.has("name") && trimMax(body.path("name").asText(""), 80).length() >= 2) {
      entity.setName(trimMax(body.path("name").asText(""), 80));
    }
    if (body.has("tagline")) entity.setTagline(trimMax(body.path("tagline").asText(""), 160));
    if (body.has("currencySymbol") && !body.path("currencySymbol").asText("").isBlank()) {
      entity.setCurrencySymbol(trimMax(body.path("currencySymbol").asText("₹"), 4));
    }
    if (body.has("ownerName")) entity.setOwnerName(trimMax(body.path("ownerName").asText(""), 120));
    if (body.has("ownerEmail")) entity.setOwnerEmail(trimMax(body.path("ownerEmail").asText(""), 160));
    if (body.has("ownerPhone")) entity.setOwnerPhone(trimMax(body.path("ownerPhone").asText(""), 48));
    if (body.has("city")) entity.setCity(trimMax(body.path("city").asText(""), 80));
    if (body.has("country")) entity.setCountry(trimMax(body.path("country").asText(""), 80));
    if (body.has("address")) entity.setAddress(trimMax(body.path("address").asText(""), 255));
    if (body.has("taxId")) entity.setTaxId(trimMax(body.path("taxId").asText(""), 80));
    if (body.has("plan")) entity.setPlan(normalizePlan(body.path("plan").asText(entity.getPlan())));
    if (body.has("billingCycle")) {
      entity.setBillingCycle(normalizeBilling(body.path("billingCycle").asText(entity.getBillingCycle())));
    }
    if (body.has("expiresAt")) {
      JsonNode exp = body.get("expiresAt");
      entity.setExpiresAt(exp.isNull() ? null : Math.max(1L, exp.asLong()));
    }
    if (body.has("maxZones")) entity.setMaxZones(clamp(body.path("maxZones").asInt(4), 1, 50));
    if (body.has("maxTables")) entity.setMaxTables(clamp(body.path("maxTables").asInt(40), 1, 500));
    if (body.has("notes")) entity.setNotes(trimMax(body.path("notes").asText(""), 600));

    entity.setUpdatedAt(System.currentTimeMillis());
    syncTenantNodeInState(entity);
    tenantRepository.save(entity);

    if ("expired".equals(entity.computeEffectiveStatus())) {
      tenantAuthService.revokeAllForTenant(entity.getSlug());
      sseHubService.disconnectTenant(
          entity.getSlug(),
          buildBlockNotice(entity, "TENANT_EXPIRED", "Subscription has expired."));
    }
    return toAdminRecord(entity);
  }

  @Transactional
  public ObjectNode updateStatus(String rawSlug, ObjectNode body) {
    TenantEntity entity = lockTenantOrThrow(rawSlug);
    String next = body.path("status").asText("").trim().toLowerCase();
    if (!"active".equals(next) && !"suspended".equals(next)) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Status must be \"active\" or \"suspended\".");
    }
    entity.setStatus(next);
    entity.setUpdatedAt(System.currentTimeMillis());
    if ("suspended".equals(next)) {
      entity.setSuspendedAt(System.currentTimeMillis());
      entity.setSuspendedReason(trimMax(body.path("reason").asText(""), 200));
      tenantAuthService.revokeAllForTenant(entity.getSlug());
      sseHubService.disconnectTenant(
          entity.getSlug(),
          buildBlockNotice(
              entity,
              "TENANT_SUSPENDED",
              "Service for " + entity.getName() + " has been paused by the platform administrator."));
    } else {
      entity.setSuspendedAt(null);
      entity.setSuspendedReason("");
    }
    syncTenantNodeInState(entity);
    tenantRepository.save(entity);
    return toAdminRecord(entity);
  }

  @Transactional
  public ObjectNode resetPasscode(String rawSlug, ObjectNode body) {
    TenantEntity entity = lockTenantOrThrow(rawSlug);
    String passcode = body.path("passcode").asText("").trim();
    if (passcode.length() < 6 || passcode.length() > 64) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "New staff password must be between 6 and 64 characters.");
    }
    String newHash = tenantAuthService.hashPasscode(passcode);
    entity.setPasscodeHash(newHash);
    entity.setUpdatedAt(System.currentTimeMillis());
    tenantRepository.save(entity);

    // Sync primary owner staff user password (or create one if missing)
    List<StaffUserEntity> users = staffUserRepository.findByTenantSlugOrderByCreatedAtAsc(entity.getSlug());
    if (!users.isEmpty()) {
      StaffUserEntity primary =
          users.stream().filter(u -> "owner".equals(u.getRole())).findFirst().orElse(users.get(0));
      primary.setPasswordHash(newHash);
      staffUserRepository.save(primary);
    } else {
      String ownerUsername = entity.getSlug().replace("-", "_") + "_owner";
      if (!staffUserRepository.existsByUsernameIgnoreCase(ownerUsername)) {
        StaffUserEntity ownerUser = new StaffUserEntity();
        ownerUser.setId("usr-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
        ownerUser.setUsername(ownerUsername);
        ownerUser.setEmail(entity.getOwnerEmail().isBlank() ? null : entity.getOwnerEmail().toLowerCase(Locale.ROOT));
        ownerUser.setName(!entity.getOwnerName().isBlank() ? entity.getOwnerName() : entity.getName() + " Owner");
        ownerUser.setRole("owner");
        ownerUser.setTenantSlug(entity.getSlug());
        ownerUser.setPasswordHash(newHash);
        ownerUser.setCreatedAt(System.currentTimeMillis());
        staffUserRepository.save(ownerUser);
      }
    }

    tenantAuthService.revokeAllForTenant(entity.getSlug());
    return toAdminRecord(entity);
  }

  @Transactional(readOnly = true)
  public ArrayNode listStaffUsers(String rawSlug) {
    String slug = urlValidation.sanitizeSlug(rawSlug);
    if (!tenantRepository.existsById(slug)) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Tenant not found.");
    }
    ArrayNode arr = objectMapper.createArrayNode();
    for (StaffUserEntity u : staffUserRepository.findByTenantSlugOrderByCreatedAtAsc(slug)) {
      arr.add(toUserSummary(u));
    }
    return arr;
  }

  @Transactional
  public ObjectNode addStaffUser(String rawSlug, ObjectNode body) {
    TenantEntity entity = lockTenantOrThrow(rawSlug);
    String rawUser = body.has("username") ? body.path("username").asText("") : body.path("email").asText("");
    String username = SystemAdminAuthService.normalizeUsername(rawUser);
    String email = trimMax(body.path("email").asText(""), 160).toLowerCase(Locale.ROOT);
    String name = trimMax(body.path("name").asText(""), 120);
    String password = body.path("password").asText("").trim();
    String role = normalizeStaffRole(body.path("role").asText("staff"));

    if (!SystemAdminAuthService.isValidUsername(username)) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST,
          "Username must be 3-64 characters (letters, numbers, dot, underscore, hyphen).");
    }
    if (name.isEmpty()) name = username;
    if (password.length() < 6 || password.length() > 64) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password must be between 6 and 64 characters.");
    }
    if (staffUserRepository.existsByUsernameIgnoreCase(username)) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "Username \"" + username + "\" is already assigned to a restaurant.");
    }

    StaffUserEntity user = new StaffUserEntity();
    user.setId("usr-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
    user.setUsername(username);
    user.setEmail(email.isEmpty() ? null : email);
    user.setName(name);
    user.setRole(role);
    user.setTenantSlug(entity.getSlug());
    user.setPasswordHash(tenantAuthService.hashPasscode(password));
    user.setCreatedAt(System.currentTimeMillis());
    staffUserRepository.save(user);

    return toUserSummary(user);
  }

  @Transactional
  public ObjectNode deleteStaffUser(String rawSlug, String userId) {
    TenantEntity entity = lockTenantOrThrow(rawSlug);
    StaffUserEntity user =
        staffUserRepository
            .findById(userId)
            .filter(u -> entity.getSlug().equals(u.getTenantSlug()))
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Staff user not found."));
    tenantAuthService.revokeByUserId(user.getId());
    staffUserRepository.delete(user);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("deletedUserId", userId);
    return res;
  }

  @Transactional
  public ObjectNode impersonateTenant(String rawSlug) {
    TenantEntity entity = lockTenantOrThrow(rawSlug);
    if (!"active".equals(entity.computeEffectiveStatus())) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "Activate or renew this tenant before launching its live staff workspace.");
    }
    List<StaffUserEntity> users = staffUserRepository.findByTenantSlugOrderByCreatedAtAsc(entity.getSlug());
    StaffUserEntity primary =
        users.stream().filter(u -> "owner".equals(u.getRole())).findFirst().orElse(users.isEmpty() ? null : users.get(0));
    String token = tenantAuthService.issueStaffToken(entity.getSlug(), primary);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("tenantSlug", entity.getSlug());
    res.put("tenantName", entity.getName());
    res.put("token", token);
    if (primary != null) {
      res.set("user", toUserSummary(primary));
    }
    return res;
  }

  @Transactional(readOnly = true)
  public ObjectNode mintPreviewQr(String rawSlug) {
    String slug = urlValidation.sanitizeSlug(rawSlug);
    TenantEntity entity =
        tenantRepository
            .findById(slug)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Tenant not found."));
    ObjectNode state = seedDataService.toObjectNode(entity.getStateJson());
    JsonNode zones = state.path("zones");
    Iterator<String> names = zones.fieldNames();
    String firstZoneId = names.hasNext() ? names.next() : "dining";
    JsonNode zone = zones.path(firstZoneId);
    String firstTableId = zone.path("defaultTableId").asText("");
    if (firstTableId.isEmpty() && zone.path("tables").isArray() && !zone.path("tables").isEmpty()) {
      firstTableId = zone.path("tables").get(0).path("id").asText("t1");
    }
    if (firstTableId.isEmpty()) firstTableId = "t1";

    String token = qrCryptoService.encryptQrToken(entity.getSlug(), firstZoneId, firstTableId);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("token", token);
    res.put("path", "/q/" + token);
    res.put("tenantSlug", entity.getSlug());
    res.put("zoneId", firstZoneId);
    res.put("tableId", firstTableId);
    return res;
  }

  @Transactional
  public ObjectNode resetTenantData(String rawSlug) {
    TenantEntity entity = lockTenantOrThrow(rawSlug);
    ObjectNode fresh =
        TenantAuthService.DEFAULT_TENANT_SLUG.equals(entity.getSlug())
            ? seedDataService.createDefaultCafeNookState(entity.getCreatedAt())
            : seedDataService.createTenantStarterState(
                entity.getName(), entity.getSlug(), entity.getCurrencySymbol(), entity.getCreatedAt());
    orderRepository.deleteByTenantSlug(entity.getSlug());
    auditRepository.deleteByTenantSlug(entity.getSlug());
    entity.setStateJson(seedDataService.toMap(fresh));
    entity.setUpdatedAt(System.currentTimeMillis());
    syncTenantNodeInState(entity);
    tenantRepository.save(entity);
    sseHubService.broadcast(entity.getSlug(), fresh);
    return toAdminRecord(entity);
  }

  @Transactional
  public ObjectNode deleteTenant(String rawSlug) {
    TenantEntity entity = lockTenantOrThrow(rawSlug);
    if (tenantRepository.count() <= 1) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Cannot delete the last remaining restaurant on the platform.");
    }
    String slug = entity.getSlug();
    tenantAuthService.revokeAllForTenant(slug);
    staffUserRepository.deleteByTenantSlug(slug);
    sseHubService.disconnectTenant(
        slug, buildBlockNotice(entity, "TENANT_SUSPENDED", "This workspace has been removed."));
    tenantRepository.delete(entity);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("deletedSlug", slug);
    return res;
  }

  public ObjectNode toAdminRecord(TenantEntity t) {
    ObjectNode state = seedDataService.toObjectNode(t.getStateJson());
    String effStatus = t.computeEffectiveStatus();

    int zonesCount = 0;
    int tablesCount = 0;
    JsonNode zonesNode = state.path("zones");
    if (zonesNode.isObject()) {
      Iterator<JsonNode> it = zonesNode.elements();
      while (it.hasNext()) {
        JsonNode z = it.next();
        zonesCount++;
        JsonNode tbs = z.path("tables");
        if (tbs.isArray()) tablesCount += tbs.size();
      }
    }

    int totalOrders = 0;
    int unpaidOrders = 0;
    int totalRevenue = 0;
    JsonNode ordersNode = state.path("orders");
    if (ordersNode.isArray()) {
      totalOrders = ordersNode.size();
      for (JsonNode o : ordersNode) {
        totalRevenue += o.path("totalAmount").asInt(0);
        if (!"paid".equals(o.path("paymentStatus").asText(""))) unpaidOrders++;
      }
    }

    List<StaffUserEntity> users = staffUserRepository.findByTenantSlugOrderByCreatedAtAsc(t.getSlug());
    ArrayNode usersArr = objectMapper.createArrayNode();
    for (StaffUserEntity u : users) {
      usersArr.add(toUserSummary(u));
    }

    ObjectNode metrics = objectMapper.createObjectNode();
    metrics.put("zonesCount", zonesCount);
    metrics.put("tablesCount", tablesCount);
    metrics.put("menuItemsCount", state.path("menuItems").isArray() ? state.path("menuItems").size() : 0);
    metrics.put("activePingsCount", state.path("pings").isArray() ? state.path("pings").size() : 0);
    metrics.put("totalOrdersCount", totalOrders);
    metrics.put("unpaidOrdersCount", unpaidOrders);
    metrics.put("totalRevenue", totalRevenue);
    metrics.put("hasStaffPasscode", !users.isEmpty() || !"unconfigured".equals(tenantAuthService.getAuthSource(t)));

    ObjectNode node = objectMapper.createObjectNode();
    node.put("slug", t.getSlug());
    node.put("name", t.getName());
    node.put("tagline", t.getTagline() != null ? t.getTagline() : "");
    node.put("currencySymbol", t.getCurrencySymbol());
    node.put("createdAt", t.getCreatedAt());
    node.put("updatedAt", t.getUpdatedAt());
    node.put("ownerName", t.getOwnerName());
    node.put("ownerEmail", t.getOwnerEmail());
    node.put("ownerPhone", t.getOwnerPhone());
    node.put("city", t.getCity());
    node.put("country", t.getCountry());
    node.put("address", t.getAddress());
    node.put("taxId", t.getTaxId());
    node.put("plan", t.getPlan());
    node.put("billingCycle", t.getBillingCycle());
    node.put("status", t.getStatus());
    node.put("effectiveStatus", effStatus);
    if (t.getExpiresAt() != null) {
      node.put("expiresAt", t.getExpiresAt());
      long days = (long) Math.ceil((t.getExpiresAt() - System.currentTimeMillis()) / 86_400_000.0);
      node.put("daysRemaining", days);
    } else {
      node.putNull("expiresAt");
      node.putNull("daysRemaining");
    }
    node.put("maxZones", t.getMaxZones());
    node.put("maxTables", t.getMaxTables());
    node.put("notes", t.getNotes());
    node.put("suspendedReason", t.getSuspendedReason());
    if (t.getSuspendedAt() != null) node.put("suspendedAt", t.getSuspendedAt());
    else node.putNull("suspendedAt");
    node.set("metrics", metrics);
    node.set("staffUsers", usersArr);
    return node;
  }

  private ObjectNode toUserSummary(StaffUserEntity u) {
    ObjectNode node = objectMapper.createObjectNode();
    node.put("id", u.getId());
    node.put("username", u.getUsername());
    if (u.getEmail() != null && !u.getEmail().isBlank()) {
      node.put("email", u.getEmail());
    }
    node.put("name", u.getName());
    node.put("role", u.getRole());
    node.put("tenantSlug", u.getTenantSlug());
    node.put("createdAt", u.getCreatedAt());
    return node;
  }

  private void syncTenantNodeInState(TenantEntity entity) {
    ObjectNode state = seedDataService.toObjectNode(entity.getStateJson());
    ObjectNode tNode = objectMapper.createObjectNode();
    tNode.put("slug", entity.getSlug());
    tNode.put("name", entity.getName());
    tNode.put("tagline", entity.getTagline() != null ? entity.getTagline() : "");
    tNode.put("currencySymbol", entity.getCurrencySymbol());
    tNode.put("createdAt", entity.getCreatedAt());
    tNode.put("status", entity.getStatus());
    tNode.put("effectiveStatus", entity.computeEffectiveStatus());
    tNode.put("plan", entity.getPlan());
    if (entity.getExpiresAt() != null) tNode.put("expiresAt", entity.getExpiresAt());
    else tNode.putNull("expiresAt");
    state.set("tenant", tNode);
    entity.setStateJson(seedDataService.toMap(state));
  }

  private ObjectNode buildBlockNotice(TenantEntity entity, String code, String message) {
    ObjectNode n = objectMapper.createObjectNode();
    n.put("code", code);
    n.put("tenantSlug", entity.getSlug());
    n.put("tenantName", entity.getName());
    n.put("message", message);
    if (!entity.getSuspendedReason().isBlank()) n.put("reason", entity.getSuspendedReason());
    if (entity.getExpiresAt() != null) n.put("expiresAt", entity.getExpiresAt());
    return n;
  }

  private TenantEntity lockTenantOrThrow(String rawSlug) {
    String slug = urlValidation.sanitizeSlug(rawSlug);
    return tenantRepository
        .findBySlugForUpdate(slug)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Tenant not found."));
  }

  private static String trimMax(String value, int max) {
    if (value == null) return "";
    String t = value.trim();
    return t.length() > max ? t.substring(0, max) : t;
  }

  private static int clamp(int val, int min, int max) {
    return Math.min(max, Math.max(min, val));
  }

  private static String normalizePlan(String raw) {
    return switch (raw == null ? "" : raw.trim().toLowerCase()) {
      case "starter", "pro", "enterprise" -> raw.trim().toLowerCase();
      default -> "trial";
    };
  }

  private static String normalizeBilling(String raw) {
    return switch (raw == null ? "" : raw.trim().toLowerCase()) {
      case "annual", "custom" -> raw.trim().toLowerCase();
      default -> "monthly";
    };
  }

  private static String normalizeStaffRole(String raw) {
    return switch (raw == null ? "" : raw.trim().toLowerCase()) {
      case "owner", "manager" -> raw.trim().toLowerCase();
      default -> "staff";
    };
  }
}
