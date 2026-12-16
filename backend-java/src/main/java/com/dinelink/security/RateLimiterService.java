package com.dinelink.security;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
public class RateLimiterService {

  private static final class Bucket {
    final AtomicInteger count = new AtomicInteger(0);
    volatile long resetAt;

    Bucket(long resetAt) {
      this.resetAt = resetAt;
    }
  }

  private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();

  public boolean allow(String key, int maxRequests, long windowMs) {
    long now = System.currentTimeMillis();
    Bucket bucket =
        buckets.compute(
            key,
            (k, existing) -> {
              if (existing == null || now > existing.resetAt) {
                Bucket fresh = new Bucket(now + windowMs);
                fresh.count.set(1);
                return fresh;
              }
              existing.count.incrementAndGet();
              return existing;
            });
    return bucket.count.get() <= maxRequests;
  }

  @Scheduled(fixedRate = 300_000)
  public void cleanupExpiredBuckets() {
    long now = System.currentTimeMillis();
    buckets.entrySet().removeIf(entry -> now > entry.getValue().resetAt);
  }
}
