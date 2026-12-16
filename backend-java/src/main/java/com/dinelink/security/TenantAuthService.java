package com.dinelink.security;

import com.dinelink.entity.StaffSessionEntity;
import com.dinelink.entity.StaffUserEntity;
import com.dinelink.entity.TenantEntity;
import com.dinelink.repository.StaffSessionRepository;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TenantAuthService {

  public static final String DEFAULT_TENANT_SLUG = "cafe-nook";
  private static final long SESSION_TTL_MS = 12L * 60 * 60 * 1000;
  private static final long SSE_TICKET_TTL_MS = 30_000L;

  private record SseTicketEntry(String tenantSlug, long expiresAt) {}

  private final StaffSessionRepository staffSessionRepository;
  private final PasswordEncoder passwordEncoder;
  private final SecureRandom secureRandom = new SecureRandom();
  private final ConcurrentHashMap<String, SseTicketEntry> sseTickets = new ConcurrentHashMap<>();
  private final String envStaffUsername;
  private final String envStaffPasscode;

  public TenantAuthService(
      StaffSessionRepository staffSessionRepository,
      PasswordEncoder passwordEncoder,
      @Value("${dinelink.staff-username:cafenook}") String envStaffUsername,
      @Value("${dinelink.staff-passcode:}") String envStaffPasscode) {
    this.staffSessionRepository = staffSessionRepository;
    this.passwordEncoder = passwordEncoder;
    String normalized = SystemAdminAuthService.normalizeUsername(envStaffUsername);
    this.envStaffUsername = normalized.isEmpty() ? "cafenook" : normalized;
    this.envStaffPasscode = envStaffPasscode == null ? "" : envStaffPasscode.trim();
  }

  public String getEnvStaffUsername() {
    return envStaffUsername;
  }

  public boolean hasEnvStaffPasscode() {
    return !envStaffPasscode.isEmpty();
  }

  public String getAuthSource(TenantEntity tenant) {
    if (tenant.getPasscodeHash() != null && !tenant.getPasscodeHash().isBlank()) {
      return "claimed";
    }
    if (DEFAULT_TENANT_SLUG.equals(tenant.getSlug()) && !envStaffPasscode.isEmpty()) {
      return "env";
    }
    return "unconfigured";
  }

  public String hashPasscode(String rawPasscode) {
    return passwordEncoder.encode(rawPasscode);
  }

  public boolean verifyPassword(String rawPassword, String storedHash) {
    if (rawPassword == null || rawPassword.isEmpty() || storedHash == null || storedHash.isBlank()) {
      return false;
    }
    return passwordEncoder.matches(rawPassword, storedHash);
  }

  public boolean verifyPasscode(TenantEntity tenant, String candidate) {
    if (candidate == null || candidate.isEmpty()) {
      return false;
    }
    if (tenant.getPasscodeHash() != null && !tenant.getPasscodeHash().isBlank()) {
      return passwordEncoder.matches(candidate, tenant.getPasscodeHash());
    }
    if (DEFAULT_TENANT_SLUG.equals(tenant.getSlug()) && !envStaffPasscode.isEmpty()) {
      byte[] a = sha256Bytes(candidate);
      byte[] b = sha256Bytes(envStaffPasscode);
      return MessageDigest.isEqual(a, b);
    }
    return false;
  }

  @Transactional
  public String issueStaffToken(String tenantSlug) {
    return issueStaffToken(tenantSlug, null);
  }

  @Transactional
  public String issueStaffToken(String tenantSlug, StaffUserEntity user) {
    byte[] rawBytes = new byte[32];
    secureRandom.nextBytes(rawBytes);
    String token = HexFormat.of().formatHex(rawBytes);
    String tokenHash = sha256Hex(token);

    long now = System.currentTimeMillis();
    StaffSessionEntity session = new StaffSessionEntity();
    session.setTokenHash(tokenHash);
    session.setTenantSlug(tenantSlug);
    session.setCreatedAt(now);
    session.setExpiresAt(now + SESSION_TTL_MS);
    if (user != null) {
      session.setUserId(user.getId());
      session.setUserUsername(user.getUsername());
      session.setUserEmail(user.getEmail());
      session.setUserName(user.getName());
      session.setUserRole(user.getRole());
    }
    staffSessionRepository.save(session);
    return token;
  }

  public String extractBearerToken(HttpServletRequest request) {
    String header = request.getHeader("Authorization");
    if (header == null || !header.startsWith("Bearer ")) {
      return null;
    }
    String token = header.substring(7).trim();
    return token.isEmpty() ? null : token;
  }

  @Transactional
  public Optional<StaffSessionEntity> getValidStaffSession(
      HttpServletRequest request, String expectedTenantSlug) {
    String token = extractBearerToken(request);
    if (token == null) {
      return Optional.empty();
    }
    String tokenHash = sha256Hex(token);
    Optional<StaffSessionEntity> opt =
        (expectedTenantSlug != null && !expectedTenantSlug.isBlank())
            ? staffSessionRepository.findByTokenHashAndTenantSlug(tokenHash, expectedTenantSlug)
            : staffSessionRepository.findById(tokenHash);
    if (opt.isEmpty()) {
      return Optional.empty();
    }
    StaffSessionEntity session = opt.get();
    if (System.currentTimeMillis() > session.getExpiresAt()) {
      staffSessionRepository.delete(session);
      return Optional.empty();
    }
    return Optional.of(session);
  }

  @Transactional
  public boolean isValidStaffRequest(HttpServletRequest request, String expectedTenantSlug) {
    if (expectedTenantSlug == null || expectedTenantSlug.isBlank()) {
      return false;
    }
    return getValidStaffSession(request, expectedTenantSlug).isPresent();
  }

  @Transactional
  public void revokeToken(HttpServletRequest request) {
    String token = extractBearerToken(request);
    if (token == null) {
      return;
    }
    staffSessionRepository.deleteById(sha256Hex(token));
  }

  @Transactional
  public void revokeByUserId(String userId) {
    if (userId != null && !userId.isBlank()) {
      staffSessionRepository.deleteByUserId(userId);
    }
  }

  @Transactional
  public void revokeAllForTenant(String tenantSlug) {
    staffSessionRepository.deleteByTenantSlug(tenantSlug);
    sseTickets.entrySet().removeIf(e -> tenantSlug.equals(e.getValue().tenantSlug()));
  }

  public String issueSseTicket(String tenantSlug) {
    byte[] rawBytes = new byte[24];
    secureRandom.nextBytes(rawBytes);
    String ticket = HexFormat.of().formatHex(rawBytes);
    sseTickets.put(
        ticket, new SseTicketEntry(tenantSlug, System.currentTimeMillis() + SSE_TICKET_TTL_MS));
    return ticket;
  }

  public boolean consumeSseTicket(String ticket, String expectedTenantSlug) {
    if (ticket == null || ticket.isBlank() || expectedTenantSlug == null) {
      return false;
    }
    SseTicketEntry entry = sseTickets.remove(ticket);
    return entry != null
        && expectedTenantSlug.equals(entry.tenantSlug())
        && System.currentTimeMillis() <= entry.expiresAt();
  }

  @Scheduled(fixedRate = 600_000)
  @Transactional
  public void purgeExpiredSessionsAndTickets() {
    long now = System.currentTimeMillis();
    staffSessionRepository.deleteExpired(now);
    sseTickets.entrySet().removeIf(e -> now > e.getValue().expiresAt());
  }

  private static byte[] sha256Bytes(String input) {
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      return digest.digest(input.getBytes(StandardCharsets.UTF_8));
    } catch (NoSuchAlgorithmException ex) {
      throw new IllegalStateException("SHA-256 unavailable", ex);
    }
  }

  private static String sha256Hex(String input) {
    return HexFormat.of().formatHex(sha256Bytes(input));
  }
}
