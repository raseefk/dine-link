package com.dinelink.controller;

import com.dinelink.entity.TenantEntity;
import com.dinelink.repository.TenantRepository;
import com.dinelink.security.SystemAdminAuthService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
public class TenantDirectoryController {

  private final TenantRepository tenantRepository;
  private final SystemAdminAuthService systemAdminAuthService;
  private final ObjectMapper objectMapper;

  public TenantDirectoryController(
      TenantRepository tenantRepository,
      SystemAdminAuthService systemAdminAuthService,
      ObjectMapper objectMapper) {
    this.tenantRepository = tenantRepository;
    this.systemAdminAuthService = systemAdminAuthService;
    this.objectMapper = objectMapper;
  }

  @GetMapping("/health")
  public ObjectNode health() {
    ObjectNode res = objectMapper.createObjectNode();
    res.put("ok", true);
    res.put("engine", "java-spring-boot-3.4");
    res.put("database", "postgresql");
    res.put("tenantsCount", tenantRepository.count());
    return res;
  }

  @GetMapping("/tenants")
  @Transactional(readOnly = true)
  public ArrayNode listTenants(HttpServletRequest request) {
    if (!systemAdminAuthService.isValidAdminRequest(request)) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN,
          "Tenant directory is restricted to System Administrators. Sign in to access your assigned restaurant.");
    }
    List<TenantEntity> all = tenantRepository.findAllByOrderByCreatedAtAsc();
    ArrayNode list = objectMapper.createArrayNode();
    for (TenantEntity t : all) {
      ObjectNode node = objectMapper.createObjectNode();
      node.put("slug", t.getSlug());
      node.put("name", t.getName());
      if (t.getTagline() != null) {
        node.put("tagline", t.getTagline());
      }
      node.put("currencySymbol", t.getCurrencySymbol());
      node.put("createdAt", t.getCreatedAt());
      list.add(node);
    }
    return list;
  }
}
