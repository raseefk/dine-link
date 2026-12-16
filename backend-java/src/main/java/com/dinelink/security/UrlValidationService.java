package com.dinelink.security;

import java.net.InetAddress;
import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

@Service
public class UrlValidationService {

  private static final Pattern SLUG_NON_ALNUM = Pattern.compile("[^a-z0-9]+");
  private static final Pattern SLUG_TRIM_DASH = Pattern.compile("^-+|-+$");

  public record WebhookValidationResult(boolean ok, String url, String error) {}

  public String sanitizeSlug(String raw) {
    if (raw == null) {
      return "";
    }
    String lower = raw.toLowerCase(Locale.ROOT).trim();
    String dashed = SLUG_NON_ALNUM.matcher(lower).replaceAll("-");
    String trimmed = SLUG_TRIM_DASH.matcher(dashed).replaceAll("");
    return trimmed.length() > 48 ? trimmed.substring(0, 48) : trimmed;
  }

  public String sanitizeImageUrl(String raw) {
    if (raw == null) {
      return null;
    }
    String trimmed = raw.trim();
    if (trimmed.isEmpty()) {
      return null;
    }
    if (trimmed.startsWith("/assets/")) {
      return trimmed;
    }
    try {
      URI uri = URI.create(trimmed);
      String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
      if (("https".equals(scheme) || "http".equals(scheme)) && uri.getHost() != null) {
        return uri.toString();
      }
    } catch (IllegalArgumentException ignored) {
      return null;
    }
    return null;
  }

  public WebhookValidationResult validateWebhookUrl(String raw) {
    if (raw == null || raw.trim().isEmpty()) {
      return new WebhookValidationResult(true, "", null);
    }
    String trimmed = raw.trim();
    try {
      URI uri = URI.create(trimmed);
      String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
      if (!"https".equals(scheme)) {
        return new WebhookValidationResult(false, null, "Webhook URL must use HTTPS.");
      }
      String host = uri.getHost();
      if (host == null || host.isBlank()) {
        return new WebhookValidationResult(false, null, "Enter a valid HTTPS webhook URL.");
      }
      String lowerHost = host.toLowerCase(Locale.ROOT);
      boolean blockedHost =
          lowerHost.equals("localhost")
              || lowerHost.equals("0.0.0.0")
              || lowerHost.equals("::1")
              || lowerHost.equals("[::1]")
              || lowerHost.endsWith(".local")
              || lowerHost.endsWith(".internal")
              || lowerHost.startsWith("127.")
              || lowerHost.startsWith("10.")
              || lowerHost.startsWith("192.168.")
              || lowerHost.startsWith("169.254.")
              || lowerHost.matches("^172\\.(1[6-9]|2\\d|3[0-1])\\..*");

      if (blockedHost) {
        return new WebhookValidationResult(
            false, null, "Private or loopback webhook addresses are not permitted.");
      }

      // If host is an IP literal, validate address scope directly without blocking on DNS errors
      if (lowerHost.matches("^[0-9.]+$") || lowerHost.contains(":")) {
        InetAddress addr = InetAddress.getByName(lowerHost);
        if (addr.isAnyLocalAddress()
            || addr.isLoopbackAddress()
            || addr.isLinkLocalAddress()
            || addr.isSiteLocalAddress()
            || addr.isMulticastAddress()) {
          return new WebhookValidationResult(
              false, null, "Private or loopback webhook addresses are not permitted.");
        }
      }

      return new WebhookValidationResult(true, uri.toString(), null);
    } catch (Exception ex) {
      return new WebhookValidationResult(false, null, "Enter a valid HTTPS webhook URL.");
    }
  }
}
