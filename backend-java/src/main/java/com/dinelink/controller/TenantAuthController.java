package com.dinelink.controller;

import com.dinelink.entity.TenantEntity;
import com.dinelink.repository.TenantRepository;
import com.dinelink.security.RateLimiterService;
import com.dinelink.security.TenantAuthService;
import com.dinelink.security.TenantSecurityFilter;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping({"/api/t/{slug}/auth", "/api/auth"})
public class TenantAuthController {

  private final TenantRepository tenantRepository;
  private final TenantAuthService authService;
  private final RateLimiterService rateLimiter;
  private final ObjectMapper objectMapper;

  public TenantAuthController(
      TenantRepository tenantRepository,
      TenantAuthService authService,
      RateLimiterService rateLimiter,
      ObjectMapper objectMapper) {
    this.tenantRepository = tenantRepository;
    this.authService = authService;
    this.rateLimiter = rateLimiter;
    this.objectMapper = objectMapper;
  }

  @GetMapping("/status")
  @Transactional(readOnly = true)
  public ObjectNode status(HttpServletRequest request) {
    String slug = resolveSlug(request);
    TenantEntity tenant = findTenantOrThrow(slug);
    String source = authService.getAuthSource(tenant);

    ObjectNode res = objectMapper.createObjectNode();
    res.put("tenantSlug", tenant.getSlug());
    res.put("tenantName", tenant.getName());
    res.put("configured", !"unconfigured".equals(source));
    res.put("source", source);
    res.put("authenticated", authService.isValidStaffRequest(request, slug));
    return res;
  }

  @PostMapping("/setup")
  @Transactional
  public ResponseEntity<ObjectNode> setup(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    String slug = resolveSlug(request);
    String ip = TenantSecurityFilter.extractClientIp(request);
    if (!rateLimiter.allow("auth:" + slug + ":" + ip, 10, 5 * 60_000L)) {
      throw new ResponseStatusException(
          HttpStatus.TOO_MANY_REQUESTS, "Too many setup attempts. Please wait a few minutes.");
    }

    TenantEntity tenant =
        tenantRepository
            .findBySlugForUpdate(slug)
            .orElseThrow(
                () ->
                    new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Restaurant \"" + slug + "\" not found."));

    if (!"unconfigured".equals(authService.getAuthSource(tenant))) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "Staff passcode is already configured for this restaurant.");
    }

    String passcode = body != null ? body.path("passcode").asText("").trim() : "";
    if (passcode.length() < 6 || passcode.length() > 64) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Passcode must be between 6 and 64 characters.");
    }

    tenant.setPasscodeHash(authService.hashPasscode(passcode));
    tenant.setUpdatedAt(System.currentTimeMillis());
    tenantRepository.save(tenant);

    String token = authService.issueStaffToken(slug);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("token", token);
    res.put("source", "claimed");
    res.put("tenantSlug", slug);
    return ResponseEntity.status(HttpStatus.CREATED).body(res);
  }

  @PostMapping("/login")
  @Transactional
  public ObjectNode login(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    String slug = resolveSlug(request);
    String ip = TenantSecurityFilter.extractClientIp(request);
    if (!rateLimiter.allow("auth:" + slug + ":" + ip, 10, 5 * 60_000L)) {
      throw new ResponseStatusException(
          HttpStatus.TOO_MANY_REQUESTS, "Too many login attempts. Please wait 5 minutes.");
    }

    TenantEntity tenant = findTenantOrThrow(slug);
    String source = authService.getAuthSource(tenant);
    if ("unconfigured".equals(source)) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT,
          "Staff passcode not set up yet. Please complete first-time setup.");
    }

    String passcode = body != null ? body.path("passcode").asText("").trim() : "";
    if (passcode.isEmpty() || !authService.verifyPasscode(tenant, passcode)) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid staff passcode.");
    }

    String token = authService.issueStaffToken(slug);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("token", token);
    res.put("source", source);
    res.put("tenantSlug", slug);
    return res;
  }

  @PostMapping("/logout")
  public ObjectNode logout(HttpServletRequest request) {
    authService.revokeToken(request);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    return res;
  }

  @PostMapping("/stream-ticket")
  public ObjectNode streamTicket(HttpServletRequest request) {
    String slug = resolveSlug(request);
    String ticket = authService.issueSseTicket(slug);
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ticket", ticket);
    return res;
  }

  private String resolveSlug(HttpServletRequest request) {
    Object attr = request.getAttribute(TenantSecurityFilter.ATTR_TENANT_SLUG);
    return attr instanceof String s && !s.isBlank() ? s : TenantAuthService.DEFAULT_TENANT_SLUG;
  }

  private TenantEntity findTenantOrThrow(String slug) {
    return tenantRepository
        .findById(slug)
        .orElseThrow(
            () ->
                new ResponseStatusException(
                    HttpStatus.NOT_FOUND, "Restaurant \"" + slug + "\" not found."));
  }
}
