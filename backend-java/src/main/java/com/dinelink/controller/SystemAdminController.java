package com.dinelink.controller;

import com.dinelink.security.RateLimiterService;
import com.dinelink.security.SystemAdminAuthService;
import com.dinelink.security.TenantSecurityFilter;
import com.dinelink.service.SystemAdminService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/admin")
public class SystemAdminController {

  private final SystemAdminAuthService adminAuth;
  private final SystemAdminService adminService;
  private final RateLimiterService rateLimiter;
  private final ObjectMapper objectMapper;

  public SystemAdminController(
      SystemAdminAuthService adminAuth,
      SystemAdminService adminService,
      RateLimiterService rateLimiter,
      ObjectMapper objectMapper) {
    this.adminAuth = adminAuth;
    this.adminService = adminService;
    this.rateLimiter = rateLimiter;
    this.objectMapper = objectMapper;
  }

  @GetMapping("/auth/status")
  public ObjectNode authStatus(HttpServletRequest request) {
    String source = adminAuth.getAuthSource();
    var sessionOpt = adminAuth.getValidAdminSession(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("configured", !"unconfigured".equals(source));
    res.put("source", source);
    res.put("authenticated", sessionOpt.isPresent());
    sessionOpt.ifPresent(sess -> res.put("username", sess.getUsername()));
    return res;
  }

  @PostMapping("/auth/setup")
  public ResponseEntity<ObjectNode> authSetup(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    String ip = TenantSecurityFilter.extractClientIp(request);
    if (!rateLimiter.allow("sysadmin-auth:" + ip, 10, 5 * 60_000L)) {
      throw new ResponseStatusException(
          HttpStatus.TOO_MANY_REQUESTS, "Too many setup attempts. Please wait a few minutes.");
    }
    if (!"unconfigured".equals(adminAuth.getAuthSource())) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "System Admin credentials are already configured.");
    }
    ObjectNode input = safeBody(body);
    String username = SystemAdminAuthService.normalizeUsername(input.path("username").asText(""));
    if (!SystemAdminAuthService.isValidUsername(username)) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST,
          "System Admin username must be 3-64 characters (letters, numbers, dot, underscore, hyphen).");
    }
    String password = input.has("password")
        ? input.path("password").asText("").trim()
        : input.path("passcode").asText("").trim();
    if (password.length() < 8 || password.length() > 64) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "System Admin password must be between 8 and 64 characters.");
    }
    adminAuth.claimCredentials(username, password);
    String token = adminAuth.issueAdminToken(username);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("token", token);
    res.put("source", "claimed");
    res.put("username", username);
    return ResponseEntity.status(HttpStatus.CREATED).body(res);
  }

  @PostMapping("/auth/login")
  public ObjectNode authLogin(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    String ip = TenantSecurityFilter.extractClientIp(request);
    if (!rateLimiter.allow("sysadmin-auth:" + ip, 10, 5 * 60_000L)) {
      throw new ResponseStatusException(
          HttpStatus.TOO_MANY_REQUESTS, "Too many login attempts. Please wait 5 minutes.");
    }
    String source = adminAuth.getAuthSource();
    if ("unconfigured".equals(source)) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "System Admin credentials are not configured yet. Complete first-time setup.");
    }
    ObjectNode input = safeBody(body);
    String username = SystemAdminAuthService.normalizeUsername(input.path("username").asText(""));
    String password = input.has("password")
        ? input.path("password").asText("").trim()
        : input.path("passcode").asText("").trim();
    if (username.isEmpty() || password.isEmpty()) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Enter both System Admin username and password.");
    }
    SystemAdminAuthService.VerifyResult check = adminAuth.verifyCredentials(username, password);
    if (!check.ok()) {
      throw new ResponseStatusException(
          HttpStatus.UNAUTHORIZED, "Invalid System Admin username or password.");
    }
    String token = adminAuth.issueAdminToken(check.username());
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("token", token);
    res.put("source", source);
    res.put("username", check.username());
    return res;
  }

  @PostMapping("/auth/logout")
  public ObjectNode authLogout(HttpServletRequest request) {
    adminAuth.revokeToken(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    return res;
  }

  @GetMapping("/tenants")
  public ObjectNode listTenants(HttpServletRequest request) {
    requireAdmin(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.set("tenants", adminService.listAllTenants());
    return res;
  }

  @PostMapping("/tenants")
  public ResponseEntity<ObjectNode> onboardTenant(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    requireAdmin(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.set("tenant", adminService.onboardTenant(safeBody(body)));
    return ResponseEntity.status(HttpStatus.CREATED).body(res);
  }

  @PutMapping("/tenants/{slug}")
  public ObjectNode updateTenant(
      HttpServletRequest request,
      @PathVariable("slug") String slug,
      @RequestBody(required = false) ObjectNode body) {
    requireAdmin(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.set("tenant", adminService.updateTenant(slug, safeBody(body)));
    return res;
  }

  @PostMapping("/tenants/{slug}/status")
  public ObjectNode updateStatus(
      HttpServletRequest request,
      @PathVariable("slug") String slug,
      @RequestBody(required = false) ObjectNode body) {
    requireAdmin(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.set("tenant", adminService.updateStatus(slug, safeBody(body)));
    return res;
  }

  @PostMapping("/tenants/{slug}/passcode")
  public ObjectNode resetPasscode(
      HttpServletRequest request,
      @PathVariable("slug") String slug,
      @RequestBody(required = false) ObjectNode body) {
    requireAdmin(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.set("tenant", adminService.resetPasscode(slug, safeBody(body)));
    return res;
  }

  @PostMapping("/tenants/{slug}/impersonate")
  public ObjectNode impersonate(
      HttpServletRequest request, @PathVariable("slug") String slug) {
    requireAdmin(request);
    return adminService.impersonateTenant(slug);
  }

  @PostMapping("/tenants/{slug}/preview-qr")
  public ObjectNode previewQr(
      HttpServletRequest request, @PathVariable("slug") String slug) {
    requireAdmin(request);
    return adminService.mintPreviewQr(slug);
  }

  @GetMapping("/tenants/{slug}/users")
  public ObjectNode listTenantUsers(
      HttpServletRequest request, @PathVariable("slug") String slug) {
    requireAdmin(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.set("users", adminService.listStaffUsers(slug));
    return res;
  }

  @PostMapping("/tenants/{slug}/users")
  public ResponseEntity<ObjectNode> addTenantUser(
      HttpServletRequest request,
      @PathVariable("slug") String slug,
      @RequestBody(required = false) ObjectNode body) {
    requireAdmin(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.set("user", adminService.addStaffUser(slug, safeBody(body)));
    return ResponseEntity.status(HttpStatus.CREATED).body(res);
  }

  @DeleteMapping("/tenants/{slug}/users/{userId}")
  public ObjectNode deleteTenantUser(
      HttpServletRequest request,
      @PathVariable("slug") String slug,
      @PathVariable("userId") String userId) {
    requireAdmin(request);
    return adminService.deleteStaffUser(slug, userId);
  }

  @PostMapping("/tenants/{slug}/reset")
  public ObjectNode resetData(
      HttpServletRequest request, @PathVariable("slug") String slug) {
    requireAdmin(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.set("tenant", adminService.resetTenantData(slug));
    return res;
  }

  @DeleteMapping("/tenants/{slug}")
  public ObjectNode deleteTenant(
      HttpServletRequest request, @PathVariable("slug") String slug) {
    requireAdmin(request);
    return adminService.deleteTenant(slug);
  }

  private void requireAdmin(HttpServletRequest request) {
    if (!adminAuth.isValidAdminRequest(request)) {
      throw new ResponseStatusException(
          HttpStatus.UNAUTHORIZED, "System Admin authentication required.");
    }
  }

  private ObjectNode safeBody(ObjectNode body) {
    return body != null ? body : objectMapper.createObjectNode();
  }
}
