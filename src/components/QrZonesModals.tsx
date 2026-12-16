import QRCode from 'qrcode';
import React, { useEffect, useMemo, useState } from 'react';
import { useDineLink } from '../context/DineLinkContext';
import { FloorInfo, PagerButtonConfig, RoomInfo, TableInfo, ZoneConfig } from '../types';
import { getTableFloor, getTableLocationLabel, getTableRoom } from '../utils/location';

/* ---------------- ZONE CREATE / EDIT MODAL ---------------- */
export interface ZoneFormValues {
  venueName: string;
  zoneLabel?: string;
  currencySymbol: string;
  kotTarget: 'Kitchen' | 'Bar';
  menuTemplate: 'dining' | 'cabana' | 'all';
  supportsRoomCharge: boolean;
  tablePrefix: string;
  tableNamePrefix: string;
  tableCount: number;
}

export const ZoneFormModal: React.FC<{
  mode: 'create' | 'edit';
  initialZone?: ZoneConfig;
  error: string | null;
  onClose: () => void;
  onSubmit: (values: ZoneFormValues) => Promise<void>;
}> = ({ mode, initialZone, error, onClose, onSubmit }) => {
  const [venueName, setVenueName] = useState(mode === 'edit' ? initialZone?.venueName || '' : '');
  const [zoneLabel, setZoneLabel] = useState(mode === 'edit' ? initialZone?.zoneLabel || '' : '');
  const [currencySymbol, setCurrencySymbol] = useState(
    mode === 'edit' ? initialZone?.currencySymbol || '₹' : '₹'
  );
  const [kotTarget, setKotTarget] = useState<'Kitchen' | 'Bar'>(
    mode === 'edit' ? initialZone?.kotTarget || 'Kitchen' : 'Kitchen'
  );
  const [menuTemplate, setMenuTemplate] = useState<'dining' | 'cabana' | 'all'>(
    mode === 'edit' ? initialZone?.menuTemplate || 'dining' : 'dining'
  );
  const [supportsRoomCharge, setSupportsRoomCharge] = useState(
    mode === 'edit' ? Boolean(initialZone?.supportsRoomCharge) : false
  );
  const [tablePrefix, setTablePrefix] = useState('T');
  const [tableNamePrefix, setTableNamePrefix] = useState('Table');
  const [tableCount, setTableCount] = useState(6);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      venueName,
      zoneLabel: zoneLabel || undefined,
      currencySymbol,
      kotTarget,
      menuTemplate,
      supportsRoomCharge,
      tablePrefix,
      tableNamePrefix,
      tableCount,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-2xl bg-bistro-card border border-bistro-border p-6 flex flex-col gap-5 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-editorial text-xl font-bold text-bistro-ink">
              {mode === 'edit' ? `Edit ${initialZone?.venueName}` : 'New Venue Zone'}
            </h3>
            <p className="text-xs text-bistro-muted mt-1">
              {mode === 'edit'
                ? 'Update zone naming, currency, KOT routing, or hotel room billing.'
                : 'Starts with a Ground Floor, Main Hall, and numbered table QR links you can customize anytime.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-bistro-sand hover:bg-bistro-border/60 flex items-center justify-center text-bistro-ink shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="sm:col-span-2 flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="zm-name">
              Zone / Venue Name *
            </label>
            <input
              id="zm-name"
              type="text"
              required
              autoFocus
              placeholder="e.g. Rooftop Lounge or Garden Bistro"
              value={venueName}
              onChange={(e) => setVenueName(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="zm-label">
              Short Subtitle (optional)
            </label>
            <input
              id="zm-label"
              type="text"
              placeholder="e.g. Rooftop Lounge (R1–R6)"
              value={zoneLabel}
              onChange={(e) => setZoneLabel(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="zm-menu">
              Starter Menu
            </label>
            <select
              id="zm-menu"
              value={menuTemplate}
              onChange={(e) => setMenuTemplate(e.target.value as 'dining' | 'cabana' | 'all')}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs font-semibold text-bistro-ink"
            >
              <option value="dining">Cafe / Dining Menu</option>
              <option value="cabana">Poolside / Bar Menu</option>
              <option value="all">Full Combined Menu</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="zm-kot">
              KOT / Order Routing
            </label>
            <select
              id="zm-kot"
              value={kotTarget}
              onChange={(e) => setKotTarget(e.target.value as 'Kitchen' | 'Bar')}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs font-semibold text-bistro-ink"
            >
              <option value="Kitchen">Kitchen</option>
              <option value="Bar">Bar</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="zm-curr">
              Currency
            </label>
            <select
              id="zm-curr"
              value={currencySymbol}
              onChange={(e) => setCurrencySymbol(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs font-semibold text-bistro-ink"
            >
              <option value="₹">₹ (INR)</option>
              <option value="$">$ (USD)</option>
              <option value="€">€ (EUR)</option>
              <option value="£">£ (GBP)</option>
              <option value="AED ">AED</option>
            </select>
          </div>

          {mode === 'create' && (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-bistro-muted" htmlFor="zm-count">
                  Starter Tables
                </label>
                <input
                  id="zm-count"
                  type="number"
                  min={1}
                  max={30}
                  value={tableCount}
                  onChange={(e) => setTableCount(Number(e.target.value))}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-bistro-muted" htmlFor="zm-prefix">
                  Code Prefix
                </label>
                <input
                  id="zm-prefix"
                  type="text"
                  value={tablePrefix}
                  onChange={(e) => setTablePrefix(e.target.value)}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs uppercase text-bistro-ink"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-bistro-muted" htmlFor="zm-word">
                  Seating Word
                </label>
                <input
                  id="zm-word"
                  type="text"
                  value={tableNamePrefix}
                  onChange={(e) => setTableNamePrefix(e.target.value)}
                  placeholder="Table / Booth / Cabana"
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink"
                />
              </div>
            </>
          )}

          <label className="sm:col-span-2 flex items-center gap-2.5 p-3 rounded-xl bg-bistro-sand/60 border border-bistro-border cursor-pointer">
            <input
              type="checkbox"
              checked={supportsRoomCharge}
              onChange={(e) => setSupportsRoomCharge(e.target.checked)}
              className="rounded text-bistro-terracotta focus:ring-bistro-terracotta"
            />
            <span className="text-xs font-medium text-bistro-ink">
              Enable Hotel Room Charge billing in this zone
            </span>
          </label>
        </div>

        {error && <p className="text-xs font-semibold text-bistro-red-text">{error}</p>}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-bistro-border">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs font-semibold text-bistro-muted hover:text-bistro-ink"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold transition-colors"
          >
            {mode === 'edit' ? 'Save Changes' : 'Create Zone'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* ---------------- FLOOR CREATE / EDIT MODAL ---------------- */
export const FloorFormModal: React.FC<{
  mode: 'create' | 'edit';
  zoneName: string;
  initialFloor?: FloorInfo;
  onClose: () => void;
  onSubmit: (values: { name: string; level?: string; description?: string }) => Promise<void>;
}> = ({ mode, zoneName, initialFloor, onClose, onSubmit }) => {
  const [name, setName] = useState(mode === 'edit' ? initialFloor?.name || '' : '');
  const [level, setLevel] = useState(mode === 'edit' ? initialFloor?.level || '' : '');
  const [description, setDescription] = useState(
    mode === 'edit' ? initialFloor?.description || '' : ''
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onSubmit({
      name: name.trim(),
      level: level.trim() || undefined,
      description: description.trim() || undefined,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-bistro-card border border-bistro-border p-6 flex flex-col gap-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-editorial text-xl font-bold text-bistro-ink">
              {mode === 'edit' ? 'Edit Floor' : 'Add Floor'}
            </h3>
            <p className="text-xs text-bistro-muted mt-0.5">Inside {zoneName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-bistro-sand hover:bg-bistro-border/60 flex items-center justify-center text-bistro-ink shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="flm-name">
              Floor Name *
            </label>
            <input
              id="flm-name"
              type="text"
              required
              autoFocus
              placeholder="e.g. Second Floor or Rooftop Deck"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="flm-level">
              Level Code (optional)
            </label>
            <input
              id="flm-level"
              type="text"
              placeholder="e.g. G, F1, F2, R"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2 font-mono text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="flm-desc">
              Description (optional)
            </label>
            <input
              id="flm-desc"
              type="text"
              placeholder="e.g. Open-air terrace & sunset bar"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-bistro-border">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs font-semibold text-bistro-muted hover:text-bistro-ink"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold transition-colors"
          >
            {mode === 'edit' ? 'Save Floor' : 'Add Floor'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* ---------------- ROOM CREATE / EDIT MODAL ---------------- */
export const RoomFormModal: React.FC<{
  mode: 'create' | 'edit';
  floors: FloorInfo[];
  defaultFloorId: string;
  initialRoom?: RoomInfo;
  onClose: () => void;
  onSubmit: (values: { floorId: string; name: string; description?: string }) => Promise<void>;
}> = ({ mode, floors, defaultFloorId, initialRoom, onClose, onSubmit }) => {
  const [floorId, setFloorId] = useState(
    mode === 'edit' ? initialRoom?.floorId || defaultFloorId : defaultFloorId
  );
  const [name, setName] = useState(mode === 'edit' ? initialRoom?.name || '' : '');
  const [description, setDescription] = useState(
    mode === 'edit' ? initialRoom?.description || '' : ''
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !floorId) return;
    await onSubmit({
      floorId,
      name: name.trim(),
      description: description.trim() || undefined,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-bistro-card border border-bistro-border p-6 flex flex-col gap-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-editorial text-xl font-bold text-bistro-ink">
              {mode === 'edit' ? 'Edit Room' : 'Add Room'}
            </h3>
            <p className="text-xs text-bistro-muted mt-0.5">
              {mode === 'edit'
                ? 'Rename this room or move it to another floor.'
                : 'Group tables into a dining hall, patio, or private room.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-bistro-sand hover:bg-bistro-border/60 flex items-center justify-center text-bistro-ink shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="rmm-floor">
              Floor
            </label>
            <select
              id="rmm-floor"
              value={floorId}
              onChange={(e) => setFloorId(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2.5 text-xs font-semibold text-bistro-ink"
            >
              {floors.map((fl) => (
                <option key={fl.id} value={fl.id}>
                  {fl.level ? `${fl.level} · ` : ''}
                  {fl.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="rmm-name">
              Room / Area Name *
            </label>
            <input
              id="rmm-name"
              type="text"
              required
              autoFocus
              placeholder="e.g. Private Dining, Main Hall, Sunny Patio"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="rmm-desc">
              Description (optional)
            </label>
            <input
              id="rmm-desc"
              type="text"
              placeholder="e.g. AC indoor seating with window booths"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-bistro-border">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs font-semibold text-bistro-muted hover:text-bistro-ink"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold transition-colors"
          >
            {mode === 'edit' ? 'Save Room' : 'Add Room'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* ---------------- TABLE CREATE (SINGLE / BATCH) OR EDIT MODAL ---------------- */
export const TableFormModal: React.FC<{
  mode: 'create' | 'edit';
  initialTab?: 'single' | 'batch';
  zone: ZoneConfig;
  defaultFloorId: string;
  defaultRoomId: string;
  initialTable?: TableInfo;
  onClose: () => void;
  onCreateSingle: (payload: {
    code: string;
    name: string;
    seats: number;
    subtitle?: string;
    roomNumber?: string;
    floorId: string;
    roomId: string;
  }) => Promise<void>;
  onCreateBatch: (payload: {
    prefix: string;
    namePrefix: string;
    count: number;
    seats: number;
    floorId: string;
    roomId: string;
  }) => Promise<void>;
  onUpdateTable: (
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
  ) => Promise<void>;
}> = ({
  mode,
  initialTab = 'single',
  zone,
  defaultFloorId,
  defaultRoomId,
  initialTable,
  onClose,
  onCreateSingle,
  onCreateBatch,
  onUpdateTable,
}) => {
  const floors = zone.floors || [];
  const rooms = zone.rooms || [];

  const [tab, setTab] = useState<'single' | 'batch'>(mode === 'edit' ? 'single' : initialTab);
  const [floorId, setFloorId] = useState(() => {
    if (mode === 'edit' && initialTable) {
      const rm = rooms.find((r) => r.id === initialTable.roomId);
      return initialTable.floorId || rm?.floorId || defaultFloorId;
    }
    return defaultFloorId;
  });
  const [roomId, setRoomId] = useState(() =>
    mode === 'edit' && initialTable ? initialTable.roomId || defaultRoomId : defaultRoomId
  );

  // Single / Edit fields
  const [code, setCode] = useState(mode === 'edit' ? initialTable?.code || '' : '');
  const [name, setName] = useState(mode === 'edit' ? initialTable?.name || '' : '');
  const [seats, setSeats] = useState(mode === 'edit' ? initialTable?.seats || 4 : 4);
  const [subtitle, setSubtitle] = useState(mode === 'edit' ? initialTable?.subtitle || '' : '');
  const [roomNumber, setRoomNumber] = useState(
    mode === 'edit' ? initialTable?.roomNumber || '' : ''
  );

  // Batch fields
  const sampleCode = zone.tables[0]?.code || 'T1';
  const prefixMatch = sampleCode.match(/^([A-Za-z]+)/);
  const [batchPrefix, setBatchPrefix] = useState(prefixMatch ? prefixMatch[1] : 'T');
  const [batchNamePrefix, setBatchNamePrefix] = useState(
    zone.supportsRoomCharge ? 'Cabana' : 'Table'
  );
  const [batchCount, setBatchCount] = useState(4);
  const [batchSeats, setBatchSeats] = useState(4);

  const floorRooms = useMemo(() => rooms.filter((r) => r.floorId === floorId), [rooms, floorId]);

  const handleFloorChange = (nextFloorId: string) => {
    setFloorId(nextFloorId);
    const firstRoom = rooms.find((r) => r.floorId === nextFloorId);
    setRoomId(firstRoom?.id || '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId) return;

    if (mode === 'edit' && initialTable) {
      await onUpdateTable(initialTable.id, {
        code: code.trim(),
        name: name.trim(),
        seats,
        subtitle: subtitle.trim(),
        roomNumber: roomNumber.trim(),
        floorId,
        roomId,
      });
      return;
    }

    if (tab === 'batch') {
      await onCreateBatch({
        prefix: batchPrefix,
        namePrefix: batchNamePrefix,
        count: batchCount,
        seats: batchSeats,
        floorId,
        roomId,
      });
      return;
    }

    if (!code.trim() && !name.trim()) return;
    await onCreateSingle({
      code: code.trim(),
      name: name.trim(),
      seats,
      subtitle: subtitle.trim() || undefined,
      roomNumber: roomNumber.trim() || undefined,
      floorId,
      roomId,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-bistro-card border border-bistro-border p-6 flex flex-col gap-5 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-editorial text-xl font-bold text-bistro-ink">
              {mode === 'edit' ? `Edit ${initialTable?.name}` : 'Add Tables'}
            </h3>
            <p className="text-xs text-bistro-muted mt-0.5">
              {mode === 'edit'
                ? 'Update details or move this table to another floor and room.'
                : 'Each new table automatically gets a live scannable QR link.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-bistro-sand hover:bg-bistro-border/60 flex items-center justify-center text-bistro-ink shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Single vs Batch segmented control when creating */}
        {mode === 'create' && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-bistro-sand border border-bistro-border">
            <button
              type="button"
              onClick={() => setTab('single')}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'single'
                  ? 'bg-bistro-card text-bistro-ink'
                  : 'text-bistro-muted hover:text-bistro-ink'
              }`}
            >
              Single Table
            </button>
            <button
              type="button"
              onClick={() => setTab('batch')}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'batch'
                  ? 'bg-bistro-card text-bistro-ink'
                  : 'text-bistro-muted hover:text-bistro-ink'
              }`}
            >
              Batch Generate
            </button>
          </div>
        )}

        {/* Shared Floor + Room assignment */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-floor">
              Floor
            </label>
            <select
              id="tbm-floor"
              value={floorId}
              onChange={(e) => handleFloorChange(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs font-semibold text-bistro-ink"
            >
              {floors.map((fl) => (
                <option key={fl.id} value={fl.id}>
                  {fl.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-room">
              Room
            </label>
            <select
              id="tbm-room"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs font-semibold text-bistro-ink"
            >
              {floorRooms.length === 0 ? (
                <option value="">No rooms on floor</option>
              ) : (
                floorRooms.map((rm) => (
                  <option key={rm.id} value={rm.id}>
                    {rm.name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {tab === 'single' ? (
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-code">
                Table Code *
              </label>
              <input
                id="tbm-code"
                type="text"
                autoFocus
                placeholder="e.g. T14"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs uppercase text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-seats">
                Seats
              </label>
              <input
                id="tbm-seats"
                type="number"
                min={1}
                max={30}
                value={seats}
                onChange={(e) => setSeats(Number(e.target.value))}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink tabular-nums"
              />
            </div>

            <div className="col-span-2 flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-name">
                Display Name
              </label>
              <input
                id="tbm-name"
                type="text"
                placeholder="e.g. Table 14 or Window Booth 2"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
              />
            </div>

            <div className="col-span-2 flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-sub">
                Spot Note (optional)
              </label>
              <input
                id="tbm-sub"
                type="text"
                placeholder="e.g. Near espresso bar, corner booth"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2 text-xs text-bistro-ink"
              />
            </div>

            {zone.supportsRoomCharge && (
              <div className="col-span-2 flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-rmnum">
                  Linked Hotel Room # (optional)
                </label>
                <input
                  id="tbm-rmnum"
                  type="text"
                  placeholder="e.g. 402"
                  value={roomNumber}
                  onChange={(e) => setRoomNumber(e.target.value)}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink"
                />
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-bpfx">
                Code Prefix
              </label>
              <input
                id="tbm-bpfx"
                type="text"
                value={batchPrefix}
                onChange={(e) => setBatchPrefix(e.target.value)}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs uppercase text-bistro-ink"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-bname">
                Name Prefix
              </label>
              <input
                id="tbm-bname"
                type="text"
                value={batchNamePrefix}
                onChange={(e) => setBatchNamePrefix(e.target.value)}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-bcnt">
                How Many Tables
              </label>
              <input
                id="tbm-bcnt"
                type="number"
                min={1}
                max={25}
                value={batchCount}
                onChange={(e) => setBatchCount(Number(e.target.value))}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-bistro-muted" htmlFor="tbm-bseats">
                Seats Each
              </label>
              <input
                id="tbm-bseats"
                type="number"
                min={1}
                max={30}
                value={batchSeats}
                onChange={(e) => setBatchSeats(Number(e.target.value))}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink tabular-nums"
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-bistro-border">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs font-semibold text-bistro-muted hover:text-bistro-ink"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!roomId}
            className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark disabled:opacity-40 text-white text-xs font-bold transition-colors"
          >
            {mode === 'edit'
              ? 'Save Table'
              : tab === 'batch'
              ? `Generate ${batchCount} Tables`
              : 'Add Table'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* ---------------- SLIDE-OVER TABLE QR INSPECTOR DRAWER ---------------- */
export const TableInspectorDrawer: React.FC<{
  zone: ZoneConfig;
  table: TableInfo;
  canDelete: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDeleteRequest: () => void;
  onOpenDiner: () => void;
}> = ({ zone, table, canDelete, onClose, onEdit, onDeleteRequest, onOpenDiner }) => {
  const { mintQrToken } = useDineLink();
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [encryptedUrl, setEncryptedUrl] = useState('');
  const [mintError, setMintError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const liveOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://dinelink.app';
  const locationPath = getTableLocationLabel(zone, table);
  const floor = getTableFloor(zone, table);
  const room = getTableRoom(zone, table);

  useEffect(() => {
    let mounted = true;
    setQrDataUrl('');
    setEncryptedUrl('');
    setMintError(null);

    mintQrToken(zone.id, table.id).then(async (res) => {
      if (!mounted) return;
      if (!res.ok || !res.path) {
        setMintError(res.error || 'Could not generate encrypted table QR.');
        return;
      }
      const fullUrl = `${liveOrigin}${res.path}`;
      setEncryptedUrl(fullUrl);
      try {
        const dataUrl = await QRCode.toDataURL(fullUrl, {
          margin: 1,
          width: 240,
          color: { dark: '#1F1A17', light: '#FFFFFF' },
        });
        if (mounted) setQrDataUrl(dataUrl);
      } catch {
        if (mounted) setMintError('Could not render QR code.');
      }
    });

    return () => {
      mounted = false;
    };
  }, [zone.id, table.id, liveOrigin, mintQrToken]);

  const handleCopy = () => {
    if (!encryptedUrl) return;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(encryptedUrl).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex justify-end"
      onClick={onClose}
    >
      <aside
        aria-label={`${table.name} Inspector`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-bistro-card border-l border-bistro-border h-full p-6 flex flex-col gap-6 overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-bistro-muted">
              {zone.venueName} · {locationPath}
            </p>
            <h3 className="font-editorial text-2xl font-bold text-bistro-ink mt-0.5">
              {table.name}
            </h3>
            <p className="text-xs text-bistro-muted mt-1 font-mono tabular-nums">
              {table.code} · {table.seats || 4} seats
              {table.roomNumber ? ` · Hotel Room ${table.roomNumber}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="w-9 h-9 rounded-full bg-bistro-sand hover:bg-bistro-border/60 flex items-center justify-center text-bistro-ink shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Crisp Scannable Encrypted QR Preview */}
        <div className="rounded-2xl bg-bistro-cream border border-bistro-border p-6 flex flex-col items-center text-center gap-3">
          <div className="w-44 h-44 rounded-xl bg-white p-3 border border-bistro-border flex items-center justify-center">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Encrypted QR code for ${table.name}`}
                className="w-full h-full object-contain"
              />
            ) : mintError ? (
              <span className="text-xs font-semibold text-bistro-red-text px-2">{mintError}</span>
            ) : (
              <span className="text-xs text-bistro-muted">Encrypting QR...</span>
            )}
          </div>
          <div>
            <p className="inline-flex items-center gap-1 text-xs font-semibold text-bistro-basil">
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                verified_user
              </span>
              <span>Encrypted Table QR · {table.code}</span>
            </p>
            <p className="text-xs text-bistro-muted mt-1">
              Locked to {zone.venueName} ({table.name}) · Routes to {zone.kotTarget}
            </p>
          </div>
        </div>

        {/* Primary Actions */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onOpenDiner}
            className="w-full py-3 px-4 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              open_in_new
            </span>
            <span>Preview Live Diner Menu</span>
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={!encryptedUrl}
              onClick={handleCopy}
              className="py-2.5 px-3 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-border/60 disabled:opacity-50 transition-colors"
            >
              {copied ? 'Encrypted Link Copied ✓' : 'Copy Encrypted QR Link'}
            </button>
            <button
              type="button"
              onClick={onEdit}
              className="py-2.5 px-3 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-border/60 transition-colors"
            >
              Edit / Move Table
            </button>
          </div>
        </div>

        {/* Details Breakdown */}
        <div className="border-t border-bistro-border pt-4 flex flex-col gap-2.5 text-xs">
          <div className="flex items-center justify-between gap-4">
            <span className="text-bistro-muted shrink-0">Zone</span>
            <span className="font-semibold text-bistro-ink text-right">{zone.venueName}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-bistro-muted shrink-0">Floor</span>
            <span className="font-semibold text-bistro-ink text-right">
              {floor ? `${floor.name}${floor.level ? ` (${floor.level})` : ''}` : '—'}
            </span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <span className="text-bistro-muted shrink-0">Room</span>
            <div className="text-right">
              <p className="font-semibold text-bistro-ink">{room ? room.name : '—'}</p>
              {room?.description && (
                <p className="text-[11px] text-bistro-muted mt-0.5">{room.description}</p>
              )}
            </div>
          </div>
          {table.roomNumber && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-bistro-muted shrink-0">Hotel Room</span>
              <span className="font-mono font-semibold text-bistro-ink">
                Room {table.roomNumber}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-4">
            <span className="text-bistro-muted shrink-0">Spot Note</span>
            <span className="font-semibold text-bistro-ink text-right">
              {table.subtitle || '—'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-bistro-muted shrink-0">Capacity</span>
            <span className="font-mono font-semibold text-bistro-ink tabular-nums">
              {table.seats || 4} guests
            </span>
          </div>
        </div>

        {canDelete && (
          <div className="mt-auto pt-4 border-t border-bistro-border">
            <button
              type="button"
              onClick={onDeleteRequest}
              className="w-full py-2.5 px-4 rounded-full text-xs font-semibold text-bistro-red-text hover:bg-bistro-red-bg transition-colors"
            >
              Remove {table.name}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};

/* ---------------- PRINTABLE TABLE TENT MODAL ---------------- */
export const PrintableTentsModal: React.FC<{
  zone: ZoneConfig;
  slots: PagerButtonConfig[];
  initialScope: 'all' | 'floor' | 'room';
  selectedFloor?: FloorInfo;
  selectedRoom?: RoomInfo;
  onClose: () => void;
}> = ({ zone, slots, initialScope, selectedFloor, selectedRoom, onClose }) => {
  const { mintQrBatch } = useDineLink();
  const [scope, setScope] = useState<'all' | 'floor' | 'room'>(initialScope);
  const [tentDataUrls, setTentDataUrls] = useState<Record<string, string>>({});

  const liveOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://dinelink.app';

  const tables = useMemo(() => {
    if (scope === 'room' && selectedRoom) {
      return zone.tables.filter((t) => t.roomId === selectedRoom.id);
    }
    if (scope === 'floor' && selectedFloor) {
      return zone.tables.filter((t) => t.floorId === selectedFloor.id);
    }
    return zone.tables;
  }, [scope, zone.tables, selectedFloor, selectedRoom]);

  useEffect(() => {
    let mounted = true;
    const ids = tables.map((tb) => tb.id);
    if (ids.length === 0) {
      setTentDataUrls({});
      return;
    }

    mintQrBatch(zone.id, ids).then(async (res) => {
      if (!mounted || !res.ok || !res.tokens) return;
      const entries = await Promise.all(
        tables.map(async (tb) => {
          const item = res.tokens![tb.id];
          if (!item?.path) return [tb.id, ''] as const;
          const url = `${liveOrigin}${item.path}`;
          const dataUrl = await QRCode.toDataURL(url, {
            margin: 1,
            width: 180,
            color: { dark: '#1F1A17', light: '#FFFFFF' },
          });
          return [tb.id, dataUrl] as const;
        })
      );
      if (mounted) {
        setTentDataUrls(Object.fromEntries(entries.filter(([, u]) => Boolean(u))));
      }
    });

    return () => {
      mounted = false;
    };
  }, [tables, zone.id, liveOrigin, mintQrBatch]);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-bistro-card border border-bistro-border p-6 flex flex-col gap-5 max-h-[90vh] overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <div>
            <h3 className="font-editorial text-xl font-bold text-bistro-ink">
              Printable QR Table Tents · {zone.venueName}
            </h3>
            <p className="text-xs text-bistro-muted mt-0.5">
              Each tent prints with an encrypted tamper-proof QR code locked strictly to your restaurant and table.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-bistro-sand flex items-center justify-center text-bistro-ink"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 no-print">
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              scope === 'all'
                ? 'bg-bistro-terracotta text-white'
                : 'bg-bistro-sand text-bistro-muted hover:text-bistro-ink'
            }`}
          >
            All in {zone.venueName} ({zone.tables.length})
          </button>
          {selectedFloor && (
            <button
              type="button"
              onClick={() => setScope('floor')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                scope === 'floor'
                  ? 'bg-bistro-terracotta text-white'
                  : 'bg-bistro-sand text-bistro-muted hover:text-bistro-ink'
              }`}
            >
              {selectedFloor.name}
            </button>
          )}
          {selectedRoom && (
            <button
              type="button"
              onClick={() => setScope('room')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                scope === 'room'
                  ? 'bg-bistro-terracotta text-white'
                  : 'bg-bistro-sand text-bistro-muted hover:text-bistro-ink'
              }`}
            >
              {selectedRoom.name}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {tables.map((tb) => (
            <div
              key={tb.id}
              className="rounded-2xl bg-bistro-cream border-2 border-dashed border-bistro-border p-5 flex flex-col items-center text-center gap-2"
            >
              <span className="text-xs font-bold text-bistro-terracotta">{zone.venueName}</span>
              <span className="text-[11px] text-bistro-muted">
                {getTableLocationLabel(zone, tb)}
              </span>
              <h4 className="font-editorial text-xl font-bold text-bistro-ink">{tb.name}</h4>
              <div className="w-28 h-28 bg-white p-2 rounded-xl border border-bistro-border flex items-center justify-center">
                {tentDataUrls[tb.id] && (
                  <img
                    src={tentDataUrls[tb.id]}
                    alt={`QR code for ${tb.name}`}
                    className="w-full h-full object-contain"
                  />
                )}
              </div>
              <p className="text-xs font-medium text-bistro-ink">
                Scan for Menu · {slots.map((s) => s.label).join(' · ')}
              </p>
              <p className="text-[11px] font-medium text-bistro-muted">
                Encrypted Table QR · {tb.code}
              </p>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-3 no-print pt-2 border-t border-bistro-border">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs font-semibold text-bistro-muted hover:text-bistro-ink"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              print
            </span>
            <span>Print {tables.length} Table Tents</span>
          </button>
        </div>
      </div>
    </div>
  );
};
