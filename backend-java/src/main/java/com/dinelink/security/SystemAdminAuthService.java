package com.dinelink.security;

import com.dinelink.entity.SystemAdminConfigEntity;
import com.dinelink.entity.SystemAdminSessionEntity;
import com.dinelink.repository.SystemAdminConfigRepository;
import com.dinelink.repository.SystemAdminSessionRepository;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SystemAdminAuthService {

  private static final short SINGLETON_ID = 1;
  private static final long SESSION_TTL_MS = 12L * 60 * 60 * 1000;
  private static final Pattern USERNAME_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9._@-]{2,63}$");

  public record VerifyResult(boolean ok, String username) {}

  private final SystemAdminConfigRepository configRepository;
  private final SystemAdminSessionRepository sessionRepository;
  private final PasswordEncoder passwordEncoder;
  private final SecureRandom secureRandom = new SecureRandom();
  private final String envAdminUsername;
  private final String envAdminPassword;

  public SystemAdminAuthService(
      SystemAdminConfigRepository configRepository,
      SystemAdminSessionRepository sessionRepository,
      PasswordEncoder passwordEncoder,
      @Value("${dinelink.system-admin-username:sysadmin}") String envAdminUsername,
      @Value("${dinelink.system-admin-password:}") String envAdminPassword,
      @Value("${dinelink.system-admin-passcode:}") String envAdminPasscode) {
    this.configRepository = configRepository;
    this.sessionRepository = sessionRepository;
    this.passwordEncoder = passwordEncoder;
    String normalizedUser = normalizeUsername(envAdminUsername);
    this.envAdminUsername = normalizedUser.isEmpty() ? "sysadmin" : normalizedUser;
    String chosenPass =
        envAdminPassword != null && !envAdminPassword.isBlank()
            ? envAdminPassword.trim()
            : (envAdminPasscode == null ? "" : envAdminPasscode.trim());
    this.envAdminPassword = chosenPass;
  }

  public static String normalizeUsername(String raw) {
    if (raw == null) return "";
    String t = raw.trim().toLowerCase(Locale.ROOT);
    return t.length() > 64 ? t.substring(0, 64) : t;
  }

  public static boolean isValidUsername(String username) {
    return username != null && USERNAME_PATTERN.matcher(username).matches();
  }

  public String getAuthSource() {
    if (!envAdminPassword.isEmpty()) {
      return "env";
    }
    if (configRepository.existsById(SINGLETON_ID)) {
      return "claimed";
    }
    return "unconfigured";
  }

  @Transactional
  public void claimCredentials(String rawUsername, String rawPassword) {
    String cleanUser = normalizeUsername(rawUsername);
    long now = System.currentTimeMillis();
    SystemAdminConfigEntity cfg = new SystemAdminConfigEntity();
    cfg.setId(SINGLETON_ID);
    cfg.setUsername(cleanUser);
    cfg.setPasscodeHash(passwordEncoder.encode(rawPassword));
    cfg.setCreatedAt(now);
    cfg.setUpdatedAt(now);
    configRepository.save(cfg);
  }

  public VerifyResult verifyCredentials(String candidateUsername, String candidatePassword) {
    String cleanUser = normalizeUsername(candidateUsername);
    if (cleanUser.isEmpty() || candidatePassword == null || candidatePassword.isEmpty()) {
      return new VerifyResult(false, "");
    }
    if (!envAdminPassword.isEmpty()) {
      boolean userOk = MessageDigest.isEqual(sha256Bytes(cleanUser), sha256Bytes(envAdminUsername));
      boolean passOk = MessageDigest.isEqual(sha256Bytes(candidatePassword), sha256Bytes(envAdminPassword));
      return new VerifyResult(userOk && passOk, envAdminUsername);
    }
    Optional<SystemAdminConfigEntity> opt = configRepository.findById(SINGLETON_ID);
    if (opt.isEmpty()) {
      return new VerifyResult(false, "");
    }
    String storedUser = normalizeUsername(opt.get().getUsername());
    if (storedUser.isEmpty()) storedUser = "sysadmin";
    boolean userOk = MessageDigest.isEqual(sha256Bytes(cleanUser), sha256Bytes(storedUser));
    boolean passOk = passwordEncoder.matches(candidatePassword, opt.get().getPasscodeHash());
    return new VerifyResult(userOk && passOk, storedUser);
  }

  @Transactional
  public String issueAdminToken(String username) {
    byte[] rawBytes = new byte[32];
    secureRandom.nextBytes(rawBytes);
    String token = HexFormat.of().formatHex(rawBytes);

    long now = System.currentTimeMillis();
    SystemAdminSessionEntity session = new SystemAdminSessionEntity();
    session.setTokenHash(sha256Hex(token));
    session.setUsername(normalizeUsername(username).isEmpty() ? "sysadmin" : normalizeUsername(username));
    session.setCreatedAt(now);
    session.setExpiresAt(now + SESSION_TTL_MS);
    sessionRepository.save(session);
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
  public Optional<SystemAdminSessionEntity> getValidAdminSession(HttpServletRequest request) {
    String token = extractBearerToken(request);
    if (token == null) {
      return Optional.empty();
    }
    Optional<SystemAdminSessionEntity> opt = sessionRepository.findById(sha256Hex(token));
    if (opt.isEmpty()) {
      return Optional.empty();
    }
    if (System.currentTimeMillis() > opt.get().getExpiresAt()) {
      sessionRepository.delete(opt.get());
      return Optional.empty();
    }
    return opt;
  }

  @Transactional
  public boolean isValidAdminRequest(HttpServletRequest request) {
    return getValidAdminSession(request).isPresent();
  }

  @Transactional
  public void revokeToken(HttpServletRequest request) {
    String token = extractBearerToken(request);
    if (token != null) {
      sessionRepository.deleteById(sha256Hex(token));
    }
  }

  @Scheduled(fixedRate = 600_000)
  @Transactional
  public void purgeExpiredAdminSessions() {
    sessionRepository.deleteExpired(System.currentTimeMillis());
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
