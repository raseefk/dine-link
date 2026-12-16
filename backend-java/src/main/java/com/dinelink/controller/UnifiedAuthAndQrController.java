package com.dinelink.controller;

import com.dinelink.entity.StaffSessionEntity;
import com.dinelink.entity.StaffUserEntity;
import com.dinelink.entity.TenantEntity;
import com.dinelink.repository.StaffUserRepository;
import com.dinelink.repository.TenantRepository;
import com.dinelink.security.QrCryptoService;
import com.dinelink.security.RateLimiterService;
import com.dinelink.security.SystemAdminAuthService;
import com.dinelink.security.TenantAuthService;
import com.dinelink.security.TenantSecurityFilter;
import com.dinelink.service.SeedDataService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Iterator;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Platform-level user-to-tenant authentication and AES-256-GCM encrypted QR token engine.
 * Logging in resolves the user's mapped restaurant tenant strictly on the server;
 * minting QR tokens derives tenantSlug exclusively from the authenticated session.
 */
@RestController
@RequestMapping("/api")
public class UnifiedAuthAndQrController {

  private final TenantRepository tenantRepository;
  private final StaffUserRepository staffUserRepository;
  private final TenantAuthService authService;
  private final QrCryptoService qrCryptoService;
  private final SeedDataService seedDataService;
  private final RateLimiterService rateLimiter;
  private final ObjectMapper objectMapper;

  public UnifiedAuthAndQrController(
      TenantRepository tenantRepository,
      StaffUserRepository staffUserRepository,
      TenantAuthService authService,
      QrCryptoService qrCryptoService,
      SeedDataService seedDataService,
      RateLimiterService rateLimiter,
      ObjectMapper objectMapper) {
    this.tenantRepository = tenantRepository;
    this.staffUserRepository = staffUserRepository;
    this.authService = authService;
    this.qrCryptoService = qrCryptoService;
    this.seedDataService = seedDataService;
    this.rateLimiter = rateLimiter;
    this.objectMapper = objectMapper;
  }

  // ==================== UNIFIED USER-TO-TENANT AUTH ====================

  @GetMapping("/auth/session")
  @Transactional(readOnly = true)
  public ObjectNode authSession(HttpServletRequest request) {
    Optional<StaffSessionEntity> sessionOpt = authService.getValidStaffSession(request, null);
    if (sessionOpt.isPresent()) {
      StaffSessionEntity session = sessionOpt.get();
      Optional<TenantEntity> tenantOpt = tenantRepository.findById(session.getTenantSlug());
      if (tenantOpt.isPresent() && "active".equals(tenantOpt.get().computeEffectiveStatus())) {
        TenantEntity tenant = tenantOpt.get();
        ObjectNode res = objectMapper.createObjectNode();
        res.put("authenticated", true);
        ObjectNode userNode = objectMapper.createObjectNode();
        userNode.put("id", session.getUserId() != null ? session.getUserId() : "impersonated");
        userNode.put(
            "username",
            session.getUserUsername() != null
                ? session.getUserUsername()
                : tenant.getSlug().replace("-", "_") + "_owner");
        if (session.getUserEmail() != null && !session.getUserEmail().isBlank()) {
          userNode.put("email", session.getUserEmail());
        }
        userNode.put("name", session.getUserName() != null ? session.getUserName() : tenant.getName() + " Staff");
        userNode.put("role", session.getUserRole() != null ? session.getUserRole() : "owner");
        userNode.put("tenantSlug", tenant.getSlug());
        res.set("user", userNode);
        res.set("tenant", toTenantSummary(tenant));
        return res;
      }
    }

    TenantEntity defaultTenant =
        tenantRepository.findById(TenantAuthService.DEFAULT_TENANT_SLUG).orElse(null);
    boolean needsSetup =
        defaultTenant != null
            && staffUserRepository.countByTenantSlug(defaultTenant.getSlug()) == 0
            && "unconfigured".equals(authService.getAuthSource(defaultTenant));

    ObjectNode res = objectMapper.createObjectNode();
    res.put("authenticated", false);
    res.put("needsFirstOwnerSetup", needsSetup);
    res.put("defaultOwnerUsername", "cafenook");
    return res;
  }

  @PostMapping("/auth/setup")
  @Transactional
  public ResponseEntity<ObjectNode> authSetup(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    String ip = TenantSecurityFilter.extractClientIp(request);
    if (!rateLimiter.allow("auth-setup:" + ip, 10, 5 * 60_000L)) {
      throw new ResponseStatusException(
          HttpStatus.TOO_MANY_REQUESTS, "Too many setup attempts. Please wait a few minutes.");
    }
    TenantEntity defaultTenant =
        tenantRepository
            .findBySlugForUpdate(TenantAuthService.DEFAULT_TENANT_SLUG)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Default restaurant not found."));

    if (staffUserRepository.countByTenantSlug(defaultTenant.getSlug()) > 0
        || !"unconfigured".equals(authService.getAuthSource(defaultTenant))) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "Default restaurant owner account is already configured.");
    }

    ObjectNode input = body != null ? body : objectMapper.createObjectNode();
    String rawUser = input.has("username") ? input.path("username").asText("") : input.path("email").asText("");
    String username = SystemAdminAuthService.normalizeUsername(rawUser);
    if (username.isEmpty()) username = "cafenook";
    String email = input.path("email").asText("").trim().toLowerCase(Locale.ROOT);
    String name = input.path("name").asText("").trim();
    String password = input.has("password")
        ? input.path("password").asText("").trim()
        : input.path("passcode").asText("").trim();
    if (name.isEmpty()) name = defaultTenant.getOwnerName().isBlank() ? "Restaurant Owner" : defaultTenant.getOwnerName();
    if (name.length() > 80) name = name.substring(0, 80);

    if (!SystemAdminAuthService.isValidUsername(username)) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST,
          "Username must be 3-64 characters (letters, numbers, dot, underscore, hyphen).");
    }
    if (password.length() < 6 || password.length() > 64) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Password must be between 6 and 64 characters.");
    }
    if (staffUserRepository.existsByUsernameIgnoreCase(username)) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "This username is already assigned to a restaurant.");
    }

    long now = System.currentTimeMillis();
    String hash = authService.hashPasscode(password);
    defaultTenant.setPasscodeHash(hash);
    if (!email.isEmpty()) defaultTenant.setOwnerEmail(email);
    defaultTenant.setOwnerName(name);
    defaultTenant.setUpdatedAt(now);
    tenantRepository.save(defaultTenant);

    StaffUserEntity user = new StaffUserEntity();
    user.setId("usr-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
    user.setUsername(username);
    user.setEmail(email.isEmpty() ? null : email);
    user.setName(name);
    user.setRole("owner");
    user.setTenantSlug(defaultTenant.getSlug());
    user.setPasswordHash(hash);
    user.setCreatedAt(now);
    staffUserRepository.save(user);

    String token = authService.issueStaffToken(defaultTenant.getSlug(), user);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("token", token);
    res.set("user", toUserSummary(user));
    res.set("tenant", toTenantSummary(defaultTenant));
    return ResponseEntity.status(HttpStatus.CREATED).body(res);
  }

  @PostMapping("/auth/login")
  @Transactional
  public ResponseEntity<ObjectNode> authLogin(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    String ip = TenantSecurityFilter.extractClientIp(request);
    if (!rateLimiter.allow("auth-login:" + ip, 12, 5 * 60_000L)) {
      throw new ResponseStatusException(
          HttpStatus.TOO_MANY_REQUESTS, "Too many login attempts. Please wait 5 minutes.");
    }

    ObjectNode input = body != null ? body : objectMapper.createObjectNode();
    String rawUser = input.has("username") ? input.path("username").asText("") : input.path("email").asText("");
    String username = SystemAdminAuthService.normalizeUsername(rawUser);
    String password = input.has("password")
        ? input.path("password").asText("").trim()
        : input.path("passcode").asText("").trim();
    if (username.isEmpty() || password.isEmpty()) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Username and password are required.");
    }

    Optional<StaffUserEntity> userOpt = staffUserRepository.findByUsernameIgnoreCase(username);
    if (userOpt.isEmpty()) {
      userOpt = staffUserRepository.findByEmailIgnoreCase(username);
    }

    if (userOpt.isEmpty()) {
      // Fallback for env STAFF_USERNAME + STAFF_PASSCODE on default tenant
      TenantEntity defaultTenant =
          tenantRepository.findById(TenantAuthService.DEFAULT_TENANT_SLUG).orElse(null);
      if (defaultTenant != null
          && authService.hasEnvStaffPasscode()
          && username.equals(authService.getEnvStaffUsername())
          && authService.verifyPasscode(defaultTenant, password)) {
        ResponseEntity<ObjectNode> blocked = checkTenantActiveOrError(defaultTenant);
        if (blocked != null) return blocked;
        StaffUserEntity envUser = new StaffUserEntity();
        envUser.setId("usr-cafe-nook-env");
        envUser.setUsername(authService.getEnvStaffUsername());
        envUser.setEmail(defaultTenant.getOwnerEmail());
        envUser.setName(defaultTenant.getOwnerName().isBlank() ? "Cafe Nook Owner" : defaultTenant.getOwnerName());
        envUser.setRole("owner");
        envUser.setTenantSlug(defaultTenant.getSlug());
        envUser.setCreatedAt(defaultTenant.getCreatedAt());
        String token = authService.issueStaffToken(defaultTenant.getSlug(), envUser);
        ObjectNode res = objectMapper.createObjectNode();
        res.put("ok", true);
        res.put("token", token);
        res.set("user", toUserSummary(envUser));
        res.set("tenant", toTenantSummary(defaultTenant));
        return ResponseEntity.ok(res);
      }
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid username or password.");
    }

    if (!authService.verifyPassword(password, userOpt.get().getPasswordHash())) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid username or password.");
    }

    StaffUserEntity user = userOpt.get();
    TenantEntity tenant =
        tenantRepository
            .findById(user.getTenantSlug())
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Assigned restaurant not found."));

    ResponseEntity<ObjectNode> blocked = checkTenantActiveOrError(tenant);
    if (blocked != null) return blocked;

    String token = authService.issueStaffToken(tenant.getSlug(), user);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("token", token);
    res.set("user", toUserSummary(user));
    res.set("tenant", toTenantSummary(tenant));
    return ResponseEntity.ok(res);
  }

  private ResponseEntity<ObjectNode> checkTenantActiveOrError(TenantEntity tenant) {
    String effStatus = tenant.computeEffectiveStatus();
    if ("suspended".equals(effStatus)) {
      ObjectNode err = objectMapper.createObjectNode();
      err.put("error", "Service for " + tenant.getName() + " is currently paused by the platform administrator.");
      err.put("code", "TENANT_SUSPENDED");
      err.put("tenantSlug", tenant.getSlug());
      err.put("tenantName", tenant.getName());
      if (!tenant.getSuspendedReason().isBlank()) err.put("reason", tenant.getSuspendedReason());
      return ResponseEntity.status(HttpStatus.FORBIDDEN).body(err);
    }
    if ("expired".equals(effStatus)) {
      ObjectNode err = objectMapper.createObjectNode();
      err.put("error", "Subscription for " + tenant.getName() + " has expired. Contact platform admin to renew.");
      err.put("code", "TENANT_EXPIRED");
      err.put("tenantSlug", tenant.getSlug());
      err.put("tenantName", tenant.getName());
      if (tenant.getExpiresAt() != null) err.put("expiresAt", tenant.getExpiresAt());
      return ResponseEntity.status(HttpStatus.FORBIDDEN).body(err);
    }
    return null;
  }

  @PostMapping("/auth/logout")
  @Transactional
  public ObjectNode authLogout(HttpServletRequest request) {
    authService.revokeToken(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    return res;
  }

  // ==================== ENCRYPTED QR MINTING & RESOLUTION ====================

  @PostMapping("/qr/mint")
  @Transactional(readOnly = true)
  public ObjectNode mintQr(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    StaffSessionEntity session =
        authService
            .getValidStaffSession(request, null)
            .orElseThrow(
                () ->
                    new ResponseStatusException(
                        HttpStatus.UNAUTHORIZED, "Staff authentication required to generate table QRs."));

    // Tenant slug comes EXCLUSIVELY from the authenticated staff session — never from client input
    String tenantSlug = session.getTenantSlug();
    TenantEntity tenant =
        tenantRepository
            .findById(tenantSlug)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Tenant not found."));
    if (!"active".equals(tenant.computeEffectiveStatus())) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Tenant subscription is not active.");
    }

    ObjectNode input = body != null ? body : objectMapper.createObjectNode();
    String zoneId = input.path("zoneId").asText("").trim();
    String tableId = input.path("tableId").asText("").trim();

    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    JsonNode zone = state.path("zones").path(zoneId);
    if (!zone.isObject()) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Zone not found in your restaurant.");
    }
    JsonNode table = findTable(zone, tableId);
    if (table == null) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Table not found in your restaurant.");
    }

    String token = qrCryptoService.encryptQrToken(tenantSlug, zoneId, tableId);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("token", token);
    res.put("path", "/q/" + token);
    res.put("tenantSlug", tenantSlug);
    res.put("zoneId", zoneId);
    res.put("tableId", tableId);
    return res;
  }

  @PostMapping("/qr/mint-batch")
  @Transactional(readOnly = true)
  public ObjectNode mintQrBatch(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    StaffSessionEntity session =
        authService
            .getValidStaffSession(request, null)
            .orElseThrow(
                () ->
                    new ResponseStatusException(
                        HttpStatus.UNAUTHORIZED, "Staff authentication required to generate table QRs."));

    String tenantSlug = session.getTenantSlug();
    TenantEntity tenant =
        tenantRepository
            .findById(tenantSlug)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Tenant not found."));
    if (!"active".equals(tenant.computeEffectiveStatus())) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Tenant subscription is not active.");
    }

    ObjectNode input = body != null ? body : objectMapper.createObjectNode();
    String zoneId = input.path("zoneId").asText("").trim();
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    JsonNode zone = state.path("zones").path(zoneId);
    if (!zone.isObject()) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Zone not found in your restaurant.");
    }

    ObjectNode tokens = objectMapper.createObjectNode();
    JsonNode requestedIds = input.path("tableIds");
    if (requestedIds.isArray() && !requestedIds.isEmpty()) {
      for (JsonNode idNode : requestedIds) {
        String tbId = idNode.asText("").trim();
        if (findTable(zone, tbId) != null) {
          String tok = qrCryptoService.encryptQrToken(tenantSlug, zoneId, tbId);
          ObjectNode entry = objectMapper.createObjectNode();
          entry.put("token", tok);
          entry.put("path", "/q/" + tok);
          tokens.set(tbId, entry);
        }
      }
    } else if (zone.path("tables").isArray()) {
      for (JsonNode tb : zone.path("tables")) {
        String tbId = tb.path("id").asText("");
        if (!tbId.isEmpty()) {
          String tok = qrCryptoService.encryptQrToken(tenantSlug, zoneId, tbId);
          ObjectNode entry = objectMapper.createObjectNode();
          entry.put("token", tok);
          entry.put("path", "/q/" + tok);
          tokens.set(tbId, entry);
        }
      }
    }

    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("tenantSlug", tenantSlug);
    res.put("zoneId", zoneId);
    res.set("tokens", tokens);
    return res;
  }

  @GetMapping("/qr/resolve/{token}")
  @Transactional(readOnly = true)
  public ResponseEntity<ObjectNode> resolveQr(@PathVariable("token") String token) {
    Optional<QrCryptoService.QrPayload> decodedOpt = qrCryptoService.decryptQrToken(token);
    if (decodedOpt.isEmpty()) {
      ObjectNode err = objectMapper.createObjectNode();
      err.put("error", "Invalid or tampered QR code. Please scan the QR code placed on your table.");
      err.put("code", "INVALID_QR_TOKEN");
      return ResponseEntity.status(HttpStatus.FORBIDDEN).body(err);
    }

    QrCryptoService.QrPayload payload = decodedOpt.get();
    Optional<TenantEntity> tenantOpt = tenantRepository.findById(payload.tenantSlug());
    if (tenantOpt.isEmpty()) {
      ObjectNode err = objectMapper.createObjectNode();
      err.put("error", "This table QR code is no longer active.");
      err.put("code", "QR_TABLE_NOT_FOUND");
      return ResponseEntity.status(HttpStatus.NOT_FOUND).body(err);
    }

    TenantEntity tenant = tenantOpt.get();
    String effStatus = tenant.computeEffectiveStatus();
    if ("suspended".equals(effStatus)) {
      ObjectNode err = objectMapper.createObjectNode();
      err.put("error", "Service for " + tenant.getName() + " is currently paused by the platform administrator.");
      err.put("code", "TENANT_SUSPENDED");
      err.put("tenantSlug", tenant.getSlug());
      err.put("tenantName", tenant.getName());
      if (!tenant.getSuspendedReason().isBlank()) err.put("reason", tenant.getSuspendedReason());
      return ResponseEntity.status(HttpStatus.FORBIDDEN).body(err);
    }
    if ("expired".equals(effStatus)) {
      ObjectNode err = objectMapper.createObjectNode();
      err.put("error", "Subscription for " + tenant.getName() + " has expired. Contact platform admin to renew.");
      err.put("code", "TENANT_EXPIRED");
      err.put("tenantSlug", tenant.getSlug());
      err.put("tenantName", tenant.getName());
      if (tenant.getExpiresAt() != null) err.put("expiresAt", tenant.getExpiresAt());
      return ResponseEntity.status(HttpStatus.FORBIDDEN).body(err);
    }

    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    JsonNode zone = state.path("zones").path(payload.zoneId());
    JsonNode table = zone.isObject() ? findTable(zone, payload.tableId()) : null;
    if (!zone.isObject() || table == null) {
      ObjectNode err = objectMapper.createObjectNode();
      err.put("error", "This table QR code is outdated. Please ask your server for assistance.");
      err.put("code", "QR_TABLE_NOT_FOUND");
      return ResponseEntity.status(HttpStatus.NOT_FOUND).body(err);
    }

    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("token", token);
    res.put("tenantSlug", tenant.getSlug());
    res.put("tenantName", tenant.getName());
    res.put("zoneId", payload.zoneId());
    res.put("tableId", payload.tableId());
    res.put("tableName", table.path("name").asText(payload.tableId()));
    return ResponseEntity.ok(res);
  }

  @GetMapping("/qr/demo")
  @Transactional(readOnly = true)
  public ResponseEntity<ObjectNode> demoQr() {
    Optional<TenantEntity> tenantOpt = tenantRepository.findById(TenantAuthService.DEFAULT_TENANT_SLUG);
    if (tenantOpt.isEmpty() || !"active".equals(tenantOpt.get().computeEffectiveStatus())) {
      ObjectNode err = objectMapper.createObjectNode();
      err.put("error", "Default demo venue unavailable.");
      err.put("code", "QR_REQUIRED");
      return ResponseEntity.status(HttpStatus.NOT_FOUND).body(err);
    }
    TenantEntity tenant = tenantOpt.get();
    ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
    JsonNode zones = state.path("zones");
    Iterator<String> names = zones.fieldNames();
    String firstZoneId = names.hasNext() ? names.next() : "dining";
    JsonNode zone = zones.path(firstZoneId);
    String firstTableId = zone.path("defaultTableId").asText("");
    if (firstTableId.isEmpty() && zone.path("tables").isArray() && !zone.path("tables").isEmpty()) {
      firstTableId = zone.path("tables").get(0).path("id").asText("t1");
    }
    if (firstTableId.isEmpty()) firstTableId = "t1";

    String token = qrCryptoService.encryptQrToken(tenant.getSlug(), firstZoneId, firstTableId);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("token", token);
    res.put("path", "/q/" + token);
    res.put("tenantSlug", tenant.getSlug());
    res.put("tenantName", tenant.getName());
    res.put("zoneId", firstZoneId);
    res.put("tableId", firstTableId);
    return ResponseEntity.ok(res);
  }

  private JsonNode findTable(JsonNode zone, String tableId) {
    JsonNode tables = zone.path("tables");
    if (!tables.isArray()) return null;
    for (JsonNode tb : tables) {
      if (tableId.equals(tb.path("id").asText(""))) {
        return tb;
      }
    }
    return null;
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

  private ObjectNode toTenantSummary(TenantEntity t) {
    ObjectNode node = objectMapper.createObjectNode();
    node.put("slug", t.getSlug());
    node.put("name", t.getName());
    node.put("tagline", t.getTagline() != null ? t.getTagline() : "");
    node.put("currencySymbol", t.getCurrencySymbol());
    node.put("createdAt", t.getCreatedAt());
    node.put("status", t.getStatus());
    node.put("effectiveStatus", t.computeEffectiveStatus());
    node.put("plan", t.getPlan());
    if (t.getExpiresAt() != null) node.put("expiresAt", t.getExpiresAt());
    else node.putNull("expiresAt");
    return node;
  }
}
