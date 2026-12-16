# Stage 1: Build the Java 21 + Spring Boot 3.4 fat JAR
FROM maven:3.9-eclipse-temurin-21-alpine AS builder
WORKDIR /build

COPY pom.xml ./
RUN mvn -B -q dependency:go-offline

COPY src ./src
RUN mvn -B -q clean package -DskipTests

# Stage 2: Minimal Java 21 JRE runtime (non-root)
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app

RUN addgroup -S dinelink && adduser -S dinelink -G dinelink
COPY --from=builder /build/target/dinelink-backend-*.jar /app/app.jar
RUN chown -R dinelink:dinelink /app

USER dinelink

EXPOSE 8080

HEALTHCHECK --interval=20s --timeout=5s --start-period=30s --retries=5 \
  CMD wget -qO- http://127.0.0.1:8080/api/health > /dev/null || exit 1

ENTRYPOINT ["java", "-XX:+UseContainerSupport", "-XX:MaxRAMPercentage=75.0", "-jar", "/app/app.jar"]
