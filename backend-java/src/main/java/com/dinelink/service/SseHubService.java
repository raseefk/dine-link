package com.dinelink.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Service
public class SseHubService {

  private record ClientEntry(SseEmitter emitter, boolean isStaff, String qrTableId) {}

  private final ConcurrentHashMap<String, CopyOnWriteArrayList<ClientEntry>> tenantClients =
      new ConcurrentHashMap<>();
  private final ObjectMapper objectMapper;
  private final SeedDataService seedDataService;

  public SseHubService(ObjectMapper objectMapper, SeedDataService seedDataService) {
    this.objectMapper = objectMapper;
    this.seedDataService = seedDataService;
  }

  public SseEmitter subscribe(
      String tenantSlug, boolean isStaff, String qrTableId, ObjectNode fullState) {
    SseEmitter emitter = new SseEmitter(0L);
    ClientEntry entry = new ClientEntry(emitter, isStaff, isStaff ? null : qrTableId);
    List<ClientEntry> list =
        tenantClients.computeIfAbsent(tenantSlug, k -> new CopyOnWriteArrayList<>());
    list.add(entry);

    Runnable cleanup = () -> removeClient(tenantSlug, entry);
    emitter.onCompletion(cleanup);
    emitter.onTimeout(cleanup);
    emitter.onError(ex -> cleanup.run());

    try {
      JsonNode payload =
          isStaff ? fullState : seedDataService.sanitizePublicState(fullState, qrTableId);
      emitter.send(
          SseEmitter.event()
              .name("state")
              .data(objectMapper.writeValueAsString(payload), MediaType.APPLICATION_JSON));
    } catch (IOException ex) {
      cleanup.run();
    }
    return emitter;
  }

  public void broadcast(String tenantSlug, ObjectNode fullState) {
    List<ClientEntry> list = tenantClients.get(tenantSlug);
    if (list == null || list.isEmpty()) {
      return;
    }
    String staffJson = null;

    for (ClientEntry entry : list) {
      try {
        String payload;
        if (entry.isStaff()) {
          if (staffJson == null) {
            staffJson = objectMapper.writeValueAsString(fullState);
          }
          payload = staffJson;
        } else {
          payload =
              objectMapper.writeValueAsString(
                  seedDataService.sanitizePublicState(fullState, entry.qrTableId()));
        }
        entry
            .emitter()
            .send(SseEmitter.event().name("state").data(payload, MediaType.APPLICATION_JSON));
      } catch (Exception ex) {
        removeClient(tenantSlug, entry);
      }
    }
  }

  @Scheduled(fixedRate = 20_000)
  public void sendHeartbeats() {
    tenantClients.forEach(
        (slug, list) -> {
          for (ClientEntry entry : list) {
            try {
              entry.emitter().send(SseEmitter.event().comment("ping"));
            } catch (Exception ex) {
              removeClient(slug, entry);
            }
          }
        });
  }

  public void disconnectTenant(String tenantSlug, ObjectNode blockPayload) {
    CopyOnWriteArrayList<ClientEntry> list = tenantClients.remove(tenantSlug);
    if (list == null || list.isEmpty()) {
      return;
    }
    String json = null;
    if (blockPayload != null) {
      try {
        json = objectMapper.writeValueAsString(blockPayload);
      } catch (Exception ignored) {
        // Ignore serialization errors
      }
    }
    for (ClientEntry entry : list) {
      try {
        if (json != null) {
          entry
              .emitter()
              .send(SseEmitter.event().name("tenant_blocked").data(json, MediaType.APPLICATION_JSON));
        }
        entry.emitter().complete();
      } catch (Exception ignored) {
        // Already closed
      }
    }
  }

  private void removeClient(String tenantSlug, ClientEntry entry) {
    CopyOnWriteArrayList<ClientEntry> list = tenantClients.get(tenantSlug);
    if (list != null) {
      list.remove(entry);
    }
  }
}
