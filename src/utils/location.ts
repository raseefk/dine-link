import type { FloorInfo, RoomInfo, TableInfo, ZoneConfig } from '../types.ts';

export function getTableFloor(zone: ZoneConfig | undefined, table: TableInfo | undefined): FloorInfo | undefined {
  if (!zone || !table) return undefined;
  const room = zone.rooms?.find((r) => r.id === table.roomId);
  const floorId = table.floorId || room?.floorId;
  return zone.floors?.find((f) => f.id === floorId);
}

export function getTableRoom(zone: ZoneConfig | undefined, table: TableInfo | undefined): RoomInfo | undefined {
  if (!zone || !table) return undefined;
  return zone.rooms?.find((r) => r.id === table.roomId);
}

/**
 * Formats a concise human-readable spatial breadcrumb for a table:
 * e.g. "Ground Floor · Main Espresso Hall"
 */
export function getTableLocationLabel(
  zone: ZoneConfig | undefined,
  table: TableInfo | undefined,
  separator = ' · '
): string {
  if (!zone || !table) return '';
  const floor = getTableFloor(zone, table);
  const room = getTableRoom(zone, table);
  const parts: string[] = [];
  if (floor?.name) parts.push(floor.name);
  if (room?.name) parts.push(room.name);
  if (parts.length > 0) return parts.join(separator);
  return table.subtitle || zone.venueName;
}
