package com.dinelink.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Optional;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Authenticated AES-256-GCM encryption for DineLink table QR URLs (/q/<token>).
 * Prevents diners from reading, guessing, or modifying restaurant slugs, zones, or tables.
 */
@Service
public class QrCryptoService {

  public record QrPayload(String tenantSlug, String zoneId, String tableId) {}

  private static final int IV_LENGTH = 12;
  private static final int GCM_TAG_BITS = 128;

  private final SecretKey secretKey;
  private final SecureRandom secureRandom = new SecureRandom();
  private final ObjectMapper objectMapper;

  public QrCryptoService(
      ObjectMapper objectMapper,
      @Value("${dinelink.qr-encryption-key:}") String configuredKey) {
    this.objectMapper = objectMapper;
    this.secretKey = deriveKey(configuredKey);
  }

  private SecretKey deriveKey(String configuredKey) {
    try {
      byte[] keyBytes;
      if (configuredKey != null && !configuredKey.isBlank()) {
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        keyBytes = sha.digest(configuredKey.trim().getBytes(StandardCharsets.UTF_8));
      } else {
        keyBytes = new byte[32];
        secureRandom.nextBytes(keyBytes);
      }
      return new SecretKeySpec(keyBytes, "AES");
    } catch (Exception ex) {
      throw new IllegalStateException("Failed to initialize AES-256-GCM key", ex);
    }
  }

  public String encryptQrToken(String tenantSlug, String zoneId, String tableId) {
    try {
      ObjectNode payload = objectMapper.createObjectNode();
      payload.put("v", 1);
      payload.put("t", tenantSlug);
      payload.put("z", zoneId);
      payload.put("tb", tableId);

      byte[] plaintext = objectMapper.writeValueAsBytes(payload);
      byte[] iv = new byte[IV_LENGTH];
      secureRandom.nextBytes(iv);

      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.ENCRYPT_MODE, secretKey, new GCMParameterSpec(GCM_TAG_BITS, iv));
      byte[] cipherAndTag = cipher.doFinal(plaintext);

      byte[] combined = new byte[IV_LENGTH + cipherAndTag.length];
      System.arraycopy(iv, 0, combined, 0, IV_LENGTH);
      System.arraycopy(cipherAndTag, 0, combined, IV_LENGTH, cipherAndTag.length);

      return Base64.getUrlEncoder().withoutPadding().encodeToString(combined);
    } catch (Exception ex) {
      throw new IllegalStateException("Failed to encrypt QR token", ex);
    }
  }

  public Optional<QrPayload> decryptQrToken(String token) {
    if (token == null || token.length() < 32 || token.length() > 512) {
      return Optional.empty();
    }
    try {
      byte[] raw = Base64.getUrlDecoder().decode(token.trim());
      if (raw.length < IV_LENGTH + 17) {
        return Optional.empty();
      }
      byte[] iv = new byte[IV_LENGTH];
      byte[] cipherAndTag = new byte[raw.length - IV_LENGTH];
      System.arraycopy(raw, 0, iv, 0, IV_LENGTH);
      System.arraycopy(raw, IV_LENGTH, cipherAndTag, 0, cipherAndTag.length);

      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.DECRYPT_MODE, secretKey, new GCMParameterSpec(GCM_TAG_BITS, iv));
      byte[] plaintext = cipher.doFinal(cipherAndTag);

      JsonNode node = objectMapper.readTree(plaintext);
      if (node.path("v").asInt(0) != 1) {
        return Optional.empty();
      }
      String tenantSlug = node.path("t").asText("").trim();
      String zoneId = node.path("z").asText("").trim();
      String tableId = node.path("tb").asText("").trim();
      if (tenantSlug.isEmpty() || zoneId.isEmpty() || tableId.isEmpty()) {
        return Optional.empty();
      }
      return Optional.of(new QrPayload(tenantSlug, zoneId, tableId));
    } catch (Exception ex) {
      return Optional.empty();
    }
  }
}
