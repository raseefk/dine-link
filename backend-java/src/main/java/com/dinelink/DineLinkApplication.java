package com.dinelink;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class DineLinkApplication {
  public static void main(String[] args) {
    SpringApplication.run(DineLinkApplication.class, args);
  }
}
