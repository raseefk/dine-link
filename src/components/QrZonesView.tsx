import React, { useEffect, useMemo, useState } from 'react';
import { useDineLink } from '../context/DineLinkContext';
import {
  DinerExperienceMode,
  FloorInfo,
  PagerButtonConfig,
  RoomInfo,
  TableInfo,
  ZoneId,
} from '../types';
import { getTableFloor, getTableLocationLabel, getTableRoom } from '../utils/location';
import {
  FloorFormModal,
  PrintableTentsModal,
  RoomFormModal,
  TableFormModal,
  TableInspectorDrawer,
  ZoneFormModal,
  ZoneFormValues,
} from './QrZonesModals';
import { DineLinkLogo } from './ResilientImage';

const ICON_OPTIONS = [
  { value: 'room_service', label: 'Waiter Bell' },
  { value: 'water_drop', label: 'Water' },
  { value: 'dry_cleaning', label: 'Towels' },
  { value: 'ac_unit', label: 'Ice / Shade' },
  { value: 'restaurant', label: 'Cutlery' },
  { value: 'local_bar', label: 'Bar / Drinks' },
  { value: 'cleaning_services', label: 'Clean Table' },
];

type WorkspaceTab = 'spaces' | 'pager' | 'settings';
type SpatialLevel = 'zones' | 'floors' | 'rooms' | 'tables' | 'all_tables';

type DeleteTarget =
  | { type: 'zone'; id: string; label: string }
  | { type: 'floor'; id: string; label: string }
  | { type: 'room'; id: string; label: string }
  | { type: 'table'; id: string; label: string };

export const QrZonesView: React.FC = () => {
  const {
    state,
    saveZoneButtons,
    createZone,
    updateZone,
    deleteZone,
    createFloor,
    updateFloor,
    deleteFloor,
    createRoom,
    updateRoom,
    deleteRoom,
    addTablesToZone,
    updateTable,
    removeTableFromZone,
    updateSettings,
    setActiveZone,
    setActiveTableId,
    setActiveTab,
  } = useDineLink();

  const allZones = Object.values(state.zones);

  // Top-level focused workspace tabs (eliminates page congestion)
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('spaces');

  // Spatial drill-down state
  const [level, setLevel] = useState<SpatialLevel>('floors');
  const [selectedZoneId, setSelectedZoneId] = useState<ZoneId>(allZones[0]?.id || 'dining');
  const [selectedFloorId, setSelectedFloorId] = useState<string>('');
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [inspectedTableId, setInspectedTableId] = useState<string | null>(null);
  const [tableSearch, setTableSearch] = useState('');
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);

  // Expanded tree nodes in sidebar
  const [expandedZones, setExpandedZones] = useState<Record<string, boolean>>({});
  const [expandedFloors, setExpandedFloors] = useState<Record<string, boolean>>({});

  // Modals
  const [zoneModal, setZoneModal] = useState<'create' | 'edit' | null>(null);
  const [zoneModalError, setZoneModalError] = useState<string | null>(null);
  const [floorModal, setFloorModal] = useState<{ mode: 'create' | 'edit'; floor?: FloorInfo } | null>(
    null
  );
  const [roomModal, setRoomModal] = useState<{ mode: 'create' | 'edit'; room?: RoomInfo } | null>(
    null
  );
  const [tableModal, setTableModal] = useState<{
    mode: 'create' | 'edit';
    initialTab?: 'single' | 'batch';
    table?: TableInfo;
  } | null>(null);
  const [tentModalScope, setTentModalScope] = useState<'all' | 'floor' | 'room' | null>(null);

  // Inline feedback & 2-tap delete confirmation
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DeleteTarget | null>(null);

  // Pager Studio state
  const zone = state.zones[selectedZoneId] || allZones[0];
  const [slots, setSlots] = useState<PagerButtonConfig[]>(zone.pagerButtons);
  const [presetName, setPresetName] = useState(zone.presetName);
  const [savedBanner, setSavedBanner] = useState(false);

  const notify = (text: string, tone: 'ok' | 'err' = 'ok') => {
    setFeedback({ tone, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 3400);
  };

  // Sync valid selections when state updates
  useEffect(() => {
    const current = state.zones[selectedZoneId] || allZones[0];
    if (!current) return;
    if (current.id !== selectedZoneId) {
      setSelectedZoneId(current.id);
    }
    setSlots(current.pagerButtons);
    setPresetName(current.presetName);

    const zFloors = current.floors || [];
    if (selectedFloorId && !zFloors.some((f) => f.id === selectedFloorId)) {
      setSelectedFloorId(zFloors[0]?.id || '');
      if (level === 'rooms' || level === 'tables') setLevel('floors');
    }

    const zRooms = current.rooms || [];
    if (selectedRoomId && !zRooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId('');
      if (level === 'tables') setLevel('rooms');
    }

    if (inspectedTableId && !current.tables.some((t) => t.id === inspectedTableId)) {
      setInspectedTableId(null);
    }
  }, [selectedZoneId, state.zones, allZones.length, selectedFloorId, selectedRoomId, inspectedTableId, level]);

  // Auto-expand active zone & floor in sidebar tree
  useEffect(() => {
    if (zone?.id) {
      setExpandedZones((prev) => (prev[zone.id] ? prev : { ...prev, [zone.id]: true }));
    }
  }, [zone?.id]);

  useEffect(() => {
    if (selectedFloorId) {
      setExpandedFloors((prev) =>
        prev[selectedFloorId] ? prev : { ...prev, [selectedFloorId]: true }
      );
    }
  }, [selectedFloorId]);

  const floors = zone.floors || [];
  const rooms = zone.rooms || [];
  const selectedFloor = floors.find((f) => f.id === selectedFloorId) || floors[0];
  const floorRooms = useMemo(
    () => (selectedFloor ? rooms.filter((r) => r.floorId === selectedFloor.id) : []),
    [rooms, selectedFloor]
  );
  const selectedRoom = rooms.find((r) => r.id === selectedRoomId) || floorRooms[0];

  const inspectedTable = inspectedTableId
    ? zone.tables.find((t) => t.id === inspectedTableId) || null
    : null;

  const displayedTables = useMemo(() => {
    const base =
      level === 'all_tables'
        ? zone.tables
        : selectedRoom
        ? zone.tables.filter((t) => t.roomId === selectedRoom.id)
        : [];
    const q = tableSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (t) =>
        t.code.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        (t.subtitle || '').toLowerCase().includes(q) ||
        getTableLocationLabel(zone, t).toLowerCase().includes(q)
    );
  }, [level, zone, selectedRoom, tableSearch]);

  // Navigation helpers
  const goToZones = () => {
    setLevel('zones');
    setConfirmDelete(null);
    setMobileTreeOpen(false);
  };

  const goToZone = (zoneId: ZoneId) => {
    setSelectedZoneId(zoneId);
    setSelectedFloorId('');
    setSelectedRoomId('');
    setLevel('floors');
    setConfirmDelete(null);
    setMobileTreeOpen(false);
  };

  const goToFloor = (zoneId: ZoneId, floorId: string) => {
    setSelectedZoneId(zoneId);
    setSelectedFloorId(floorId);
    setSelectedRoomId('');
    setLevel('rooms');
    setConfirmDelete(null);
    setMobileTreeOpen(false);
  };

  const goToRoom = (zoneId: ZoneId, floorId: string, roomId: string) => {
    setSelectedZoneId(zoneId);
    setSelectedFloorId(floorId);
    setSelectedRoomId(roomId);
    setTableSearch('');
    setLevel('tables');
    setConfirmDelete(null);
    setMobileTreeOpen(false);
  };

  const goToAllZoneTables = (zoneId: ZoneId) => {
    setSelectedZoneId(zoneId);
    setTableSearch('');
    setLevel('all_tables');
    setConfirmDelete(null);
    setMobileTreeOpen(false);
  };

  // ---------------- CRUD HANDLERS ----------------
  const handleSaveZone = async (values: ZoneFormValues) => {
    setZoneModalError(null);
    if (zoneModal === 'edit') {
      const res = await updateZone(zone.id, {
        venueName: values.venueName,
        zoneLabel: values.zoneLabel,
        currencySymbol: values.currencySymbol,
        kotTarget: values.kotTarget,
        menuTemplate: values.menuTemplate,
        supportsRoomCharge: values.supportsRoomCharge,
      });
      if (!res.ok) {
        setZoneModalError(res.error || 'Could not update zone');
        return;
      }
      setZoneModal(null);
      notify(`Updated zone "${values.venueName}"`);
      return;
    }

    const res = await createZone(values);
    if (!res.ok || !res.zone) {
      setZoneModalError(res.error || 'Could not create zone');
      return;
    }
    setZoneModal(null);
    goToZone(res.zone.id);
    notify(`Created "${res.zone.venueName}" with Ground Floor & ${res.zone.tables.length} tables`);
  };

  const handleSaveFloor = async (values: { name: string; level?: string; description?: string }) => {
    if (!floorModal) return;
    if (floorModal.mode === 'edit' && floorModal.floor) {
      const res = await updateFloor(zone.id, floorModal.floor.id, values);
      if (!res.ok) {
        notify(res.error || 'Could not update floor', 'err');
        return;
      }
      setFloorModal(null);
      notify(`Updated floor "${values.name}"`);
      return;
    }

    const res = await createFloor(zone.id, values);
    if (!res.ok || !res.floor) {
      notify(res.error || 'Could not create floor', 'err');
      return;
    }
    setFloorModal(null);
    goToFloor(zone.id, res.floor.id);
    notify(`Added floor "${res.floor.name}" — now add a room inside it`);
  };

  const handleSaveRoom = async (values: { floorId: string; name: string; description?: string }) => {
    if (!roomModal) return;
    if (roomModal.mode === 'edit' && roomModal.room) {
      const res = await updateRoom(zone.id, roomModal.room.id, values);
      if (!res.ok) {
        notify(res.error || 'Could not update room', 'err');
        return;
      }
      setRoomModal(null);
      if (values.floorId !== selectedFloor?.id) {
        goToFloor(zone.id, values.floorId);
      }
      notify(`Updated room "${values.name}"`);
      return;
    }

    const res = await createRoom(zone.id, values);
    if (!res.ok || !res.room) {
      notify(res.error || 'Could not add room', 'err');
      return;
    }
    setRoomModal(null);
    goToRoom(zone.id, res.room.floorId, res.room.id);
    notify(`Added room "${res.room.name}" — ready for tables`);
  };

  const handleCreateSingleTable = async (payload: {
    code: string;
    name: string;
    seats: number;
    subtitle?: string;
    roomNumber?: string;
    floorId: string;
    roomId: string;
  }) => {
    const res = await addTablesToZone(zone.id, { mode: 'single', ...payload });
    if (!res.ok) {
      notify(res.error || 'Could not add table', 'err');
      return;
    }
    setTableModal(null);
    if (res.table) setInspectedTableId(res.table.id);
    notify(`Table added & live QR ready`);
  };

  const handleCreateBatchTables = async (payload: {
    prefix: string;
    namePrefix: string;
    count: number;
    seats: number;
    floorId: string;
    roomId: string;
  }) => {
    const res = await addTablesToZone(zone.id, { mode: 'batch', ...payload });
    if (!res.ok) {
      notify(res.error || 'Could not generate tables', 'err');
      return;
    }
    setTableModal(null);
    notify(`Generated ${payload.count} tables with live QRs`);
  };

  const handleUpdateTable = async (
    tableId: string,
    patch: {
      code: string;
      name: string;
      seats: number;
      subtitle?: string;
      roomNumber?: string;
      floorId: string;
      roomId: string;
    }
  ) => {
    const res = await updateTable(zone.id, tableId, patch);
    if (!res.ok) {
      notify(res.error || 'Could not update table', 'err');
      return;
    }
    setTableModal(null);
    notify(`Updated "${patch.name}"`);
  };

  const executeConfirmedDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);

    if (target.type === 'zone') {
      const next = allZones.find((z) => z.id !== target.id);
      const res = await deleteZone(target.id);
      if (!res.ok) {
        notify(res.error || 'Could not delete zone', 'err');
        return;
      }
      if (next) goToZone(next.id);
      notify(`Deleted zone "${target.label}"`);
    } else if (target.type === 'floor') {
      const res = await deleteFloor(zone.id, target.id);
      if (!res.ok) {
        notify(res.error || 'Could not delete floor', 'err');
        return;
      }
      if (selectedFloorId === target.id) setLevel('floors');
      notify(`Deleted floor "${target.label}"`);
    } else if (target.type === 'room') {
      const res = await deleteRoom(zone.id, target.id);
      if (!res.ok) {
        notify(res.error || 'Could not delete room', 'err');
        return;
      }
      if (selectedRoomId === target.id) setLevel('rooms');
      notify(`Deleted room "${target.label}"`);
    } else if (target.type === 'table') {
      const res = await removeTableFromZone(zone.id, target.id);
      if (!res.ok) {
        notify(res.error || 'Could not delete table', 'err');
        return;
      }
      if (inspectedTableId === target.id) setInspectedTableId(null);
      notify(`Removed "${target.label}"`);
    }
  };

  // ---------------- PAGER HELPERS ----------------
  const applyPreset = (
    b1: string,
    icon1: string,
    b2: string,
    icon2: string,
    presetLabel: string
  ) => {
    setSlots([
      { id: 'btn-1', label: b1, icon: icon1, colorTone: 'terracotta' },
      { id: 'btn-2', label: b2, icon: icon2, colorTone: 'basil' },
    ]);
    setPresetName(presetLabel);
  };

  const handleSlotChange = (index: number, patch: Partial<PagerButtonConfig>) => {
    setSlots((prev) => prev.map((s, idx) => (idx === index ? { ...s, ...patch } : s)));
  };

  const handleAddThirdSlot = () => {
    if (slots.length >= 3) return;
    setSlots((prev) => [
      ...prev,
      { id: 'btn-3', label: 'Cutlery', icon: 'restaurant', colorTone: 'saffron' },
    ]);
  };

  const handleRemoveThirdSlot = () => {
    if (slots.length <= 2) return;
    setSlots((prev) => prev.slice(0, 2));
  };

  const handleSaveButtons = async () => {
    await saveZoneButtons(zone.id, slots, presetName);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2600);
  };

  const setDinerMode = (mode: DinerExperienceMode) => {
    updateSettings({ dinerMode: mode });
  };

  const totalZoneSeats = zone.tables.reduce((acc, t) => acc + (t.seats || 4), 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6">
      {/* CALM STUDIO HEADER + FOCUSED WORKSPACE SUB-TABS */}
      <header className="flex flex-col gap-4 border-b border-bistro-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <DineLinkLogo className="h-6" />
            <span className="hidden sm:block h-6 w-px bg-bistro-border" aria-hidden="true" />
            <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-bistro-ink tracking-tight">
              Venue &amp; QR Studio
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            {workspaceTab === 'spaces' && (
              <button
                type="button"
                onClick={() => setTentModalScope('all')}
                className="px-4 py-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-sand transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  qr_code_2
                </span>
                <span>Print QR Tents</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setZoneModalError(null);
                setZoneModal('create');
              }}
              className="px-4 py-2 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                add
              </span>
              <span>New Zone</span>
            </button>
          </div>
        </div>

        {/* Clean Underlined Workspace Tabs */}
        <nav aria-label="Studio sections" className="flex items-center gap-6 overflow-x-auto">
          {(
            [
              { id: 'spaces', label: 'Spaces & Layout', count: `${allZones.length} zones` },
              { id: 'pager', label: 'Service Pager', count: `${slots.length} buttons` },
              { id: 'settings', label: 'Experience & Add-ons', count: undefined },
            ] as const
          ).map((t) => {
            const active = workspaceTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setWorkspaceTab(t.id)}
                className={`pb-2.5 -mb-4 border-b-2 text-sm transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2 ${
                  active
                    ? 'border-bistro-terracotta text-bistro-ink font-bold'
                    : 'border-transparent text-bistro-muted font-medium hover:text-bistro-ink'
                }`}
              >
                <span>{t.label}</span>
                {t.count && (
                  <span className="text-xs font-normal text-bistro-muted tabular-nums">
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Inline Feedback & 2-Tap Delete Confirmation */}
      {confirmDelete && (
        <div className="rounded-xl bg-bistro-red-bg border border-bistro-red-text/25 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-bistro-red-text">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              warning
            </span>
            <span>
              Delete {confirmDelete.type} &ldquo;{confirmDelete.label}&rdquo;?
              {confirmDelete.type === 'floor' &&
                ' All rooms and tables on this floor will also be removed.'}
              {confirmDelete.type === 'room' && ' Tables inside this room will also be removed.'}
              {confirmDelete.type === 'zone' &&
                ' All floors, rooms, and QR links in this zone will be removed.'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(null)}
              className="px-3.5 py-1.5 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={executeConfirmedDelete}
              className="px-4 py-1.5 rounded-full bg-bistro-red-text text-white text-xs font-bold"
            >
              Confirm Delete
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border ${
            feedback.tone === 'err'
              ? 'bg-bistro-red-bg text-bistro-red-text border-bistro-red-text/20'
              : 'bg-bistro-green-bg text-bistro-basil border-bistro-basil/20'
          }`}
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            {feedback.tone === 'err' ? 'error' : 'check_circle'}
          </span>
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ==================== TAB 1: SPACES & LAYOUT (MASTER-DETAIL EXPLORER) ==================== */}
      {workspaceTab === 'spaces' && (
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          {/* Mobile Venue Map Toggle */}
          <button
            type="button"
            onClick={() => setMobileTreeOpen((v) => !v)}
            className="lg:hidden w-full py-2.5 px-4 rounded-xl bg-bistro-card border border-bistro-border flex items-center justify-between text-xs font-semibold text-bistro-ink"
          >
            <span className="inline-flex items-center gap-2">
              <span className="material-symbols-outlined text-[16px] text-bistro-terracotta" aria-hidden="true">
                account_tree
              </span>
              <span>
                Venue Map: {zone.venueName}
                {level === 'rooms' && selectedFloor ? ` / ${selectedFloor.name}` : ''}
                {level === 'tables' && selectedRoom ? ` / ${selectedRoom.name}` : ''}
              </span>
            </span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {mobileTreeOpen ? 'expand_less' : 'expand_more'}
            </span>
          </button>

          {/* LEFT SIDEBAR: QUIET VENUE MAP TREE */}
          <aside
            aria-label="Venue Hierarchy Map"
            className={`${
              mobileTreeOpen ? 'flex' : 'hidden'
            } lg:flex w-full lg:w-[272px] shrink-0 rounded-2xl bg-bistro-card border border-bistro-border p-4 flex-col gap-3 lg:sticky lg:top-24`}
          >
            <div className="flex items-center justify-between px-2">
              <span className="text-xs font-semibold text-bistro-muted">Venue Map</span>
              <button
                type="button"
                onClick={goToZones}
                className={`text-xs font-semibold transition-colors ${
                  level === 'zones'
                    ? 'text-bistro-terracotta'
                    : 'text-bistro-muted hover:text-bistro-ink'
                }`}
              >
                All Zones ({allZones.length})
              </button>
            </div>

            <div className="flex flex-col gap-1 border-t border-bistro-border pt-3">
              {allZones.map((z) => {
                const isZoneActive = z.id === zone.id && level === 'floors';
                const zExpanded = Boolean(expandedZones[z.id]);
                const zFloors = z.floors || [];
                const zRooms = z.rooms || [];

                return (
                  <div key={z.id} className="flex flex-col">
                    <div
                      className={`flex items-center gap-1 rounded-xl px-2 py-2 transition-colors ${
                        isZoneActive
                          ? 'bg-bistro-sand text-bistro-ink font-bold'
                          : 'text-bistro-ink hover:bg-bistro-sand/60 font-semibold'
                      }`}
                    >
                      <button
                        type="button"
                        aria-label={zExpanded ? `Collapse ${z.venueName}` : `Expand ${z.venueName}`}
                        onClick={() =>
                          setExpandedZones((prev) => ({ ...prev, [z.id]: !prev[z.id] }))
                        }
                        className="w-5 h-5 flex items-center justify-center text-bistro-muted hover:text-bistro-ink shrink-0"
                      >
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          {zExpanded ? 'expand_more' : 'chevron_right'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => goToZone(z.id)}
                        className="flex-1 text-left text-xs truncate"
                      >
                        {z.venueName}
                      </button>

                      <span className="font-mono text-[11px] text-bistro-muted tabular-nums pr-1">
                        {z.tables.length}
                      </span>
                    </div>

                    {/* Nested Floors */}
                    {zExpanded && (
                      <div className="ml-4 pl-2.5 border-l border-bistro-border flex flex-col gap-0.5 my-0.5">
                        {zFloors.map((fl) => {
                          const flRooms = zRooms.filter((r) => r.floorId === fl.id);
                          const flTablesCount = z.tables.filter((t) => t.floorId === fl.id).length;
                          const isFloorActive =
                            z.id === zone.id &&
                            selectedFloor?.id === fl.id &&
                            level === 'rooms';
                          const flExpanded = Boolean(expandedFloors[fl.id]);

                          return (
                            <div key={fl.id} className="flex flex-col">
                              <div
                                className={`flex items-center gap-1 rounded-lg px-2 py-1.5 transition-colors ${
                                  isFloorActive
                                    ? 'bg-bistro-sand text-bistro-terracotta font-bold'
                                    : 'text-bistro-ink/90 hover:bg-bistro-sand/50 font-medium'
                                }`}
                              >
                                <button
                                  type="button"
                                  aria-label={flExpanded ? `Collapse ${fl.name}` : `Expand ${fl.name}`}
                                  onClick={() =>
                                    setExpandedFloors((prev) => ({
                                      ...prev,
                                      [fl.id]: !prev[fl.id],
                                    }))
                                  }
                                  className="w-4 h-4 flex items-center justify-center text-bistro-muted hover:text-bistro-ink shrink-0"
                                >
                                  <span
                                    className="material-symbols-outlined text-[14px]"
                                    aria-hidden="true"
                                  >
                                    {flExpanded ? 'expand_more' : 'chevron_right'}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => goToFloor(z.id, fl.id)}
                                  className="flex-1 text-left text-xs truncate"
                                >
                                  {fl.name}
                                </button>

                                <span className="font-mono text-[11px] text-bistro-muted tabular-nums">
                                  {flTablesCount}
                                </span>
                              </div>

                              {/* Nested Rooms */}
                              {flExpanded && (
                                <div className="ml-4 pl-2.5 border-l border-bistro-border flex flex-col gap-0.5 my-0.5">
                                  {flRooms.length === 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        goToFloor(z.id, fl.id);
                                        setRoomModal({ mode: 'create' });
                                      }}
                                      className="text-left px-2 py-1 text-[11px] text-bistro-terracotta hover:underline"
                                    >
                                      + Add room
                                    </button>
                                  ) : (
                                    flRooms.map((rm) => {
                                      const rmTables = z.tables.filter(
                                        (t) => t.roomId === rm.id
                                      ).length;
                                      const isRoomActive =
                                        z.id === zone.id &&
                                        selectedRoom?.id === rm.id &&
                                        level === 'tables';

                                      return (
                                        <button
                                          key={rm.id}
                                          type="button"
                                          onClick={() => goToRoom(z.id, fl.id, rm.id)}
                                          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                                            isRoomActive
                                              ? 'bg-bistro-terracotta text-white font-semibold'
                                              : 'text-bistro-muted hover:bg-bistro-sand/60 hover:text-bistro-ink'
                                          }`}
                                        >
                                          <span className="truncate">{rm.name}</span>
                                          <span
                                            className={`font-mono text-[11px] tabular-nums shrink-0 ${
                                              isRoomActive ? 'text-white/90' : 'text-bistro-muted'
                                            }`}
                                          >
                                            {rmTables}
                                          </span>
                                        </button>
                                      );
                                    })
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setZoneModalError(null);
                setZoneModal('create');
              }}
              className="mt-1 w-full py-2 px-3 rounded-xl border border-dashed border-bistro-border hover:border-bistro-terracotta text-xs font-semibold text-bistro-muted hover:text-bistro-terracotta transition-colors inline-flex items-center justify-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                add
              </span>
              <span>Add Venue Zone</span>
            </button>
          </aside>

          {/* RIGHT MAIN CANVAS: ONE FOCUSED LEVEL AT A TIME */}
          <main className="flex-1 min-w-0 flex flex-col gap-6">
            {/* Clean Interactive Breadcrumb Trail */}
            <nav
              aria-label="Location breadcrumb"
              className="flex flex-wrap items-center gap-1.5 text-xs text-bistro-muted"
            >
              <button
                type="button"
                onClick={goToZones}
                className={`hover:text-bistro-ink transition-colors ${
                  level === 'zones' ? 'font-bold text-bistro-ink' : ''
                }`}
              >
                All Zones
              </button>

              {level !== 'zones' && (
                <>
                  <span aria-hidden="true">/</span>
                  <button
                    type="button"
                    onClick={() => goToZone(zone.id)}
                    className={`hover:text-bistro-ink transition-colors ${
                      level === 'floors' ? 'font-bold text-bistro-ink' : ''
                    }`}
                  >
                    {zone.venueName}
                  </button>
                </>
              )}

              {(level === 'rooms' || level === 'tables') && selectedFloor && (
                <>
                  <span aria-hidden="true">/</span>
                  <button
                    type="button"
                    onClick={() => goToFloor(zone.id, selectedFloor.id)}
                    className={`hover:text-bistro-ink transition-colors ${
                      level === 'rooms' ? 'font-bold text-bistro-ink' : ''
                    }`}
                  >
                    {selectedFloor.name}
                  </button>
                </>
              )}

              {level === 'tables' && selectedRoom && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="font-bold text-bistro-ink">{selectedRoom.name}</span>
                </>
              )}

              {level === 'all_tables' && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="font-bold text-bistro-ink">All Tables</span>
                </>
              )}
            </nav>

            {/* ---------- LEVEL 0: ALL ZONES OVERVIEW ---------- */}
            {level === 'zones' && (
              <section className="flex flex-col gap-5">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-bistro-ink">
                      Venue Zones
                    </h2>
                    <p className="text-sm text-bistro-muted mt-1">
                      Select a zone to organize its floors, rooms, and table QR codes.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {allZones.map((z) => {
                    const zSeats = z.tables.reduce((s, t) => s + (t.seats || 4), 0);
                    return (
                      <article
                        key={z.id}
                        className="rounded-2xl bg-bistro-card border border-bistro-border hover:border-bistro-terracotta/60 transition-colors p-5 flex flex-col gap-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="font-editorial text-xl font-bold text-bistro-ink truncate">
                              {z.venueName}
                            </h3>
                            <p className="text-xs text-bistro-muted mt-1 tabular-nums">
                              {(z.floors || []).length}{' '}
                              {(z.floors || []).length === 1 ? 'floor' : 'floors'} ·{' '}
                              {(z.rooms || []).length}{' '}
                              {(z.rooms || []).length === 1 ? 'room' : 'rooms'} · {z.tables.length}{' '}
                              {z.tables.length === 1 ? 'table' : 'tables'} · {zSeats} seats
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedZoneId(z.id);
                                setZoneModalError(null);
                                setZoneModal('edit');
                              }}
                              aria-label={`Edit ${z.venueName}`}
                              className="w-8 h-8 rounded-full hover:bg-bistro-sand text-bistro-muted hover:text-bistro-ink flex items-center justify-center"
                            >
                              <span
                                className="material-symbols-outlined text-[16px]"
                                aria-hidden="true"
                              >
                                edit
                              </span>
                            </button>
                            {allZones.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({
                                    type: 'zone',
                                    id: z.id,
                                    label: z.venueName,
                                  })
                                }
                                aria-label={`Delete ${z.venueName}`}
                                className="w-8 h-8 rounded-full hover:bg-bistro-red-bg text-bistro-muted hover:text-bistro-red-text flex items-center justify-center"
                              >
                                <span
                                  className="material-symbols-outlined text-[16px]"
                                  aria-hidden="true"
                                >
                                  delete
                                </span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-3 border-t border-bistro-border text-xs">
                          <span className="text-bistro-muted">
                            {z.kotTarget} KOT · {z.currencySymbol} pricing
                            {z.supportsRoomCharge ? ' · Room Charge' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => goToZone(z.id)}
                            className="font-bold text-bistro-terracotta hover:underline inline-flex items-center gap-1"
                          >
                            <span>Open Floors</span>
                            <span
                              className="material-symbols-outlined text-[15px]"
                              aria-hidden="true"
                            >
                              arrow_forward
                            </span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ---------- LEVEL 1: FLOORS INSIDE SELECTED ZONE ---------- */}
            {level === 'floors' && (
              <section className="flex flex-col gap-5">
                <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-bistro-border">
                  <div>
                    <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-bistro-ink">
                      {zone.venueName}
                    </h2>
                    <p className="text-xs sm:text-sm text-bistro-muted mt-1 tabular-nums">
                      {floors.length} {floors.length === 1 ? 'floor' : 'floors'} · {rooms.length}{' '}
                      {rooms.length === 1 ? 'room' : 'rooms'} · {zone.tables.length}{' '}
                      {zone.tables.length === 1 ? 'table' : 'tables'} · {totalZoneSeats} total seats
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => goToAllZoneTables(zone.id)}
                      className="px-3.5 py-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-sand transition-colors"
                    >
                      All Tables ({zone.tables.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setZoneModalError(null);
                        setZoneModal('edit');
                      }}
                      className="px-3.5 py-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-sand transition-colors"
                    >
                      Edit Zone
                    </button>
                    {allZones.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDelete({ type: 'zone', id: zone.id, label: zone.venueName })
                        }
                        className="px-3.5 py-2 rounded-full text-xs font-semibold text-bistro-red-text hover:bg-bistro-red-bg transition-colors"
                      >
                        Delete
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setFloorModal({ mode: 'create' })}
                      className="px-4 py-2 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        add
                      </span>
                      <span>Add Floor</span>
                    </button>
                  </div>
                </div>

                {/* Airy Floor Cards Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {floors.map((fl) => {
                    const flRooms = rooms.filter((r) => r.floorId === fl.id);
                    const flTables = zone.tables.filter((t) => t.floorId === fl.id);
                    const flSeats = flTables.reduce((s, t) => s + (t.seats || 4), 0);

                    return (
                      <article
                        key={fl.id}
                        className="group rounded-2xl bg-bistro-card border border-bistro-border hover:border-bistro-terracotta/60 transition-colors p-5 flex flex-col gap-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => goToFloor(zone.id, fl.id)}
                            className="flex-1 text-left min-w-0"
                          >
                            <div className="flex items-baseline gap-2.5">
                              {fl.level && (
                                <span className="font-mono text-xs font-bold text-bistro-terracotta shrink-0">
                                  {fl.level}
                                </span>
                              )}
                              <h3 className="font-editorial text-xl font-bold text-bistro-ink group-hover:text-bistro-terracotta transition-colors truncate">
                                {fl.name}
                              </h3>
                            </div>
                            <p className="text-xs text-bistro-muted mt-1 line-clamp-1">
                              {fl.description || `${zone.venueName} level`}
                            </p>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setFloorModal({ mode: 'edit', floor: fl })}
                              aria-label={`Edit ${fl.name}`}
                              className="w-8 h-8 rounded-full hover:bg-bistro-sand text-bistro-muted hover:text-bistro-ink flex items-center justify-center"
                            >
                              <span
                                className="material-symbols-outlined text-[16px]"
                                aria-hidden="true"
                              >
                                edit
                              </span>
                            </button>
                            {floors.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({ type: 'floor', id: fl.id, label: fl.name })
                                }
                                aria-label={`Delete ${fl.name}`}
                                className="w-8 h-8 rounded-full hover:bg-bistro-red-bg text-bistro-muted hover:text-bistro-red-text flex items-center justify-center"
                              >
                                <span
                                  className="material-symbols-outlined text-[16px]"
                                  aria-hidden="true"
                                >
                                  delete
                                </span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Room Preview List (quiet typography, zero pill clutter) */}
                        <div className="text-xs text-bistro-muted truncate">
                          {flRooms.length > 0
                            ? flRooms.map((r) => r.name).join(' · ')
                            : 'No rooms created yet'}
                        </div>

                        <div className="flex items-center justify-between pt-3 border-t border-bistro-border text-xs">
                          <span className="text-bistro-muted tabular-nums">
                            {flRooms.length} {flRooms.length === 1 ? 'room' : 'rooms'} ·{' '}
                            {flTables.length} {flTables.length === 1 ? 'table' : 'tables'} ·{' '}
                            {flSeats} seats
                          </span>
                          <button
                            type="button"
                            onClick={() => goToFloor(zone.id, fl.id)}
                            className="font-bold text-bistro-terracotta hover:underline inline-flex items-center gap-1"
                          >
                            <span>Open Rooms</span>
                            <span
                              className="material-symbols-outlined text-[15px]"
                              aria-hidden="true"
                            >
                              arrow_forward
                            </span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ---------- LEVEL 2: ROOMS INSIDE SELECTED FLOOR ---------- */}
            {level === 'rooms' && selectedFloor && (
              <section className="flex flex-col gap-5">
                <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-bistro-border">
                  <div>
                    <button
                      type="button"
                      onClick={() => goToZone(zone.id)}
                      className="text-xs font-semibold text-bistro-muted hover:text-bistro-terracotta inline-flex items-center gap-1 mb-1.5"
                    >
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        arrow_back
                      </span>
                      <span>Back to {zone.venueName}</span>
                    </button>
                    <div className="flex items-baseline gap-2.5">
                      {selectedFloor.level && (
                        <span className="font-mono text-sm font-bold text-bistro-terracotta">
                          {selectedFloor.level}
                        </span>
                      )}
                      <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-bistro-ink">
                        {selectedFloor.name}
                      </h2>
                    </div>
                    <p className="text-xs sm:text-sm text-bistro-muted mt-1">
                      {selectedFloor.description || `Rooms & seating areas on ${selectedFloor.name}`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setFloorModal({ mode: 'edit', floor: selectedFloor })}
                      className="px-3.5 py-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-sand transition-colors"
                    >
                      Edit Floor
                    </button>
                    <button
                      type="button"
                      onClick={() => setTentModalScope('floor')}
                      className="px-3.5 py-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-sand transition-colors"
                    >
                      Print Floor QRs
                    </button>
                    <button
                      type="button"
                      onClick={() => setRoomModal({ mode: 'create' })}
                      className="px-4 py-2 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        add
                      </span>
                      <span>Add Room</span>
                    </button>
                  </div>
                </div>

                {floorRooms.length === 0 ? (
                  <div className="rounded-2xl bg-bistro-card border border-dashed border-bistro-border p-12 text-center flex flex-col items-center gap-3">
                    <span
                      className="material-symbols-outlined text-[32px] text-bistro-muted"
                      aria-hidden="true"
                    >
                      meeting_room
                    </span>
                    <h3 className="font-editorial text-xl font-bold text-bistro-ink">
                      No rooms on {selectedFloor.name} yet
                    </h3>
                    <p className="text-xs text-bistro-muted max-w-sm">
                      Add your first room, dining hall, or terrace section to start placing tables
                      and QR codes.
                    </p>
                    <button
                      type="button"
                      onClick={() => setRoomModal({ mode: 'create' })}
                      className="mt-2 px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold"
                    >
                      + Add First Room
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {floorRooms.map((rm) => {
                      const rmTables = zone.tables.filter((t) => t.roomId === rm.id);
                      const rmSeats = rmTables.reduce((s, t) => s + (t.seats || 4), 0);

                      return (
                        <article
                          key={rm.id}
                          className="group rounded-2xl bg-bistro-card border border-bistro-border hover:border-bistro-terracotta/60 transition-colors p-5 flex flex-col gap-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => goToRoom(zone.id, selectedFloor.id, rm.id)}
                              className="flex-1 text-left min-w-0"
                            >
                              <h3 className="font-editorial text-xl font-bold text-bistro-ink group-hover:text-bistro-terracotta transition-colors truncate">
                                {rm.name}
                              </h3>
                              <p className="text-xs text-bistro-muted mt-1 line-clamp-1">
                                {rm.description || `Seating area on ${selectedFloor.name}`}
                              </p>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setRoomModal({ mode: 'edit', room: rm })}
                                aria-label={`Edit ${rm.name}`}
                                className="w-8 h-8 rounded-full hover:bg-bistro-sand text-bistro-muted hover:text-bistro-ink flex items-center justify-center"
                              >
                                <span
                                  className="material-symbols-outlined text-[16px]"
                                  aria-hidden="true"
                                >
                                  edit
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({ type: 'room', id: rm.id, label: rm.name })
                                }
                                aria-label={`Delete ${rm.name}`}
                                className="w-8 h-8 rounded-full hover:bg-bistro-red-bg text-bistro-muted hover:text-bistro-red-text flex items-center justify-center"
                              >
                                <span
                                  className="material-symbols-outlined text-[16px]"
                                  aria-hidden="true"
                                >
                                  delete
                                </span>
                              </button>
                            </div>
                          </div>

                          <div className="font-mono text-xs text-bistro-muted truncate">
                            {rmTables.length > 0
                              ? rmTables.slice(0, 8).map((t) => t.code).join(' · ') +
                                (rmTables.length > 8 ? ` +${rmTables.length - 8} more` : '')
                              : 'No tables placed yet'}
                          </div>

                          <div className="flex items-center justify-between pt-3 border-t border-bistro-border text-xs">
                            <span className="text-bistro-muted tabular-nums">
                              {rmTables.length} {rmTables.length === 1 ? 'table' : 'tables'} ·{' '}
                              {rmSeats} seats
                            </span>
                            <button
                              type="button"
                              onClick={() => goToRoom(zone.id, selectedFloor.id, rm.id)}
                              className="font-bold text-bistro-terracotta hover:underline inline-flex items-center gap-1"
                            >
                              <span>Manage Tables</span>
                              <span
                                className="material-symbols-outlined text-[15px]"
                                aria-hidden="true"
                              >
                                arrow_forward
                              </span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* ---------- LEVEL 3: TABLES INSIDE SELECTED ROOM (OR ALL ZONE TABLES) ---------- */}
            {(level === 'tables' || level === 'all_tables') && (
              <section className="flex flex-col gap-5">
                <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-bistro-border">
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        level === 'all_tables'
                          ? goToZone(zone.id)
                          : selectedFloor
                          ? goToFloor(zone.id, selectedFloor.id)
                          : goToZone(zone.id)
                      }
                      className="text-xs font-semibold text-bistro-muted hover:text-bistro-terracotta inline-flex items-center gap-1 mb-1.5"
                    >
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        arrow_back
                      </span>
                      <span>
                        Back to{' '}
                        {level === 'all_tables'
                          ? zone.venueName
                          : selectedFloor?.name || zone.venueName}
                      </span>
                    </button>

                    <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-bistro-ink">
                      {level === 'all_tables'
                        ? `All Tables · ${zone.venueName}`
                        : selectedRoom?.name || 'Tables'}
                    </h2>
                    <p className="text-xs sm:text-sm text-bistro-muted mt-1 tabular-nums">
                      {displayedTables.length}{' '}
                      {displayedTables.length === 1 ? 'table' : 'tables'} ·{' '}
                      {displayedTables.reduce((s, t) => s + (t.seats || 4), 0)} seats · Click any
                      table to view its QR code, edit, or move
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {level === 'tables' && selectedRoom && (
                      <>
                        <button
                          type="button"
                          onClick={() => setRoomModal({ mode: 'edit', room: selectedRoom })}
                          className="px-3.5 py-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-sand transition-colors"
                        >
                          Edit Room
                        </button>
                        <button
                          type="button"
                          onClick={() => setTentModalScope('room')}
                          className="px-3.5 py-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-sand transition-colors"
                        >
                          Print Room QRs
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setTableModal({ mode: 'create', initialTab: 'batch' })
                      }
                      className="px-3.5 py-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-sand transition-colors"
                    >
                      Batch Generate
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTableModal({ mode: 'create', initialTab: 'single' })
                      }
                      className="px-4 py-2 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        add
                      </span>
                      <span>Add Table</span>
                    </button>
                  </div>
                </div>

                {/* Search Bar (only shown when helpful) */}
                {(zone.tables.length > 4 || tableSearch) && (
                  <div className="relative max-w-sm">
                    <span
                      className="material-symbols-outlined text-[18px] text-bistro-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    >
                      search
                    </span>
                    <input
                      type="text"
                      value={tableSearch}
                      onChange={(e) => setTableSearch(e.target.value)}
                      placeholder="Filter tables by code, name, or spot..."
                      className="w-full rounded-full border border-bistro-border bg-bistro-card pl-10 pr-4 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                    />
                  </div>
                )}

                {displayedTables.length === 0 ? (
                  <div className="rounded-2xl bg-bistro-card border border-dashed border-bistro-border p-12 text-center flex flex-col items-center gap-3">
                    <span
                      className="material-symbols-outlined text-[32px] text-bistro-muted"
                      aria-hidden="true"
                    >
                      table_restaurant
                    </span>
                    <h3 className="font-editorial text-xl font-bold text-bistro-ink">
                      {tableSearch
                        ? 'No tables match your filter'
                        : `No tables in ${selectedRoom?.name || 'this room'} yet`}
                    </h3>
                    <p className="text-xs text-bistro-muted max-w-sm">
                      {tableSearch
                        ? 'Try a different table code or clear the search.'
                        : 'Add a single custom table or batch-generate numbered tables with instant QR codes.'}
                    </p>
                    {!tableSearch && (
                      <div className="flex items-center gap-2.5 mt-2">
                        <button
                          type="button"
                          onClick={() =>
                            setTableModal({ mode: 'create', initialTab: 'single' })
                          }
                          className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold"
                        >
                          + Add Table
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setTableModal({ mode: 'create', initialTab: 'batch' })
                          }
                          className="px-4 py-2.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink"
                        >
                          Batch Generate
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                    {displayedTables.map((tb) => {
                      const floor = getTableFloor(zone, tb);
                      const room = getTableRoom(zone, tb);
                      const showSpotNote =
                        Boolean(tb.subtitle) &&
                        tb.subtitle.trim().toLowerCase() !== (room?.name || '').trim().toLowerCase();

                      return (
                        <article
                          key={tb.id}
                          className="group rounded-2xl bg-bistro-card border border-bistro-border hover:border-bistro-terracotta/70 transition-colors p-4 flex flex-col gap-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setInspectedTableId(tb.id)}
                              className="flex-1 text-left min-w-0"
                            >
                              <div className="flex items-baseline gap-2">
                                <span className="font-mono text-sm font-bold text-bistro-terracotta shrink-0">
                                  {tb.code}
                                </span>
                                <h3 className="font-editorial text-lg font-bold text-bistro-ink group-hover:text-bistro-terracotta transition-colors truncate">
                                  {tb.name}
                                </h3>
                              </div>
                            </button>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setTableModal({ mode: 'edit', table: tb })}
                                aria-label={`Edit ${tb.name}`}
                                className="w-7 h-7 rounded-full hover:bg-bistro-sand text-bistro-muted hover:text-bistro-ink flex items-center justify-center"
                              >
                                <span
                                  className="material-symbols-outlined text-[15px]"
                                  aria-hidden="true"
                                >
                                  edit
                                </span>
                              </button>
                              {zone.tables.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmDelete({ type: 'table', id: tb.id, label: tb.name })
                                  }
                                  aria-label={`Delete ${tb.name}`}
                                  className="w-7 h-7 rounded-full hover:bg-bistro-red-bg text-bistro-muted hover:text-bistro-red-text flex items-center justify-center"
                                >
                                  <span
                                    className="material-symbols-outlined text-[15px]"
                                    aria-hidden="true"
                                  >
                                    delete
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Zone, Floor & Room Details */}
                          <button
                            type="button"
                            onClick={() => setInspectedTableId(tb.id)}
                            className="text-left flex flex-col gap-1 border-t border-bistro-border/70 pt-2.5"
                          >
                            <p className="text-[11px] font-medium text-bistro-muted truncate">
                              {zone.venueName}
                              <span className="mx-1.5" aria-hidden="true">
                                ·
                              </span>
                              {floor ? (
                                <>
                                  {floor.level ? `${floor.level} ` : ''}
                                  {floor.name}
                                </>
                              ) : (
                                'Main Floor'
                              )}
                            </p>

                            <p className="text-xs font-semibold text-bistro-ink truncate">
                              {room ? room.name : 'Unassigned Room'}
                            </p>

                            {room?.description && (
                              <p className="text-[11px] text-bistro-muted line-clamp-1">
                                {room.description}
                              </p>
                            )}

                            {(tb.roomNumber || showSpotNote) && (
                              <p className="text-[11px] text-bistro-muted truncate">
                                {tb.roomNumber ? `Hotel Room ${tb.roomNumber}` : ''}
                                {tb.roomNumber && showSpotNote ? ' · ' : ''}
                                {showSpotNote ? tb.subtitle : ''}
                              </p>
                            )}
                          </button>

                          <div className="flex items-center justify-between pt-3 mt-auto border-t border-bistro-border text-xs">
                            <span className="text-bistro-muted tabular-nums">
                              {tb.seats || 4} seats
                            </span>
                            <button
                              type="button"
                              onClick={() => setInspectedTableId(tb.id)}
                              className="font-semibold text-bistro-terracotta hover:underline inline-flex items-center gap-1"
                            >
                              <span
                                className="material-symbols-outlined text-[15px]"
                                aria-hidden="true"
                              >
                                qr_code_2
                              </span>
                              <span>Inspect QR</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </main>
        </div>
      )}

      {/* ==================== TAB 2: SERVICE PAGER STUDIO ==================== */}
      {workspaceTab === 'pager' && (
        <section className="flex flex-col gap-6">
          {/* Calm Zone Switcher for Pager */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-editorial text-2xl font-bold text-bistro-ink">
                Table Service Pager Buttons
              </h2>
              <p className="text-xs sm:text-sm text-bistro-muted mt-0.5">
                Customize the quick-call buttons guests see at the bottom of their menu for each
                zone.
              </p>
            </div>
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-bistro-sand border border-bistro-border">
              {allZones.map((z) => (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => setSelectedZoneId(z.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    z.id === zone.id
                      ? 'bg-bistro-card text-bistro-ink font-bold'
                      : 'text-bistro-muted hover:text-bistro-ink'
                  }`}
                >
                  {z.venueName}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 rounded-2xl bg-bistro-card border border-bistro-border p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-editorial text-lg font-bold text-bistro-ink">
                  Dock Slots ({slots.length})
                </h3>
                <span className="text-xs font-semibold text-bistro-basil">{presetName}</span>
              </div>

              {slots.map((slot, idx) => (
                <div key={slot.id} className="grid grid-cols-12 gap-3 items-end">
                  <div className="col-span-7 flex flex-col gap-1.5">
                    <label
                      htmlFor={`slot-label-${idx}`}
                      className="text-xs font-semibold text-bistro-muted"
                    >
                      Button {idx + 1} Label
                    </label>
                    <input
                      id={`slot-label-${idx}`}
                      type="text"
                      value={slot.label}
                      onChange={(e) => handleSlotChange(idx, { label: e.target.value })}
                      className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm font-semibold text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                    />
                  </div>
                  <div className="col-span-5 flex flex-col gap-1.5">
                    <label
                      htmlFor={`slot-icon-${idx}`}
                      className="text-xs font-semibold text-bistro-muted"
                    >
                      Icon
                    </label>
                    <select
                      id={`slot-icon-${idx}`}
                      value={slot.icon}
                      onChange={(e) => handleSlotChange(idx, { icon: e.target.value })}
                      className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2.5 text-xs font-semibold text-bistro-ink"
                    >
                      {ICON_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}

              <div className="pt-1">
                {slots.length < 3 ? (
                  <button
                    type="button"
                    onClick={handleAddThirdSlot}
                    className="text-xs font-bold text-bistro-terracotta hover:underline"
                  >
                    + Add 3rd Quick Service Button
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleRemoveThirdSlot}
                    className="text-xs font-semibold text-bistro-muted hover:underline"
                  >
                    Remove 3rd Button
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-2 pt-3 border-t border-bistro-border">
                <span className="text-xs font-semibold text-bistro-muted">Quick Presets</span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      applyPreset('Waiter', 'room_service', 'Water', 'water_drop', 'Dining Preset')
                    }
                    className="px-3.5 py-1.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-border/60"
                  >
                    Waiter + Water
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyPreset(
                        'Towels',
                        'dry_cleaning',
                        'Ice / Shade',
                        'ac_unit',
                        'Cabana Preset'
                      )
                    }
                    className="px-3.5 py-1.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-border/60"
                  >
                    Towels + Ice / Shade
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyPreset(
                        'Cutlery',
                        'restaurant',
                        'Sauce / Chili',
                        'local_bar',
                        'Bar / Lounge'
                      )
                    }
                    className="px-3.5 py-1.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-border/60"
                  >
                    Cutlery + Sauce
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-bistro-sand border border-bistro-border p-6 flex flex-col gap-4">
              <div>
                <h3 className="font-editorial text-lg font-bold text-bistro-ink">
                  Live Diner Phone Preview
                </h3>
                <p className="text-xs text-bistro-muted mt-0.5">
                  Shown on every table QR link in {zone.venueName}
                </p>
              </div>

              <div className="rounded-2xl bg-bistro-cream border border-bistro-border p-3 flex items-center gap-2">
                {slots.map((slot) => (
                  <div
                    key={slot.id}
                    className="flex-1 py-2.5 px-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink inline-flex items-center justify-center gap-1 min-w-0"
                  >
                    <span
                      className={`material-symbols-outlined text-[16px] shrink-0 ${
                        slot.colorTone === 'basil'
                          ? 'text-bistro-basil'
                          : slot.colorTone === 'saffron'
                          ? 'text-bistro-saffron'
                          : 'text-bistro-terracotta'
                      }`}
                      aria-hidden="true"
                    >
                      {slot.icon}
                    </span>
                    <span className="truncate">{slot.label || 'Button'}</span>
                  </div>
                ))}
                <div className="flex-[1.3] py-2.5 px-3 rounded-full bg-bistro-terracotta text-white text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0">
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    shopping_bag
                  </span>
                  <span>Order · {zone.currencySymbol}420</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveButtons}
                className="w-full py-3 px-4 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-sm font-bold transition-colors"
              >
                {savedBanner
                  ? 'Saved to Zone QR Links ✓'
                  : `Save Pager Buttons for ${zone.venueName}`}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ==================== TAB 3: EXPERIENCE & ADD-ONS ==================== */}
      {workspaceTab === 'settings' && (
        <section className="max-w-3xl flex flex-col gap-6">
          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-6 flex flex-col gap-4">
            <div>
              <h2 className="font-editorial text-xl font-bold text-bistro-ink">
                Diner Ordering Mode
              </h2>
              <p className="text-xs text-bistro-muted mt-0.5">
                Choose whether guests place orders directly or browse and page staff.
              </p>
            </div>

            <label
              className={`flex items-start gap-3 p-4 rounded-xl cursor-pointer transition-colors ${
                state.settings.dinerMode === 'self_order'
                  ? 'bg-bistro-sand border-2 border-bistro-terracotta'
                  : 'bg-bistro-cream border border-bistro-border'
              }`}
            >
              <input
                type="radio"
                name="venueMode"
                checked={state.settings.dinerMode === 'self_order'}
                onChange={() => setDinerMode('self_order')}
                className="mt-0.5 text-bistro-terracotta focus:ring-bistro-terracotta"
              />
              <div>
                <p className="text-sm font-bold text-bistro-ink">
                  Full Self-Ordering + Table Pager
                </p>
                <p className="text-xs text-bistro-muted mt-0.5">
                  Diners browse, pair smart combos, and send orders straight to your counter queue.
                </p>
              </div>
            </label>

            <label
              className={`flex items-start gap-3 p-4 rounded-xl cursor-pointer transition-colors ${
                state.settings.dinerMode === 'browse_pager'
                  ? 'bg-bistro-sand border-2 border-bistro-terracotta'
                  : 'bg-bistro-cream border border-bistro-border'
              }`}
            >
              <input
                type="radio"
                name="venueMode"
                checked={state.settings.dinerMode === 'browse_pager'}
                onChange={() => setDinerMode('browse_pager')}
                className="mt-0.5 text-bistro-terracotta focus:ring-bistro-terracotta"
              />
              <div>
                <p className="text-sm font-bold text-bistro-ink">Browse + Table Pager Only</p>
                <p className="text-xs text-bistro-muted mt-0.5">
                  Ideal for full-service cafes: fast QR menu plus Waiter, Water &amp; Bill buttons.
                </p>
              </div>
            </label>
          </div>

          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-6 flex flex-col gap-4">
            <h2 className="font-editorial text-xl font-bold text-bistro-ink">
              Growth &amp; POS Add-Ons
            </h2>

            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-bistro-ink">
                  Multilingual Auto-Translate
                </p>
                <p className="text-xs text-bistro-muted">EN, HI, AR, ML, FR by guest phone locale</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={state.settings.autoTranslate}
                onClick={() => updateSettings({ autoTranslate: !state.settings.autoTranslate })}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
                  state.settings.autoTranslate
                    ? 'bg-bistro-green-bg text-bistro-basil'
                    : 'bg-bistro-sand text-bistro-muted'
                }`}
              >
                {state.settings.autoTranslate ? 'Active' : 'Off'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-bistro-border pt-4">
              <div>
                <p className="text-sm font-semibold text-bistro-ink">
                  Post-Bill Google Review Nudge
                </p>
                <p className="text-xs text-bistro-muted">
                  Prompts guests for a 5-star review right after requesting the bill
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={state.settings.googleReviewNudge}
                onClick={() =>
                  updateSettings({ googleReviewNudge: !state.settings.googleReviewNudge })
                }
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
                  state.settings.googleReviewNudge
                    ? 'bg-bistro-green-bg text-bistro-basil'
                    : 'bg-bistro-sand text-bistro-muted'
                }`}
              >
                {state.settings.googleReviewNudge ? 'Active' : 'Off'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-bistro-border pt-4">
              <div>
                <p className="text-sm font-semibold text-bistro-ink">POS Webhook Export</p>
                <p className="text-xs text-bistro-muted">
                  {state.settings.posMode === 'bundled'
                    ? 'Bundled POS Webhook Active'
                    : 'Standalone today · Optional API sync'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('pos')}
                className="px-4 py-1.5 rounded-full bg-bistro-sand text-bistro-ink text-xs font-semibold hover:bg-bistro-border/60"
              >
                Configure →
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ==================== MODALS & SLIDE-OVER INSPECTOR ==================== */}
      {zoneModal && (
        <ZoneFormModal
          mode={zoneModal}
          initialZone={zone}
          error={zoneModalError}
          onClose={() => setZoneModal(null)}
          onSubmit={handleSaveZone}
        />
      )}

      {floorModal && (
        <FloorFormModal
          mode={floorModal.mode}
          zoneName={zone.venueName}
          initialFloor={floorModal.floor}
          onClose={() => setFloorModal(null)}
          onSubmit={handleSaveFloor}
        />
      )}

      {roomModal && (
        <RoomFormModal
          mode={roomModal.mode}
          floors={floors}
          defaultFloorId={selectedFloor?.id || floors[0]?.id || ''}
          initialRoom={roomModal.room}
          onClose={() => setRoomModal(null)}
          onSubmit={handleSaveRoom}
        />
      )}

      {tableModal && (
        <TableFormModal
          mode={tableModal.mode}
          initialTab={tableModal.initialTab}
          zone={zone}
          defaultFloorId={selectedFloor?.id || floors[0]?.id || ''}
          defaultRoomId={
            selectedRoom?.id ||
            rooms.find((r) => r.floorId === (selectedFloor?.id || floors[0]?.id))?.id ||
            rooms[0]?.id ||
            ''
          }
          initialTable={tableModal.table}
          onClose={() => setTableModal(null)}
          onCreateSingle={handleCreateSingleTable}
          onCreateBatch={handleCreateBatchTables}
          onUpdateTable={handleUpdateTable}
        />
      )}

      {inspectedTable && (
        <TableInspectorDrawer
          zone={zone}
          table={inspectedTable}
          canDelete={zone.tables.length > 1}
          onClose={() => setInspectedTableId(null)}
          onEdit={() => setTableModal({ mode: 'edit', table: inspectedTable })}
          onDeleteRequest={() => {
            setConfirmDelete({
              type: 'table',
              id: inspectedTable.id,
              label: inspectedTable.name,
            });
            setInspectedTableId(null);
          }}
          onOpenDiner={() => {
            setActiveZone(zone.id);
            setActiveTableId(inspectedTable.id);
            setActiveTab('diner');
          }}
        />
      )}

      {tentModalScope && (
        <PrintableTentsModal
          zone={zone}
          slots={slots}
          initialScope={tentModalScope}
          selectedFloor={selectedFloor}
          selectedRoom={selectedRoom}
          onClose={() => setTentModalScope(null)}
        />
      )}
    </div>
  );
};
