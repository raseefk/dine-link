package com.dinelink.controller;

import com.dinelink.security.QrCryptoService;
import com.dinelink.security.TenantAuthService;
import com.dinelink.security.TenantSecurityFilter;
import com.dinelink.service.SseHubService;
import com.dinelink.service.TenantOperationsService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping({"/api/t/{slug}", "/api"})
public class TenantApiController {

  private final TenantOperationsService ops;
  private final TenantAuthService authService;
  private final SseHubService sseHubService;
  private final ObjectMapper objectMapper;

  public TenantApiController(
      TenantOperationsService ops,
      TenantAuthService authService,
      SseHubService sseHubService,
      ObjectMapper objectMapper) {
    this.ops = ops;
    this.authService = authService;
    this.sseHubService = sseHubService;
    this.objectMapper = objectMapper;
  }

  // ==================== STATE, STREAM & RESET ====================

  @GetMapping("/state")
  public ObjectNode getState(HttpServletRequest request) {
    String slug = resolveSlug(request);
    boolean isStaff = authService.isValidStaffRequest(request, slug);
    QrCryptoService.QrPayload qr = resolveQrContext(request);
    return ops.getStateSnapshot(slug, isStaff, qr != null ? qr.tableId() : null);
  }

  @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
  public SseEmitter stream(
      HttpServletRequest request,
      HttpServletResponse response,
      @RequestParam(value = "ticket", required = false) String ticket) {
    String slug = resolveSlug(request);
    boolean isStaff =
        Boolean.TRUE.equals(request.getAttribute(TenantSecurityFilter.ATTR_SSE_STAFF_VERIFIED))
            || authService.isValidStaffRequest(request, slug);
    if (!isStaff && ticket != null && !ticket.isBlank()) {
      isStaff = authService.consumeSseTicket(ticket, slug);
    }

    response.setHeader("Cache-Control", "no-cache, no-transform");
    response.setHeader("X-Accel-Buffering", "no");

    QrCryptoService.QrPayload qr = resolveQrContext(request);
    ObjectNode fullState = ops.getStateSnapshot(slug, true);
    return sseHubService.subscribe(slug, isStaff, qr != null ? qr.tableId() : null, fullState);
  }

  @PostMapping("/reset")
  public ObjectNode reset(HttpServletRequest request) {
    return ops.resetTenantState(resolveSlug(request));
  }

  // ==================== PINGS & TABLE SETTLEMENT ====================

  @PostMapping("/pings")
  public ResponseEntity<ObjectNode> createPing(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    ObjectNode input = enforceQrTableBinding(request, safeBody(body));
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createPing(resolveSlug(request), input));
  }

  @PostMapping("/pings/{id}/resolve")
  public ObjectNode resolvePing(HttpServletRequest request, @PathVariable("id") String id) {
    return ops.resolvePing(resolveSlug(request), id);
  }

  @PostMapping("/tables/{tableId}/settle")
  public ObjectNode settleTable(
      HttpServletRequest request,
      @PathVariable("tableId") String tableId,
      @RequestBody(required = false) ObjectNode body) {
    return ops.settleTable(resolveSlug(request), tableId, safeBody(body));
  }

  // ==================== ORDERS & BILL REQUESTS ====================

  @PostMapping("/orders")
  public ResponseEntity<ObjectNode> createOrder(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    ObjectNode input = enforceQrTableBinding(request, safeBody(body));
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createOrder(resolveSlug(request), input));
  }

  @PostMapping("/orders/{id}/advance")
  public ObjectNode advanceOrder(HttpServletRequest request, @PathVariable("id") String id) {
    return ops.advanceOrder(resolveSlug(request), id);
  }

  @PostMapping("/bill/request")
  public ObjectNode requestBill(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    ObjectNode input = enforceQrTableBinding(request, safeBody(body));
    return ops.requestBill(resolveSlug(request), input);
  }

  // ==================== MENU CRUD, STOCK, VOTE & SCHEDULE ====================

  @PostMapping("/menu")
  public ResponseEntity<ObjectNode> createMenuItem(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createMenuItem(resolveSlug(request), safeBody(body)));
  }

  @PutMapping("/menu/{id}")
  public ObjectNode updateMenuItem(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ops.updateMenuItem(resolveSlug(request), id, safeBody(body));
  }

  @DeleteMapping("/menu/{id}")
  public ObjectNode deleteMenuItem(HttpServletRequest request, @PathVariable("id") String id) {
    ops.deleteMenuItem(resolveSlug(request), id);
    return okResponse();
  }

  @PostMapping("/menu/{id}/stock")
  public ObjectNode updateStock(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ops.updateStock(resolveSlug(request), id, safeBody(body));
  }

  @PostMapping("/menu/{id}/vote")
  public ObjectNode voteMenuItem(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ops.voteMenuItem(resolveSlug(request), id, safeBody(body));
  }

  @PostMapping("/menu/{id}/schedule")
  public ObjectNode assignMenuSchedule(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ops.assignMenuSchedule(resolveSlug(request), id, safeBody(body));
  }

  // ==================== ZONES / FLOORS / ROOMS / TABLES ====================

  @PostMapping("/zones")
  public ResponseEntity<ObjectNode> createZone(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createZone(resolveSlug(request), safeBody(body)));
  }

  @PutMapping("/zones/{id}")
  public ObjectNode updateZone(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ops.updateZone(resolveSlug(request), id, safeBody(body));
  }

  @DeleteMapping("/zones/{id}")
  public ObjectNode deleteZone(HttpServletRequest request, @PathVariable("id") String id) {
    ops.deleteZone(resolveSlug(request), id);
    return okResponse();
  }

  @PostMapping("/zones/{id}/buttons")
  public ObjectNode updateZoneButtons(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ops.updateZoneButtons(resolveSlug(request), id, safeBody(body));
  }

  @PostMapping("/zones/{id}/floors")
  public ResponseEntity<ObjectNode> createFloor(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createFloor(resolveSlug(request), id, safeBody(body)));
  }

  @PutMapping("/zones/{id}/floors/{floorId}")
  public ObjectNode updateFloor(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @PathVariable("floorId") String floorId,
      @RequestBody(required = false) ObjectNode body) {
    return ops.updateFloor(resolveSlug(request), id, floorId, safeBody(body));
  }

  @DeleteMapping("/zones/{id}/floors/{floorId}")
  public ObjectNode deleteFloor(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @PathVariable("floorId") String floorId) {
    ops.deleteFloor(resolveSlug(request), id, floorId);
    return okResponse();
  }

  @PostMapping("/zones/{id}/rooms")
  public ResponseEntity<ObjectNode> createRoom(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createRoom(resolveSlug(request), id, safeBody(body)));
  }

  @PutMapping("/zones/{id}/rooms/{roomId}")
  public ObjectNode updateRoom(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @PathVariable("roomId") String roomId,
      @RequestBody(required = false) ObjectNode body) {
    return ops.updateRoom(resolveSlug(request), id, roomId, safeBody(body));
  }

  @DeleteMapping("/zones/{id}/rooms/{roomId}")
  public ObjectNode deleteRoom(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @PathVariable("roomId") String roomId) {
    ops.deleteRoom(resolveSlug(request), id, roomId);
    return okResponse();
  }

  @PostMapping("/zones/{id}/tables")
  public ResponseEntity<ObjectNode> createTables(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createTables(resolveSlug(request), id, safeBody(body)));
  }

  @PutMapping("/zones/{id}/tables/{tableId}")
  public ObjectNode updateTable(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @PathVariable("tableId") String tableId,
      @RequestBody(required = false) ObjectNode body) {
    return ops.updateTable(resolveSlug(request), id, tableId, safeBody(body));
  }

  @DeleteMapping("/zones/{id}/tables/{tableId}")
  public ObjectNode deleteTable(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @PathVariable("tableId") String tableId) {
    return ops.deleteTable(resolveSlug(request), id, tableId);
  }

  // ==================== SETTINGS, ANNOUNCEMENTS, TAGS, SCHEDULES, PROMOS, VOUCHERS, WEBHOOKS ====================

  @PostMapping("/settings")
  public ObjectNode updateSettings(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    return ops.updateSettings(resolveSlug(request), safeBody(body));
  }

  @PostMapping("/announcements")
  public ObjectNode updateAnnouncement(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    return ops.updateAnnouncement(resolveSlug(request), safeBody(body));
  }

  @PostMapping("/tags")
  public ResponseEntity<ObjectNode> createTag(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createTag(resolveSlug(request), safeBody(body)));
  }

  @DeleteMapping("/tags/{id}")
  public ObjectNode deleteTag(HttpServletRequest request, @PathVariable("id") String id) {
    ops.deleteTag(resolveSlug(request), id);
    return okResponse();
  }

  @PostMapping("/schedules")
  public ResponseEntity<ObjectNode> createSchedule(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createSchedule(resolveSlug(request), safeBody(body)));
  }

  @DeleteMapping("/schedules/{id}")
  public ObjectNode deleteSchedule(HttpServletRequest request, @PathVariable("id") String id) {
    ops.deleteSchedule(resolveSlug(request), id);
    return okResponse();
  }

  @PostMapping("/schedules/{id}/activate")
  public ArrayNode activateSchedule(HttpServletRequest request, @PathVariable("id") String id) {
    return ops.activateSchedule(resolveSlug(request), id);
  }

  @PostMapping("/schedules/{id}/update")
  public ObjectNode updateSchedule(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ops.updateSchedule(resolveSlug(request), id, safeBody(body));
  }

  @PostMapping("/promotions")
  public ResponseEntity<ObjectNode> createPromotion(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createPromotion(resolveSlug(request), safeBody(body)));
  }

  @PutMapping("/promotions/{id}")
  public ObjectNode updatePromotion(
      HttpServletRequest request,
      @PathVariable("id") String id,
      @RequestBody(required = false) ObjectNode body) {
    return ops.updatePromotion(resolveSlug(request), id, safeBody(body));
  }

  @DeleteMapping("/promotions/{id}")
  public ObjectNode deletePromotion(HttpServletRequest request, @PathVariable("id") String id) {
    ops.deletePromotion(resolveSlug(request), id);
    return okResponse();
  }

  @PostMapping("/vouchers")
  public ResponseEntity<ObjectNode> createVoucher(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(ops.createVoucher(resolveSlug(request), safeBody(body)));
  }

  @PostMapping("/vouchers/{code}/redeem")
  public ObjectNode redeemVoucher(
      HttpServletRequest request,
      @PathVariable("code") String code,
      @RequestBody(required = false) ObjectNode body) {
    return ops.redeemVoucher(resolveSlug(request), code, safeBody(body));
  }

  @PostMapping("/webhooks/test")
  public ObjectNode testWebhook(HttpServletRequest request) {
    return ops.testWebhook(resolveSlug(request));
  }

  @PostMapping("/webhooks/inbound-86")
  public ObjectNode inbound86Webhook(
      HttpServletRequest request, @RequestBody(required = false) ObjectNode body) {
    return ops.inbound86Webhook(resolveSlug(request), safeBody(body));
  }

  private String resolveSlug(HttpServletRequest request) {
    Object attr = request.getAttribute(TenantSecurityFilter.ATTR_TENANT_SLUG);
    return attr instanceof String s && !s.isBlank() ? s : TenantAuthService.DEFAULT_TENANT_SLUG;
  }

  private QrCryptoService.QrPayload resolveQrContext(HttpServletRequest request) {
    Object attr = request.getAttribute(TenantSecurityFilter.ATTR_QR_CONTEXT);
    return attr instanceof QrCryptoService.QrPayload qr ? qr : null;
  }

  private ObjectNode enforceQrTableBinding(HttpServletRequest request, ObjectNode body) {
    QrCryptoService.QrPayload qr = resolveQrContext(request);
    if (qr == null) {
      return body;
    }
    String reqZone = body.path("zoneId").asText("").trim();
    String reqTable = body.path("tableId").asText("").trim();
    if ((!reqZone.isEmpty() && !reqZone.equals(qr.zoneId()))
        || (!reqTable.isEmpty() && !reqTable.equals(qr.tableId()))) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN,
          "QR_TABLE_MISMATCH: Your table QR code can only submit requests for your assigned table.");
    }
    ObjectNode locked = body.deepCopy();
    locked.put("zoneId", qr.zoneId());
    locked.put("tableId", qr.tableId());
    return locked;
  }

  private ObjectNode safeBody(ObjectNode body) {
    return body != null ? body : objectMapper.createObjectNode();
  }

  private ObjectNode okResponse() {
    ObjectNode node = objectMapper.createObjectNode();
    node.put("ok", true);
    return node;
  }
}
