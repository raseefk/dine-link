package com.dinelink.security;

import com.dinelink.entity.TenantEntity;
import com.dinelink.repository.TenantRepository;
import com.dinelink.service.SeedDataService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Optional;
import java.util.regex.Pattern;
import org.springframework.web.filter.OncePerRequestFilter;

public class TenantSecurityFilter extends OncePerRequestFilter {

  public static final String ATTR_TENANT_SLUG = "dinelink.tenantSlug";
  public static final String ATTR_QR_CONTEXT = "dinelink.qrContext";
  public static final String ATTR_SSE_STAFF_VERIFIED = "dinelink.sseStaffVerified";

  private static final Pattern MENU_VOTE_PATH = Pattern.compile("^/menu/[^/]+/vote$");

  private final TenantRepository tenantRepository;
  private final TenantAuthService authService;
  private final QrCryptoService qrCryptoService;
  private final SeedDataService seedDataService;
  private final RateLimiterService rateLimiter;
  private final UrlValidationService urlValidation;

  public TenantSecurityFilter(
      TenantRepository tenantRepository,
      TenantAuthService authService,
      QrCryptoService qrCryptoService,
      SeedDataService seedDataService,
      RateLimiterService rateLimiter,
      UrlValidationService urlValidation) {
    this.tenantRepository = tenantRepository;
    this.authService = authService;
    this.qrCryptoService = qrCryptoService;
    this.seedDataService = seedDataService;
    this.rateLimiter = rateLimiter;
    this.urlValidation = urlValidation;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
      throws ServletException, IOException {

    // Baseline security headers
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

    String uri = request.getRequestURI();
    String method = request.getMethod();

    // Platform, Unified Auth, Encrypted QR, and System Admin routes
    if (uri.equals("/api/health")
        || uri.equals("/api/tenants")
        || uri.startsWith("/api/tenants/")
        || uri.equals("/api/admin")
        || uri.startsWith("/api/admin/")
        || uri.equals("/api/auth/session")
        || uri.equals("/api/auth/setup")
        || uri.equals("/api/auth/login")
        || uri.equals("/api/auth/logout")
        || uri.startsWith("/api/qr/")) {
      filterChain.doFilter(request, response);
      return;
    }

    // Resolve tenant slug and sub-path
    String tenantSlug;
    String subPath;
    Optional<TenantEntity> tenantOpt;
    if (uri.startsWith("/api/t/")) {
      String rest = uri.substring("/api/t/".length());
      int slashIdx = rest.indexOf('/');
      String rawSlug = slashIdx >= 0 ? rest.substring(0, slashIdx) : rest;
      subPath = slashIdx >= 0 ? rest.substring(slashIdx) : "/";
      tenantSlug = urlValidation.sanitizeSlug(rawSlug);
      tenantOpt = tenantSlug.isEmpty() ? Optional.empty() : tenantRepository.findById(tenantSlug);
      if (tenantOpt.isEmpty()) {
        writeJsonError(response, 404, "Restaurant \"" + rawSlug + "\" not found.", null);
        return;
      }
    } else if (uri.startsWith("/api/")) {
      tenantSlug = TenantAuthService.DEFAULT_TENANT_SLUG;
      subPath = uri.substring("/api".length());
      tenantOpt = tenantRepository.findById(tenantSlug);
      if (tenantOpt.isEmpty()) {
        writeJsonError(response, 404, "No restaurant configured.", null);
        return;
      }
    } else {
      filterChain.doFilter(request, response);
      return;
    }

    // Enforce active / non-expired subscription status server-side
    TenantEntity tenant = tenantOpt.get();
    String effStatus = tenant.computeEffectiveStatus();
    if ("suspended".equals(effStatus)) {
      writeBlockedJson(
          response,
          "TENANT_SUSPENDED",
          tenant.getSlug(),
          tenant.getName(),
          "Service for " + tenant.getName() + " is currently paused by the platform administrator.",
          tenant.getSuspendedReason(),
          tenant.getExpiresAt());
      return;
    }
    if ("expired".equals(effStatus)) {
      writeBlockedJson(
          response,
          "TENANT_EXPIRED",
          tenant.getSlug(),
          tenant.getName(),
          "Subscription for " + tenant.getName() + " has expired. Contact platform admin to renew.",
          "",
          tenant.getExpiresAt());
      return;
    }

    request.setAttribute(ATTR_TENANT_SLUG, tenantSlug);

    if (isPublicCustomerRoute(method, subPath)) {
      if ("POST".equalsIgnoreCase(method) && !subPath.startsWith("/auth/")) {
        String ip = extractClientIp(request);
        if (!rateLimiter.allow("pub:" + tenantSlug + ":" + ip, 45, 60_000L)) {
          writeJsonError(response, 429, "Too many requests. Please try again in a moment.", null);
          return;
        }
      }

      // Diner routes (non-auth) require either a valid Staff Bearer / SSE ticket for this tenant
      // OR a valid AES-256-GCM encrypted QR token belonging to this exact tenant & table.
      if (!subPath.startsWith("/auth/")) {
        boolean isStaff = authService.isValidStaffRequest(request, tenantSlug);
        if (!isStaff && "GET".equalsIgnoreCase(method) && "/stream".equals(subPath)) {
          String ticket = request.getParameter("ticket");
          if (ticket != null && !ticket.isBlank() && authService.consumeSseTicket(ticket, tenantSlug)) {
            isStaff = true;
            request.setAttribute(ATTR_SSE_STAFF_VERIFIED, Boolean.TRUE);
          }
        }

        if (!isStaff) {
          String qrHeader = request.getHeader("X-DineLink-QR");
          String qrParam = request.getParameter("qr");
          String qrToken = (qrHeader != null && !qrHeader.isBlank()) ? qrHeader.trim() : (qrParam != null ? qrParam.trim() : "");
          if (qrToken.isEmpty()) {
            writeJsonError(
                response,
                403,
                "Please scan the encrypted QR code on your table to view this menu or place orders.",
                "QR_REQUIRED");
            return;
          }
          Optional<QrCryptoService.QrPayload> decodedOpt = qrCryptoService.decryptQrToken(qrToken);
          if (decodedOpt.isEmpty() || !tenantSlug.equals(decodedOpt.get().tenantSlug())) {
            writeJsonError(
                response,
                403,
                "Invalid or tampered table QR code. Please scan the QR code on your table.",
                "INVALID_QR_TOKEN");
            return;
          }
          QrCryptoService.QrPayload qr = decodedOpt.get();
          ObjectNode state = seedDataService.toObjectNode(tenant.getStateJson());
          JsonNode zone = state.path("zones").path(qr.zoneId());
          boolean tableExists = false;
          if (zone.isObject() && zone.path("tables").isArray()) {
            for (JsonNode tb : zone.path("tables")) {
              if (qr.tableId().equals(tb.path("id").asText(""))) {
                tableExists = true;
                break;
              }
            }
          }
          if (!tableExists) {
            writeJsonError(
                response,
                404,
                "This table QR code is outdated. Please ask your server for assistance.",
                "QR_TABLE_NOT_FOUND");
            return;
          }
          request.setAttribute(ATTR_QR_CONTEXT, qr);
        }
      }

      filterChain.doFilter(request, response);
      return;
    }

    if (!authService.isValidStaffRequest(request, tenantSlug)) {
      writeJsonError(response, 401, "Staff authentication required for this restaurant", null);
      return;
    }

    filterChain.doFilter(request, response);
  }

  private boolean isPublicCustomerRoute(String method, String subPath) {
    if ("GET".equalsIgnoreCase(method)) {
      return subPath.equals("/state")
          || subPath.equals("/stream")
          || subPath.equals("/auth/status");
    }
    if ("POST".equalsIgnoreCase(method)) {
      return subPath.equals("/auth/setup")
          || subPath.equals("/auth/login")
          || subPath.equals("/auth/logout")
          || subPath.equals("/pings")
          || subPath.equals("/orders")
          || subPath.equals("/bill/request")
          || subPath.equals("/vouchers")
          || MENU_VOTE_PATH.matcher(subPath).matches();
    }
    return false;
  }

  public static String extractClientIp(HttpServletRequest request) {
    String forwarded = request.getHeader("X-Forwarded-For");
    if (forwarded != null && !forwarded.isBlank()) {
      return forwarded.split(",")[0].trim();
    }
    return request.getRemoteAddr() != null ? request.getRemoteAddr() : "unknown";
  }

  private static String escapeJson(String input) {
    if (input == null) return "";
    return input.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ");
  }

  private static void writeJsonError(
      HttpServletResponse response, int status, String message, String code) throws IOException {
    response.setStatus(status);
    response.setContentType("application/json");
    response.setCharacterEncoding("UTF-8");
    StringBuilder sb = new StringBuilder();
    sb.append("{\"error\":\"").append(escapeJson(message)).append("\"");
    if (code != null && !code.isBlank()) {
      sb.append(",\"code\":\"").append(escapeJson(code)).append("\"");
    }
    sb.append("}");
    response.getWriter().write(sb.toString());
  }

  private static void writeBlockedJson(
      HttpServletResponse response,
      String code,
      String slug,
      String name,
      String message,
      String reason,
      Long expiresAt)
      throws IOException {
    response.setStatus(403);
    response.setContentType("application/json");
    response.setCharacterEncoding("UTF-8");
    StringBuilder sb = new StringBuilder();
    sb.append("{\"error\":\"").append(escapeJson(message)).append("\"");
    sb.append(",\"code\":\"").append(escapeJson(code)).append("\"");
    sb.append(",\"tenantSlug\":\"").append(escapeJson(slug)).append("\"");
    sb.append(",\"tenantName\":\"").append(escapeJson(name)).append("\"");
    if (reason != null && !reason.isBlank()) {
      sb.append(",\"reason\":\"").append(escapeJson(reason)).append("\"");
    }
    if (expiresAt != null) {
      sb.append(",\"expiresAt\":").append(expiresAt);
    }
    sb.append("}");
    response.getWriter().write(sb.toString());
  }
}
