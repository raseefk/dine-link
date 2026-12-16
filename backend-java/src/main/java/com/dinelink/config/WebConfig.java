package com.dinelink.config;

import com.dinelink.repository.TenantRepository;
import com.dinelink.security.QrCryptoService;
import com.dinelink.security.RateLimiterService;
import com.dinelink.security.TenantAuthService;
import com.dinelink.security.TenantSecurityFilter;
import com.dinelink.security.UrlValidationService;
import com.dinelink.service.SeedDataService;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
public class WebConfig {

  @Bean
  public PasswordEncoder passwordEncoder() {
    return new BCryptPasswordEncoder(12);
  }

  @Bean
  public FilterRegistrationBean<TenantSecurityFilter> tenantSecurityFilterRegistration(
      TenantRepository tenantRepository,
      TenantAuthService authService,
      QrCryptoService qrCryptoService,
      SeedDataService seedDataService,
      RateLimiterService rateLimiter,
      UrlValidationService urlValidation) {
    TenantSecurityFilter filter =
        new TenantSecurityFilter(
            tenantRepository, authService, qrCryptoService, seedDataService, rateLimiter, urlValidation);
    FilterRegistrationBean<TenantSecurityFilter> bean = new FilterRegistrationBean<>();
    bean.setFilter(filter);
    bean.addUrlPatterns("/api/*");
    bean.setOrder(1);
    return bean;
  }
}
