package com.dinelink.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PricingService {

  private static final DateTimeFormatter TIME_FMT =
      DateTimeFormatter.ofPattern("hh:mm a", Locale.US);
  private static final Pattern LEGACY_MOD_PRICE = Pattern.compile("\\+[₹$](\\d+)");

  private final ObjectMapper objectMapper;

  public PricingService(ObjectMapper objectMapper) {
    this.objectMapper = objectMapper;
  }

  public record ActiveScheduleResult(String mode, ObjectNode activeSchedule) {}

  public record ValidatedOrderResult(ArrayNode items, int totalAmount, boolean hasCombo) {}

  public String formatTimeNow() {
    return LocalTime.now(ZoneId.systemDefault()).format(TIME_FMT);
  }

  public String formatMinutes(int totalMinutes) {
    int normalized = ((totalMinutes % 1440) + 1440) % 1440;
    int h = normalized / 60;
    int m = normalized % 60;
    String period = h < 12 ? "AM" : "PM";
    int displayHour = (h % 12 == 0) ? 12 : (h % 12);
    if (m == 0) {
      return displayHour + " " + period;
    }
    return String.format(Locale.US, "%d:%02d %s", displayHour, m, period);
  }

  public String formatTimeWindow(int startMinutes, int endMinutes) {
    return formatMinutes(startMinutes) + " – " + formatMinutes(endMinutes);
  }

  public String getTableLocationLabel(ObjectNode zone, ObjectNode table) {
    if (zone == null || table == null) {
      return "";
    }
    String tableRoomId = table.path("roomId").asText("");
    String tableFloorId = table.path("floorId").asText("");

    ObjectNode matchedRoom = null;
    JsonNode rooms = zone.path("rooms");
    if (rooms.isArray()) {
      for (JsonNode r : rooms) {
        if (r.isObject() && r.path("id").asText("").equals(tableRoomId)) {
          matchedRoom = (ObjectNode) r;
          break;
        }
      }
    }

    String resolvedFloorId =
        !tableFloorId.isEmpty()
            ? tableFloorId
            : (matchedRoom != null ? matchedRoom.path("floorId").asText("") : "");

    ObjectNode matchedFloor = null;
    JsonNode floors = zone.path("floors");
    if (floors.isArray()) {
      for (JsonNode f : floors) {
        if (f.isObject() && f.path("id").asText("").equals(resolvedFloorId)) {
          matchedFloor = (ObjectNode) f;
          break;
        }
      }
    }

    List<String> parts = new ArrayList<>();
    if (matchedFloor != null && !matchedFloor.path("name").asText("").isEmpty()) {
      parts.add(matchedFloor.path("name").asText());
    }
    if (matchedRoom != null && !matchedRoom.path("name").asText("").isEmpty()) {
      parts.add(matchedRoom.path("name").asText());
    }
    if (!parts.isEmpty()) {
      return String.join(" · ", parts);
    }
    String subtitle = table.path("subtitle").asText("");
    return !subtitle.isEmpty() ? subtitle : zone.path("venueName").asText("");
  }

  public ActiveScheduleResult resolveActiveSchedule(ObjectNode state) {
    String mode = state.path("settings").path("timeMenuMode").asText("manual");
    if ("disabled".equals(mode)) {
      return new ActiveScheduleResult(mode, null);
    }

    JsonNode schedules = state.path("schedules");
    if (!schedules.isArray()) {
      return new ActiveScheduleResult(mode, null);
    }

    if ("auto".equals(mode)) {
      LocalTime now = LocalTime.now(ZoneId.systemDefault());
      int nowMinutes = now.getHour() * 60 + now.getMinute();
      for (JsonNode node : schedules) {
        if (!node.isObject()) continue;
        ObjectNode sched = (ObjectNode) node;
        if (!sched.path("enabled").asBoolean(true)) continue;
        int start = sched.path("startMinutes").asInt(420);
        int end = getEffectiveEndMinutes(sched);
        boolean inside =
            start <= end
                ? (nowMinutes >= start && nowMinutes < end)
                : (nowMinutes >= start || nowMinutes < end);
        if (inside) {
          return new ActiveScheduleResult(mode, sched);
        }
      }
      return new ActiveScheduleResult(mode, null);
    }

    for (JsonNode node : schedules) {
      if (!node.isObject()) continue;
      ObjectNode sched = (ObjectNode) node;
      if (sched.path("isActive").asBoolean(false) && sched.path("enabled").asBoolean(true)) {
        return new ActiveScheduleResult(mode, sched);
      }
    }
    return new ActiveScheduleResult(mode, null);
  }

  private int getEffectiveEndMinutes(ObjectNode sched) {
    int end = sched.path("endMinutes").asInt(660);
    JsonNode ext = sched.get("extendedUntilMinutes");
    if (ext != null && ext.isNumber() && ext.asInt() > end) {
      return ext.asInt();
    }
    return end;
  }

  public ValidatedOrderResult validateAndPriceItems(
      ObjectNode state, ObjectNode zone, JsonNode rawItemsNode) {
    if (rawItemsNode == null
        || !rawItemsNode.isArray()
        || rawItemsNode.isEmpty()
        || rawItemsNode.size() > 40) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Order items required (1–40 lines).");
    }

    ActiveScheduleResult schedInfo = resolveActiveSchedule(state);
    ObjectNode activeSchedule = schedInfo.activeSchedule();
    int scheduleDisc =
        (!"disabled".equals(schedInfo.mode())
                && activeSchedule != null
                && activeSchedule.path("discountPercent").asInt(0) > 0)
            ? activeSchedule.path("discountPercent").asInt(0)
            : 0;

    ArrayNode menuItems =
        state.path("menuItems").isArray()
            ? (ArrayNode) state.path("menuItems")
            : objectMapper.createArrayNode();
    ArrayNode promotions =
        state.path("promotions").isArray()
            ? (ArrayNode) state.path("promotions")
            : objectMapper.createArrayNode();

    String zoneId = zone.path("id").asText("dining");
    ArrayNode validatedItems = objectMapper.createArrayNode();
    int totalAmount = 0;
    boolean hasCombo = false;

    for (JsonNode rawItem : rawItemsNode) {
      int qty = Math.min(50, Math.max(1, (int) Math.round(rawItem.path("qty").asDouble(1))));
      String menuItemId = rawItem.path("menuItemId").asText("");
      ObjectNode dish = !menuItemId.isEmpty() ? findMenuItemById(menuItems, menuItemId) : null;

      if (!menuItemId.isEmpty() && dish == null) {
        throw new ResponseStatusException(
            HttpStatus.BAD_REQUEST, "One or more menu items no longer exist.");
      }
      if (dish != null && "out_of_stock".equals(dish.path("stockStatus").asText(""))) {
        throw new ResponseStatusException(
            HttpStatus.CONFLICT, dish.path("name").asText("Item") + " is currently out of stock.");
      }

      List<String> cleanMods = extractCleanModifiers(rawItem.get("modifiers"));
      boolean isCombo = rawItem.path("isCombo").asBoolean(false);
      int verifiedPrice = Math.max(1, (int) Math.round(rawItem.path("price").asDouble(1)));

      if (dish != null) {
        int bestPct = dish.path("promoDiscountPercent").asInt(0);
        if (scheduleDisc > bestPct && activeSchedule != null) {
          String schedId = activeSchedule.path("id").asText("");
          String dishSchedId = dish.path("scheduleId").asText("all");
          boolean matchesSchedule =
              "happy_hour".equals(schedId)
                  ? (arrayContainsText(dish.get("categoryTags"), "drinks")
                      || "dish-iced-latte".equals(dish.path("id").asText("")))
                  : (schedId.equals(dishSchedId) || "all".equals(dishSchedId));
          if (matchesSchedule) {
            bestPct = scheduleDisc;
          }
        }

        for (JsonNode p : promotions) {
          if (!p.isObject()) continue;
          if (!p.path("active").asBoolean(false)) continue;
          if (!"percent_off".equals(p.path("promoType").asText(""))) continue;
          int discVal = p.path("discountValue").asInt(0);
          if (discVal <= 0) continue;

          String scope = p.path("scope").asText("all");
          boolean matches =
              "all".equals(scope)
                  || ("zone".equals(scope) && zoneId.equals(p.path("zoneId").asText("")))
                  || ("tag".equals(scope)
                      && !p.path("tagId").asText("").isEmpty()
                      && arrayContainsText(dish.get("categoryTags"), p.path("tagId").asText("")));
          if (matches && discVal > bestPct) {
            bestPct = discVal;
          }
        }

        int base = dish.path("price").asInt(1);
        JsonNode comboNode = dish.get("comboOffer");
        JsonNode portionsNode = dish.get("portions");
        if (isCombo && comboNode != null && comboNode.isObject()) {
          base = Math.max(1, comboNode.path("bundlePrice").asInt(base));
        } else if (portionsNode != null && portionsNode.isArray() && !portionsNode.isEmpty()) {
          String rawName = rawItem.path("name").asText("");
          JsonNode matchedPortion = null;
          JsonNode defaultPortion = null;
          for (JsonNode po : portionsNode) {
            if (!po.isObject()) continue;
            String poName = po.path("name").asText("");
            if (!poName.isEmpty() && rawName.contains("(" + poName + ")")) {
              matchedPortion = po;
              break;
            }
            if (po.path("isDefault").asBoolean(false) && defaultPortion == null) {
              defaultPortion = po;
            }
          }
          if (matchedPortion == null) {
            matchedPortion = defaultPortion != null ? defaultPortion : portionsNode.get(0);
          }
          int poPrice = Math.max(1, matchedPortion.path("price").asInt(base));
          base =
              bestPct > 0
                  ? Math.max(1, (int) Math.round(poPrice * (1.0 - bestPct / 100.0)))
                  : poPrice;
        } else if (bestPct > 0) {
          base = Math.max(1, (int) Math.round(base * (1.0 - bestPct / 100.0)));
        }

        int extras = computeExtras(dish, cleanMods);
        verifiedPrice = base + extras;
      }

      ObjectNode outItem = objectMapper.createObjectNode();
      if (!menuItemId.isEmpty()) {
        outItem.put("menuItemId", menuItemId);
      }
      String fallbackName = dish != null ? dish.path("name").asText("Menu Item") : "Menu Item";
      String itemName = rawItem.path("name").asText(fallbackName).trim();
      if (itemName.isEmpty()) itemName = fallbackName;
      if (itemName.length() > 140) itemName = itemName.substring(0, 140);
      outItem.put("name", itemName);
      outItem.put("qty", qty);
      outItem.put("price", verifiedPrice);
      if (!cleanMods.isEmpty()) {
        ArrayNode modsArr = objectMapper.createArrayNode();
        cleanMods.forEach(modsArr::add);
        outItem.set("modifiers", modsArr);
      }
      outItem.put("isCombo", isCombo);
      if (rawItem.has("comboSavingsText") && rawItem.get("comboSavingsText").isTextual()) {
        String txt = rawItem.get("comboSavingsText").asText();
        outItem.put("comboSavingsText", txt.length() > 120 ? txt.substring(0, 120) : txt);
      }

      validatedItems.add(outItem);
      totalAmount += verifiedPrice * qty;
      if (isCombo) {
        hasCombo = true;
      }
    }

    return new ValidatedOrderResult(validatedItems, totalAmount, hasCombo);
  }

  private int computeExtras(ObjectNode dish, List<String> cleanMods) {
    int extras = 0;
    JsonNode optionGroups = dish.get("optionGroups");
    JsonNode legacyMods = dish.get("modifiers");

    for (String modStr : cleanMods) {
      Integer matchedChoicePrice = null;
      if (optionGroups != null && optionGroups.isArray()) {
        outer:
        for (JsonNode g : optionGroups) {
          String gName = g.path("name").asText("");
          JsonNode choices = g.get("choices");
          if (choices != null && choices.isArray()) {
            for (JsonNode c : choices) {
              String cLabel = c.path("label").asText("");
              if (modStr.startsWith(gName + ": " + cLabel)) {
                matchedChoicePrice = Math.max(0, c.path("extraPrice").asInt(0));
                break outer;
              }
            }
          }
        }
      }
      if (matchedChoicePrice != null) {
        extras += matchedChoicePrice;
        continue;
      }
      if (arrayContainsText(legacyMods, modStr)) {
        Matcher m = LEGACY_MOD_PRICE.matcher(modStr);
        if (m.find()) {
          extras += Integer.parseInt(m.group(1));
        }
      }
    }
    return extras;
  }

  private List<String> extractCleanModifiers(JsonNode modsNode) {
    List<String> list = new ArrayList<>();
    if (modsNode != null && modsNode.isArray()) {
      for (JsonNode m : modsNode) {
        if (m.isTextual()) {
          String clean = m.asText().trim();
          if (clean.length() > 120) clean = clean.substring(0, 120);
          if (!clean.isEmpty()) list.add(clean);
        }
      }
    }
    return list;
  }

  private ObjectNode findMenuItemById(ArrayNode menuItems, String id) {
    for (JsonNode node : menuItems) {
      if (node.isObject() && id.equals(node.path("id").asText(""))) {
        return (ObjectNode) node;
      }
    }
    return null;
  }

  private boolean arrayContainsText(JsonNode arr, String target) {
    if (arr == null || !arr.isArray()) return false;
    for (JsonNode item : arr) {
      if (target.equals(item.asText(""))) return true;
    }
    return false;
  }
}
