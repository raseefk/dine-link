import type { AppState, MenuItem, MenuSchedule } from '../types.ts';

export function formatMinutes(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  const period = h < 12 ? 'AM' : 'PM';
  const displayHour = h % 12 === 0 ? 12 : h % 12;
  return m === 0
    ? `${displayHour} ${period}`
    : `${displayHour}:${m.toString().padStart(2, '0')} ${period}`;
}

export function formatHour(hour: number): string {
  return formatMinutes(hour * 60);
}

export function formatTimeWindow(startMinutes: number, endMinutes: number): string {
  return `${formatMinutes(startMinutes)} – ${formatMinutes(endMinutes)}`;
}

export function getEffectiveEndMinutes(schedule: MenuSchedule): number {
  if (
    typeof schedule.extendedUntilMinutes === 'number' &&
    schedule.extendedUntilMinutes > schedule.endMinutes
  ) {
    return schedule.extendedUntilMinutes;
  }
  return schedule.endMinutes;
}

export function isWithinScheduleWindow(
  schedule: MenuSchedule,
  nowMinutes: number
): boolean {
  const start = schedule.startMinutes;
  const end = getEffectiveEndMinutes(schedule);
  if (start <= end) {
    return nowMinutes >= start && nowMinutes < end;
  }
  return nowMinutes >= start || nowMinutes < end;
}

export function resolveActiveSchedule(
  state: AppState,
  nowDate = new Date()
): {
  mode: AppState['settings']['timeMenuMode'];
  activeSchedule: MenuSchedule | null;
  displayLabel: string;
  nowMinutes: number;
} {
  const mode = state.settings.timeMenuMode || 'manual';
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  if (mode === 'disabled') {
    return {
      mode,
      activeSchedule: null,
      displayLabel: 'All-Day Menu (Time menus disabled)',
      nowMinutes,
    };
  }

  if (mode === 'auto') {
    const matched =
      state.schedules.find(
        (s) => s.enabled !== false && isWithinScheduleWindow(s, nowMinutes)
      ) || null;

    if (matched) {
      const effectiveEnd = getEffectiveEndMinutes(matched);
      const isExtended = effectiveEnd > matched.endMinutes;
      return {
        mode,
        activeSchedule: matched,
        displayLabel: `Auto · ${matched.name} (${formatTimeWindow(
          matched.startMinutes,
          effectiveEnd
        )}${isExtended ? ' Extended' : ''})`,
        nowMinutes,
      };
    }

    const leftoverActive = state.schedules.some(
      (s) =>
        s.enabled !== false &&
        s.keepUntilSoldOut &&
        nowMinutes >= getEffectiveEndMinutes(s) &&
        state.menuItems.some(
          (m) => m.scheduleId === s.id && m.stockStatus !== 'out_of_stock'
        )
    );

    return {
      mode,
      activeSchedule: null,
      displayLabel: leftoverActive
        ? 'Auto · All-Day + Meals Available Until Sold Out'
        : 'Auto · All-Day Menu (between scheduled slots)',
      nowMinutes,
    };
  }

  const manualActive =
    state.schedules.find((s) => s.isActive && s.enabled !== false) || null;

  if (manualActive) {
    const effectiveEnd = getEffectiveEndMinutes(manualActive);
    const isExtended = effectiveEnd > manualActive.endMinutes;
    return {
      mode,
      activeSchedule: manualActive,
      displayLabel: `${manualActive.name} (${formatTimeWindow(
        manualActive.startMinutes,
        effectiveEnd
      )}${isExtended ? ' Extended' : ''})`,
      nowMinutes,
    };
  }

  return {
    mode,
    activeSchedule: null,
    displayLabel: 'All-Day Menu',
    nowMinutes,
  };
}

/**
 * Determines whether a dining dish should be visible on the Diner Menu,
 * and whether it is being shown as a post-cutoff "Until Sold Out" leftover meal.
 */
export function evaluateDishVisibility(
  dish: MenuItem,
  state: AppState,
  scheduleInfo: ReturnType<typeof resolveActiveSchedule>
): { visible: boolean; isUntilSoldOutCarryover: boolean } {
  if (scheduleInfo.mode === 'disabled') {
    return { visible: true, isUntilSoldOutCarryover: false };
  }
  if (!dish.scheduleId || dish.scheduleId === 'all') {
    return { visible: true, isUntilSoldOutCarryover: false };
  }
  if (scheduleInfo.activeSchedule?.id === dish.scheduleId) {
    return { visible: true, isUntilSoldOutCarryover: false };
  }

  // Check if the dish's schedule allows "Keep Serving Until Sold Out" after its cutoff
  const dishSchedule = state.schedules.find((s) => s.id === dish.scheduleId);
  if (
    dishSchedule &&
    dishSchedule.enabled !== false &&
    dishSchedule.keepUntilSoldOut &&
    dish.stockStatus !== 'out_of_stock'
  ) {
    const pastEnd = scheduleInfo.nowMinutes >= getEffectiveEndMinutes(dishSchedule);
    if (scheduleInfo.mode === 'manual' || pastEnd) {
      return { visible: true, isUntilSoldOutCarryover: true };
    }
  }

  return { visible: false, isUntilSoldOutCarryover: false };
}
