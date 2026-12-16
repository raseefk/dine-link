import React, { useEffect, useState } from 'react';
import { MenuItemPayload, useDineLink } from '../context/DineLinkContext';
import { MenuItem, Promotion, StockStatus, TimeMenuMode, ZoneId } from '../types';
import { formatMinutes, getEffectiveEndMinutes, resolveActiveSchedule } from '../utils/schedule';
import { MenuItemBuilderModal } from './MenuItemBuilderModal';
import { DineLinkLogo } from './ResilientImage';

type OwnerTab = 'stock' | 'sched' | 'stats';

const HALF_HOUR_SLOTS = Array.from({ length: 48 }, (_, i) => i * 30);

const TAG_ICON_OPTIONS = [
  { id: 'sell', label: 'Tag' },
  { id: 'eco', label: 'Veg' },
  { id: 'local_fire_department', label: 'Spicy' },
  { id: 'star', label: 'Star' },
  { id: 'bakery_dining', label: 'Bakery' },
  { id: 'local_bar', label: 'Drink' },
  { id: 'verified', label: 'Dietary' },
  { id: 'child_care', label: 'Kids' },
];

export const OwnerControlView: React.FC = () => {
  const {
    state,
    setItemStock,
    createMenuItem,
    updateMenuItem,
    deleteMenuItem,
    activateSchedule,
    createSchedule,
    deleteSchedule,
    updateSchedule,
    setItemSchedule,
    createTag,
    deleteTag,
    createPromotion,
    updatePromotion,
    deletePromotion,
    updateSettings,
    updateAnnouncement,
    createVoucher,
    redeemVoucherAtCounter,
  } = useDineLink();

  const [tab, setTab] = useState<OwnerTab>('stock');
  const [zoneFilter, setZoneFilter] = useState<'all' | ZoneId>('all');
  const [scheduleZoneFilter, setScheduleZoneFilter] = useState<'all' | ZoneId>('all');
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [bannerText, setBannerText] = useState(state.announcement.text);
  const [bannerActive, setBannerActive] = useState(state.announcement.active);
  const [bannerSavedMsg, setBannerSavedMsg] = useState<string | null>(null);
  const [nowDate, setNowDate] = useState(() => new Date());

  // Custom Tag creation state
  const [newTagLabel, setNewTagLabel] = useState('');
  const [newTagIcon, setNewTagIcon] = useState('sell');
  const [tagError, setTagError] = useState<string | null>(null);

  // Custom Schedule creation state
  const [showNewSchedule, setShowNewSchedule] = useState(false);
  const [newSchedName, setNewSchedName] = useState('');
  const [newSchedDesc, setNewSchedDesc] = useState('');
  const [newSchedStart, setNewSchedStart] = useState(600); // 10 AM
  const [newSchedEnd, setNewSchedEnd] = useState(840); // 2 PM
  const [newSchedDiscount, setNewSchedDiscount] = useState(0);
  const [newSchedKeepLeftovers, setNewSchedKeepLeftovers] = useState(false);
  const [schedError, setSchedError] = useState<string | null>(null);

  // Storewide / Zone / Tag Promotion creation state
  const [showNewPromo, setShowNewPromo] = useState(false);
  const [promoTitle, setPromoTitle] = useState('');
  const [promoSubtitle, setPromoSubtitle] = useState('');
  const [promoType, setPromoType] = useState<Promotion['promoType']>('percent_off');
  const [promoValue, setPromoValue] = useState(15);
  const [promoScope, setPromoScope] = useState<Promotion['scope']>('all');
  const [promoZoneId, setPromoZoneId] = useState<ZoneId>('dining');
  const [promoTagId, setPromoTagId] = useState<string>('veg');
  const [promoMinOrder, setPromoMinOrder] = useState(0);
  const [promoBadge, setPromoBadge] = useState('');
  const [promoError, setPromoError] = useState<string | null>(null);

  useEffect(() => {
    setBannerText(state.announcement.text);
    setBannerActive(state.announcement.active);
  }, [state.announcement.text, state.announcement.active]);

  useEffect(() => {
    const id = setInterval(() => setNowDate(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const scheduleStatus = resolveActiveSchedule(state, nowDate);
  const timeMenuMode: TimeMenuMode = state.settings.timeMenuMode || 'manual';

  const [newVoucherCode, setNewVoucherCode] = useState('');
  const [newVoucherTitle, setNewVoucherTitle] = useState('');
  const [newVoucherAmount, setNewVoucherAmount] = useState(150);
  const [newVoucherBuyer, setNewVoucherBuyer] = useState('');
  const [voucherError, setVoucherError] = useState<string | null>(null);

  const allZones = Object.values(state.zones);
  const filteredItems =
    zoneFilter === 'all'
      ? state.menuItems
      : state.menuItems.filter((m) => m.zoneId === zoneFilter);

  const scheduleFilteredItems =
    scheduleZoneFilter === 'all'
      ? state.menuItems
      : state.menuItems.filter((m) => m.zoneId === scheduleZoneFilter);

  const promoDishes = state.menuItems.filter(
    (m) => Boolean(m.comboOffer) || (m.promoDiscountPercent ?? 0) > 0
  );

  const openCreateModal = () => {
    setEditingItem(null);
    setBuilderOpen(true);
  };

  const openEditModal = (item: MenuItem) => {
    setEditingItem(item);
    setBuilderOpen(true);
  };

  const handleSaveMenuItem = async (payload: MenuItemPayload, editingId?: string) => {
    if (editingId) {
      return updateMenuItem(editingId, payload);
    }
    return createMenuItem(payload);
  };

  const getScheduleName = (scheduleId: string) => {
    if (!scheduleId || scheduleId === 'all') return 'All Day';
    return state.schedules.find((s) => s.id === scheduleId)?.name || scheduleId;
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    setTagError(null);
    if (!newTagLabel.trim()) return;
    const res = await createTag({ label: newTagLabel.trim(), icon: newTagIcon });
    if (!res.ok) {
      setTagError(res.error || 'Could not create tag');
      return;
    }
    setNewTagLabel('');
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSchedError(null);
    if (!newSchedName.trim()) {
      setSchedError('Please enter a schedule name.');
      return;
    }
    const res = await createSchedule({
      name: newSchedName.trim(),
      description: newSchedDesc.trim(),
      startMinutes: newSchedStart,
      endMinutes: newSchedEnd,
      keepUntilSoldOut: newSchedKeepLeftovers,
      discountPercent: newSchedDiscount,
    });
    if (!res.ok) {
      setSchedError(res.error || 'Could not create schedule');
      return;
    }
    setNewSchedName('');
    setNewSchedDesc('');
    setNewSchedDiscount(0);
    setNewSchedKeepLeftovers(false);
    setShowNewSchedule(false);
  };

  const handleCreatePromotion = async (e: React.FormEvent) => {
    e.preventDefault();
    setPromoError(null);
    if (!promoTitle.trim()) {
      setPromoError('Please enter a promotion title.');
      return;
    }
    const res = await createPromotion({
      title: promoTitle.trim(),
      subtitle: promoSubtitle.trim() || 'Limited-time offer for dine-in guests',
      badgeText: promoBadge.trim(),
      promoType,
      discountValue: promoType === 'special_deal' ? 0 : Number(promoValue) || 10,
      scope: promoScope,
      ...(promoScope === 'zone' ? { zoneId: promoZoneId } : {}),
      ...(promoScope === 'tag' ? { tagId: promoTagId } : {}),
      ...(promoMinOrder > 0 ? { minOrderAmount: promoMinOrder } : {}),
      active: true,
    });
    if (!res.ok) {
      setPromoError(res.error || 'Could not create promotion');
      return;
    }
    setPromoTitle('');
    setPromoSubtitle('');
    setPromoBadge('');
    setPromoMinOrder(0);
    setShowNewPromo(false);
  };

  const topVotedDishes = [...state.menuItems].sort((a, b) => b.votesCount - a.votesCount);
  const maxPeak = Math.max(...state.analytics.peakHours.map((p) => p.requests), 1);

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateAnnouncement(bannerText, bannerActive);
    setBannerSavedMsg('Announcement published to all diner QR menus!');
    setTimeout(() => setBannerSavedMsg(null), 2500);
  };

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setVoucherError(null);
    const res = await createVoucher({
      code: newVoucherCode,
      title: newVoucherTitle || 'Prepaid Bistro Credit',
      discountAmount: newVoucherAmount,
      currencySymbol: '₹',
      buyerName: newVoucherBuyer || 'Walk-in Guest',
    });
    if (!res.ok) {
      setVoucherError(res.error || 'Could not create voucher');
      return;
    }
    setNewVoucherCode('');
    setNewVoucherTitle('');
    setNewVoucherBuyer('');
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5">
      {/* Owner Header matching Stitch Bistro: Owner 2-Second Control */}
      <header className="rounded-2xl bg-bistro-card border border-bistro-border p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <DineLinkLogo className="h-6" />
          <span className="px-2.5 py-1 rounded-md bg-bistro-green-bg text-bistro-basil font-mono text-xs font-bold tabular-nums">
            +₹{state.analytics.upsellLiftAmount.toLocaleString()} Upsells
          </span>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-bistro-ink">
              Cafe Nook &amp; Palma Floor Control
            </h1>
            <p className="text-xs sm:text-sm text-bistro-muted">
              {Object.values(state.zones).reduce((s, z) => s + z.tables.length, 0)} active tables &amp;
              cabanas across {Object.keys(state.zones).length} zones · Instant sync (&lt;1s)
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-terracotta shrink-0">
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              bolt
            </span>
            <span>2s Control</span>
          </span>
        </div>

        {/* Segmented Tabs */}
        <div
          role="tablist"
          aria-label="Owner tabs"
          className="grid grid-cols-3 gap-1 p-1 rounded-full bg-bistro-sand border border-bistro-border"
        >
          <button
            role="tab"
            type="button"
            aria-selected={tab === 'stock'}
            onClick={() => setTab('stock')}
            className={`py-2 px-3 rounded-full text-xs transition-colors whitespace-nowrap ${
              tab === 'stock'
                ? 'bg-bistro-terracotta text-white font-bold'
                : 'text-bistro-muted font-semibold hover:text-bistro-ink'
            }`}
          >
            86 / Stock
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={tab === 'sched'}
            onClick={() => setTab('sched')}
            className={`py-2 px-3 rounded-full text-xs transition-colors whitespace-nowrap ${
              tab === 'sched'
                ? 'bg-bistro-terracotta text-white font-bold'
                : 'text-bistro-muted font-semibold hover:text-bistro-ink'
            }`}
          >
            Schedules &amp; Promos
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={tab === 'stats'}
            onClick={() => setTab('stats')}
            className={`py-2 px-3 rounded-full text-xs transition-colors whitespace-nowrap ${
              tab === 'stats'
                ? 'bg-bistro-terracotta text-white font-bold'
                : 'text-bistro-muted font-semibold hover:text-bistro-ink'
            }`}
          >
            Analytics
          </button>
        </div>
      </header>

      {/* TAB 1: INSTANT 86 / STOCK & MENU BUILDER */}
      {tab === 'stock' && (
        <section className="flex flex-col gap-4" aria-label="Instant 86 Stock and Menu Control">
          <div className="flex items-center justify-between gap-2.5 flex-wrap">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-editorial text-lg font-bold text-bistro-ink">
                Menu &amp; 2-Second Inventory
              </h2>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold transition-colors whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  add
                </span>
                <span>Add Menu Item</span>
              </button>
            </div>
            <div className="inline-flex flex-wrap items-center p-1 rounded-full bg-bistro-sand border border-bistro-border">
              <button
                type="button"
                onClick={() => setZoneFilter('all')}
                className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                  zoneFilter === 'all'
                    ? 'bg-bistro-card text-bistro-ink shadow-xs'
                    : 'text-bistro-muted hover:text-bistro-ink'
                }`}
              >
                All Zones ({state.menuItems.length})
              </button>
              {allZones.map((z) => (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => setZoneFilter(z.id)}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                    zoneFilter === z.id
                      ? 'bg-bistro-card text-bistro-ink shadow-xs'
                      : 'text-bistro-muted hover:text-bistro-ink'
                  }`}
                >
                  {z.venueName}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Menu Tags Manager */}
          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-editorial text-base font-bold text-bistro-ink">
                  Menu Filter Tags
                </h3>
                <p className="text-xs text-bistro-muted">
                  Create dietary or highlight tags (e.g. Keto, Spicy, Kids Meal) to tag dishes and filter on Diner QR menus.
                </p>
              </div>
              <form onSubmit={handleCreateTag} className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Tag icon"
                  value={newTagIcon}
                  onChange={(e) => setNewTagIcon(e.target.value)}
                  className="rounded-full border border-bistro-border bg-bistro-cream px-2.5 py-1.5 text-xs font-semibold text-bistro-ink"
                >
                  {TAG_ICON_OPTIONS.map((ic) => (
                    <option key={ic.id} value={ic.id}>
                      {ic.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newTagLabel}
                  onChange={(e) => setNewTagLabel(e.target.value)}
                  placeholder="New tag (e.g. Keto, Nut-Free)"
                  className="rounded-full border border-bistro-border bg-bistro-cream px-3 py-1.5 text-xs text-bistro-ink w-48"
                />
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold whitespace-nowrap"
                >
                  + Create Tag
                </button>
              </form>
            </div>
            {tagError && <p className="text-xs font-semibold text-bistro-red-text">{tagError}</p>}
            <div className="flex flex-wrap items-center gap-1.5">
              {(state.tags || []).map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink"
                >
                  {tag.icon && (
                    <span
                      className="material-symbols-outlined text-[13px] text-bistro-terracotta"
                      aria-hidden="true"
                    >
                      {tag.icon}
                    </span>
                  )}
                  <span>{tag.label}</span>
                  {(state.tags || []).length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteTag(tag.id)}
                      aria-label={`Delete tag ${tag.label}`}
                      className="w-4 h-4 rounded-full hover:bg-bistro-red-bg hover:text-bistro-red-text flex items-center justify-center text-bistro-muted transition-colors"
                    >
                      <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                        close
                      </span>
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-8 text-center flex flex-col items-center gap-2.5">
              <p className="text-sm font-bold text-bistro-ink">No custom dishes in this zone yet.</p>
              <p className="text-xs text-bistro-muted">
                Add a dish directly for this zone, or diners will see its starter menu template.
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-1 px-4 py-2 rounded-full bg-bistro-terracotta text-white text-xs font-bold"
              >
                + Add First Dish
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredItems.map((item) => {
                const isOn = item.stockStatus !== 'out_of_stock';
                const isLow = item.stockStatus === 'low_stock';
                const zoneObj = state.zones[item.zoneId];
                const currency = zoneObj?.currencySymbol || '₹';
                const hasDiscount = (item.promoDiscountPercent ?? 0) > 0;
                const promoPrice = hasDiscount
                  ? Math.max(1, Math.round(item.price * (1 - (item.promoDiscountPercent || 0) / 100)))
                  : item.price;

                const setStatus = (s: StockStatus) =>
                  setItemStock(item.id, s, s === 'low_stock' ? 'Only 3 left' : item.scarcityLabel);

                return (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-bold text-bistro-ink truncate">{item.name}</p>
                          <span className="px-1.5 py-0.5 rounded bg-bistro-sand border border-bistro-border text-[10px] font-semibold text-bistro-muted">
                            {zoneObj?.venueName || item.zoneId}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-bistro-sand text-[10px] font-semibold text-bistro-ink">
                            {getScheduleName(item.scheduleId)}
                          </span>
                        </div>
                        <p
                          className={`text-xs font-semibold mt-1 ${
                            item.stockStatus === 'out_of_stock'
                              ? 'text-bistro-red-text'
                              : isLow
                              ? 'text-bistro-saffron'
                              : 'text-bistro-basil'
                          }`}
                        >
                          {item.stockStatus === 'out_of_stock'
                            ? `86'd — ${item.restockNote}`
                            : isLow
                            ? `Low Stock • "${item.scarcityLabel || 'Only 3 left'}" badge`
                            : hasDiscount
                            ? `In Stock • ${currency}${promoPrice} (was ${currency}${item.price})`
                            : `In Stock • ${currency}${item.price}`}
                        </p>
                        {(hasDiscount || item.comboOffer) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {hasDiscount && (
                              <span className="px-2 py-0.5 rounded-md bg-bistro-amber-bg text-bistro-saffron text-[11px] font-bold">
                                {item.promoLabel || `${item.promoDiscountPercent}% Off`}
                              </span>
                            )}
                            {item.comboOffer && (
                              <span className="px-2 py-0.5 rounded-md bg-bistro-green-bg text-bistro-basil text-[11px] font-bold">
                                Combo: +{item.comboOffer.addonName} ({currency}
                                {item.comboOffer.bundlePrice})
                              </span>
                            )}
                          </div>
                        )}
                        {((item.portions && item.portions.length > 0) ||
                          (item.optionGroups && item.optionGroups.length > 0)) && (
                          <p className="text-[11px] text-bistro-muted mt-1.5 leading-snug">
                            {[
                              item.portions && item.portions.length > 0
                                ? `Portions: ${item.portions
                                    .map((p) => `${p.name} ${currency}${p.price}`)
                                    .join(' · ')}`
                                : null,
                              item.optionGroups && item.optionGroups.length > 0
                                ? `${item.optionGroups.length} option ${
                                    item.optionGroups.length === 1 ? 'group' : 'groups'
                                  } (${item.optionGroups.map((g) => g.name).join(', ')})`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          aria-label={`Edit ${item.name}`}
                          className="w-8 h-8 rounded-full bg-bistro-sand border border-bistro-border flex items-center justify-center text-bistro-ink hover:bg-bistro-terracotta hover:text-white hover:border-bistro-terracotta transition-colors"
                          title="Edit dish, schedule & promos"
                        >
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            edit
                          </span>
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isOn}
                          aria-label={`Toggle ${item.name}`}
                          onClick={() => setStatus(isOn ? 'out_of_stock' : 'in_stock')}
                          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors ${
                            isOn
                              ? 'bg-bistro-basil'
                              : 'bg-bistro-red-bg border border-bistro-red-text'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 rounded-full transition-transform ${
                              isOn
                                ? 'translate-x-5 bg-white'
                                : 'translate-x-0 bg-bistro-red-text'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 border-t border-bistro-border pt-2.5">
                      {(['in_stock', 'low_stock', 'out_of_stock'] as StockStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setStatus(st)}
                          className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                            item.stockStatus === st
                              ? st === 'out_of_stock'
                                ? 'bg-bistro-red-bg border-bistro-red-text/40 text-bistro-red-text'
                                : st === 'low_stock'
                                ? 'bg-bistro-amber-bg border-bistro-saffron/40 text-bistro-saffron'
                                : 'bg-bistro-green-bg border-bistro-basil/40 text-bistro-basil'
                              : 'bg-bistro-cream border-bistro-border text-bistro-muted hover:text-bistro-ink'
                          }`}
                        >
                          {st === 'in_stock' ? 'In Stock' : st === 'low_stock' ? 'Low Stock' : "86'd"}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: TIME-BASED MENUS, ANNOUNCEMENTS & VOUCHERS */}
      {tab === 'sched' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Time-Based Schedules with Auto / Manual / Disabled Owner Customization */}
          <div className="lg:col-span-6 flex flex-col gap-3.5">
            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-editorial text-lg font-bold text-bistro-ink">
                    Time-of-Day Menus
                  </h2>
                  <p className="text-xs text-bistro-muted">
                    Choose whether menus switch automatically by clock, manually, or stay All-Day.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewSchedule((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    {showNewSchedule ? 'close' : 'add'}
                  </span>
                  <span>{showNewSchedule ? 'Close' : 'New Schedule'}</span>
                </button>
              </div>

              {showNewSchedule && (
                <form
                  onSubmit={handleCreateSchedule}
                  className="rounded-xl bg-bistro-sand/70 border border-bistro-border p-3.5 flex flex-col gap-2.5"
                >
                  <p className="text-xs font-bold text-bistro-terracotta uppercase tracking-wider">
                    Create Custom Schedule
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      placeholder="Name (e.g. Sunday Brunch, High Tea)"
                      value={newSchedName}
                      onChange={(e) => setNewSchedName(e.target.value)}
                      className="rounded-xl border border-bistro-border bg-bistro-card px-3 py-2 text-xs font-semibold text-bistro-ink sm:col-span-2"
                    />
                    <input
                      type="text"
                      placeholder="Short description (optional)"
                      value={newSchedDesc}
                      onChange={(e) => setNewSchedDesc(e.target.value)}
                      className="rounded-xl border border-bistro-border bg-bistro-card px-3 py-2 text-xs text-bistro-ink sm:col-span-2"
                    />
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-semibold text-bistro-muted">Start Time</span>
                      <select
                        value={newSchedStart}
                        onChange={(e) => setNewSchedStart(Number(e.target.value))}
                        className="rounded-lg border border-bistro-border bg-bistro-card px-2.5 py-1.5 font-mono text-xs font-semibold text-bistro-ink"
                      >
                        {HALF_HOUR_SLOTS.map((m) => (
                          <option key={m} value={m}>
                            {formatMinutes(m)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-semibold text-bistro-muted">End Time</span>
                      <select
                        value={newSchedEnd}
                        onChange={(e) => setNewSchedEnd(Number(e.target.value))}
                        className="rounded-lg border border-bistro-border bg-bistro-card px-2.5 py-1.5 font-mono text-xs font-semibold text-bistro-ink"
                      >
                        {HALF_HOUR_SLOTS.map((m) => (
                          <option key={m} value={m}>
                            {formatMinutes(m)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-semibold text-bistro-muted">
                        Optional Auto-Discount %
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={80}
                        value={newSchedDiscount}
                        onChange={(e) => setNewSchedDiscount(Math.max(0, Number(e.target.value)))}
                        className="rounded-lg border border-bistro-border bg-bistro-card px-2.5 py-1.5 font-mono text-xs font-bold text-bistro-ink"
                      />
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-bistro-ink cursor-pointer self-end pb-1.5">
                      <input
                        type="checkbox"
                        checked={newSchedKeepLeftovers}
                        onChange={(e) => setNewSchedKeepLeftovers(e.target.checked)}
                        className="rounded text-bistro-terracotta focus:ring-bistro-terracotta"
                      />
                      <span>Keep serving until 86&apos;d</span>
                    </label>
                  </div>
                  {schedError && (
                    <p className="text-xs font-semibold text-bistro-red-text">{schedError}</p>
                  )}
                  <button
                    type="submit"
                    className="py-2 px-4 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold self-start"
                  >
                    Create Schedule
                  </button>
                </form>
              )}

              {/* 3-Way Mode Selector: Auto | Manual | Disabled */}
              <div
                role="radiogroup"
                aria-label="Time-based menu mode"
                className="grid grid-cols-3 gap-1.5 p-1 rounded-full bg-bistro-sand border border-bistro-border"
              >
                {(
                  [
                    { id: 'auto', label: 'Auto by Clock' },
                    { id: 'manual', label: 'Manual' },
                    { id: 'disabled', label: 'Disabled' },
                  ] as { id: TimeMenuMode; label: string }[]
                ).map((opt) => {
                  const selected = timeMenuMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => updateSettings({ timeMenuMode: opt.id })}
                      className={`py-2 px-2 rounded-full text-xs transition-colors whitespace-nowrap ${
                        selected
                          ? 'bg-bistro-terracotta text-white font-bold'
                          : 'text-bistro-muted font-semibold hover:text-bistro-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl bg-bistro-sand/70 border border-bistro-border px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-bistro-ink truncate">
                  Diner view: {scheduleStatus.displayLabel}
                </span>
                {timeMenuMode === 'auto' && (
                  <span className="font-mono text-[11px] font-bold text-bistro-terracotta shrink-0 tabular-nums">
                    {nowDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </div>
            </div>

            {state.schedules.map((sched) => {
              const isCurrentlyLive =
                timeMenuMode !== 'disabled' && scheduleStatus.activeSchedule?.id === sched.id;
              const isDisabledAll = timeMenuMode === 'disabled';
              const effectiveEnd = getEffectiveEndMinutes(sched);
              const isExtended = effectiveEnd > sched.endMinutes;

              const handleExtendToday = (addMins: number) => {
                const nextEnd = Math.min(1410, effectiveEnd + addMins);
                updateSchedule(sched.id, { extendedUntilMinutes: nextEnd });
              };

              return (
                <div
                  key={sched.id}
                  className={`rounded-2xl bg-bistro-card p-4 flex flex-col gap-3 transition-opacity ${
                    isDisabledAll || !sched.enabled
                      ? 'border border-bistro-border opacity-65'
                      : isCurrentlyLive
                      ? 'border-2 border-bistro-terracotta'
                      : 'border border-bistro-border'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-bistro-ink">{sched.name}</p>
                        {isCurrentlyLive && (
                          <span className="px-2 py-0.5 rounded-md bg-bistro-green-bg text-bistro-basil text-[11px] font-bold">
                            {timeMenuMode === 'auto' ? 'Auto Live' : 'Live'}
                          </span>
                        )}
                        {isExtended && !isDisabledAll && (
                          <span className="px-2 py-0.5 rounded-md bg-bistro-amber-bg text-bistro-saffron text-[11px] font-bold">
                            Extended till {formatMinutes(effectiveEnd)} today
                          </span>
                        )}
                        {(sched.discountPercent ?? 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-bistro-terracotta/15 text-bistro-terracotta text-[11px] font-bold">
                            {sched.discountPercent}% Off
                          </span>
                        )}
                        {!sched.enabled && (
                          <span className="px-2 py-0.5 rounded-md bg-bistro-sand text-bistro-muted text-[11px] font-semibold">
                            Off
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-bistro-muted mt-0.5">{sched.description}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {state.schedules.length > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteSchedule(sched.id)}
                          aria-label={`Delete ${sched.name}`}
                          className="w-7 h-7 rounded-full bg-bistro-sand hover:bg-bistro-red-bg hover:text-bistro-red-text flex items-center justify-center text-bistro-muted transition-colors"
                          title="Delete schedule"
                        >
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            delete
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={sched.enabled}
                        aria-label={`Enable ${sched.name}`}
                        disabled={isDisabledAll}
                        onClick={() => updateSchedule(sched.id, { enabled: !sched.enabled })}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                          sched.enabled && !isDisabledAll
                            ? 'bg-bistro-basil'
                            : 'bg-bistro-sand border border-bistro-border'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 rounded-full transition-transform ${
                            sched.enabled && !isDisabledAll
                              ? 'translate-x-5 bg-white'
                              : 'translate-x-0 bg-bistro-muted'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Exact Half-Hour Schedule Time Pickers + Manual Activate Button */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-bistro-border pt-2.5">
                    <div className="flex items-center gap-1.5 text-xs">
                      <label className="text-bistro-muted font-semibold" htmlFor={`start-${sched.id}`}>
                        Time:
                      </label>
                      <select
                        id={`start-${sched.id}`}
                        disabled={isDisabledAll}
                        value={sched.startMinutes}
                        onChange={(e) =>
                          updateSchedule(sched.id, { startMinutes: Number(e.target.value) })
                        }
                        className="rounded-lg border border-bistro-border bg-bistro-cream px-2 py-1 font-mono text-xs font-semibold text-bistro-ink"
                      >
                        {HALF_HOUR_SLOTS.map((mins) => (
                          <option key={mins} value={mins}>
                            {formatMinutes(mins)}
                          </option>
                        ))}
                      </select>
                      <span className="text-bistro-muted">to</span>
                      <select
                        aria-label={`${sched.name} end time`}
                        disabled={isDisabledAll}
                        value={sched.endMinutes}
                        onChange={(e) =>
                          updateSchedule(sched.id, { endMinutes: Number(e.target.value) })
                        }
                        className="rounded-lg border border-bistro-border bg-bistro-cream px-2 py-1 font-mono text-xs font-semibold text-bistro-ink"
                      >
                        {HALF_HOUR_SLOTS.map((mins) => (
                          <option key={mins} value={mins}>
                            {formatMinutes(mins)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {!isDisabledAll && !isCurrentlyLive && (
                      <button
                        type="button"
                        onClick={() => activateSchedule(sched.id)}
                        className="px-3 py-1.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-ink hover:bg-bistro-terracotta hover:text-white transition-colors shrink-0"
                      >
                        Enable Manually Now
                      </button>
                    )}
                  </div>

                  {/* Leftover Handling: Keep Serving Until Sold Out + Extend Today (+30m / +1h) */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-bistro-sand/60 border border-bistro-border px-3 py-2">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-bistro-ink cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isDisabledAll || !sched.enabled}
                        checked={Boolean(sched.keepUntilSoldOut)}
                        onChange={(e) =>
                          updateSchedule(sched.id, { keepUntilSoldOut: e.target.checked })
                        }
                        className="rounded text-bistro-terracotta focus:ring-bistro-terracotta"
                      />
                      <span>Keep serving after cutoff until 86&apos;d</span>
                    </label>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-semibold text-bistro-muted">Extend today:</span>
                      <button
                        type="button"
                        disabled={isDisabledAll || !sched.enabled}
                        onClick={() => handleExtendToday(30)}
                        className="px-2 py-1 rounded-md bg-bistro-card border border-bistro-border text-[11px] font-bold text-bistro-ink hover:bg-bistro-border/60 disabled:opacity-50"
                      >
                        +30m
                      </button>
                      <button
                        type="button"
                        disabled={isDisabledAll || !sched.enabled}
                        onClick={() => handleExtendToday(60)}
                        className="px-2 py-1 rounded-md bg-bistro-card border border-bistro-border text-[11px] font-bold text-bistro-ink hover:bg-bistro-border/60 disabled:opacity-50"
                      >
                        +1h
                      </button>
                      {isExtended && (
                        <button
                          type="button"
                          onClick={() =>
                            updateSchedule(sched.id, { extendedUntilMinutes: null })
                          }
                          className="px-2 py-1 rounded-md text-[11px] font-bold text-bistro-terracotta hover:underline"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Dish-to-Schedule Assignment (All Zones) */}
            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-editorial text-base font-bold text-bistro-ink">
                    Assign Dishes to Time Menus
                  </h3>
                  <p className="text-xs text-bistro-muted">
                    Choose which time-of-day menu each dish appears in across any zone.
                  </p>
                </div>
                <select
                  aria-label="Filter dishes by zone"
                  value={scheduleZoneFilter}
                  onChange={(e) => setScheduleZoneFilter(e.target.value)}
                  className="rounded-full border border-bistro-border bg-bistro-sand px-3 py-1 text-xs font-bold text-bistro-ink"
                >
                  <option value="all">All Zones</option>
                  {allZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.venueName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col divide-y divide-bistro-border max-h-80 overflow-y-auto pr-1">
                {scheduleFilteredItems.map((dish) => (
                  <div
                    key={dish.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-bistro-ink truncate">{dish.name}</p>
                      <p className="text-[11px] text-bistro-muted truncate">
                        {state.zones[dish.zoneId]?.venueName || dish.zoneId}
                      </p>
                    </div>
                    <select
                      aria-label={`Menu schedule for ${dish.name}`}
                      value={dish.scheduleId}
                      onChange={(e) => setItemSchedule(dish.id, e.target.value)}
                      className="rounded-lg border border-bistro-border bg-bistro-cream px-2.5 py-1.5 text-xs font-semibold text-bistro-ink shrink-0"
                    >
                      <option value="all">All Day</option>
                      {state.schedules.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            {/* Top Announcement Banner Editor */}
            <form
              onSubmit={handleSaveAnnouncement}
              className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3 mt-2"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-editorial text-base font-bold text-bistro-ink">
                  Top Announcement Banner
                </h3>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-bistro-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bannerActive}
                    onChange={(e) => setBannerActive(e.target.checked)}
                    className="rounded text-bistro-terracotta focus:ring-bistro-terracotta"
                  />
                  <span>Visible to Diners</span>
                </label>
              </div>
              <input
                type="text"
                value={bannerText}
                onChange={(e) => setBannerText(e.target.value)}
                placeholder="e.g. Fresh sourdough out of the oven at 4 PM"
                className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs sm:text-sm text-bistro-ink"
              />
              <button
                type="submit"
                className="py-2.5 px-4 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold self-start"
              >
                Publish Announcement
              </button>
              {bannerSavedMsg && (
                <p className="text-xs font-semibold text-bistro-basil">{bannerSavedMsg}</p>
              )}
            </form>
          </div>

          {/* Right Column: Storewide Promotions + Dish Promos & Combos + Prepaid Vouchers */}
          <div className="lg:col-span-6 flex flex-col gap-5">
            {/* Storewide / Zone / Tag Promotions Manager */}
            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 sm:p-5 flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-editorial text-lg font-bold text-bistro-ink">
                    Promotions &amp; Offers
                  </h2>
                  <p className="text-xs text-bistro-muted">
                    Launch venue-wide, zone-specific, or tag-based discounts &amp; deals live to guests.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewPromo((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    {showNewPromo ? 'close' : 'campaign'}
                  </span>
                  <span>{showNewPromo ? 'Close' : 'Create Promotion'}</span>
                </button>
              </div>

              {showNewPromo && (
                <form
                  onSubmit={handleCreatePromotion}
                  className="rounded-xl bg-bistro-sand/70 border border-bistro-border p-3.5 flex flex-col gap-2.5"
                >
                  <p className="text-xs font-bold text-bistro-terracotta uppercase tracking-wider">
                    New Promotion
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      placeholder="Title (e.g. Weekend 15% Off All Veg)"
                      value={promoTitle}
                      onChange={(e) => setPromoTitle(e.target.value)}
                      className="rounded-xl border border-bistro-border bg-bistro-card px-3 py-2 text-xs font-semibold text-bistro-ink sm:col-span-2"
                    />
                    <input
                      type="text"
                      placeholder="Details / terms shown to diners"
                      value={promoSubtitle}
                      onChange={(e) => setPromoSubtitle(e.target.value)}
                      className="rounded-xl border border-bistro-border bg-bistro-card px-3 py-2 text-xs text-bistro-ink sm:col-span-2"
                    />
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-semibold text-bistro-muted">Promo Type</span>
                      <select
                        value={promoType}
                        onChange={(e) => setPromoType(e.target.value as Promotion['promoType'])}
                        className="rounded-lg border border-bistro-border bg-bistro-card px-2.5 py-1.5 text-xs font-semibold text-bistro-ink"
                      >
                        <option value="percent_off">% Off Qualifying Dishes</option>
                        <option value="flat_off">Flat Bill Discount</option>
                        <option value="special_deal">Special Deal Banner (e.g. BOGO)</option>
                      </select>
                    </label>
                    {promoType !== 'special_deal' ? (
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] font-semibold text-bistro-muted">
                          {promoType === 'percent_off' ? 'Discount (%)' : 'Flat Amount Off'}
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={promoType === 'percent_off' ? 80 : 5000}
                          value={promoValue}
                          onChange={(e) => setPromoValue(Math.max(1, Number(e.target.value)))}
                          className="rounded-lg border border-bistro-border bg-bistro-card px-2.5 py-1.5 font-mono text-xs font-bold text-bistro-ink"
                        />
                      </label>
                    ) : (
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] font-semibold text-bistro-muted">
                          Badge Label
                        </span>
                        <input
                          type="text"
                          placeholder="e.g. 2-for-1 Deal"
                          value={promoBadge}
                          onChange={(e) => setPromoBadge(e.target.value)}
                          className="rounded-lg border border-bistro-border bg-bistro-card px-2.5 py-1.5 text-xs text-bistro-ink"
                        />
                      </label>
                    )}

                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-semibold text-bistro-muted">Applies To</span>
                      <select
                        value={promoScope}
                        onChange={(e) => setPromoScope(e.target.value as Promotion['scope'])}
                        className="rounded-lg border border-bistro-border bg-bistro-card px-2.5 py-1.5 text-xs font-semibold text-bistro-ink"
                      >
                        <option value="all">All Zones &amp; Dishes</option>
                        <option value="zone">Specific Zone</option>
                        <option value="tag">Dishes with Specific Tag</option>
                      </select>
                    </label>

                    {promoScope === 'zone' && (
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] font-semibold text-bistro-muted">
                          Target Zone
                        </span>
                        <select
                          value={promoZoneId}
                          onChange={(e) => setPromoZoneId(e.target.value)}
                          className="rounded-lg border border-bistro-border bg-bistro-card px-2.5 py-1.5 text-xs font-semibold text-bistro-ink"
                        >
                          {allZones.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.venueName}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    {promoScope === 'tag' && (
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] font-semibold text-bistro-muted">
                          Target Tag
                        </span>
                        <select
                          value={promoTagId}
                          onChange={(e) => setPromoTagId(e.target.value)}
                          className="rounded-lg border border-bistro-border bg-bistro-card px-2.5 py-1.5 text-xs font-semibold text-bistro-ink"
                        >
                          {(state.tags || []).map((tg) => (
                            <option key={tg.id} value={tg.id}>
                              {tg.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    {promoType === 'flat_off' && (
                      <label className="flex flex-col gap-1 sm:col-span-2">
                        <span className="text-[11px] font-semibold text-bistro-muted">
                          Minimum Bill Amount (optional, 0 for none)
                        </span>
                        <input
                          type="number"
                          min={0}
                          value={promoMinOrder}
                          onChange={(e) => setPromoMinOrder(Math.max(0, Number(e.target.value)))}
                          className="rounded-lg border border-bistro-border bg-bistro-card px-2.5 py-1.5 font-mono text-xs font-bold text-bistro-ink"
                        />
                      </label>
                    )}
                  </div>
                  {promoError && (
                    <p className="text-xs font-semibold text-bistro-red-text">{promoError}</p>
                  )}
                  <button
                    type="submit"
                    className="py-2 px-4 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold self-start"
                  >
                    Launch Promotion
                  </button>
                </form>
              )}

              {(state.promotions || []).length === 0 ? (
                <p className="text-xs text-bistro-muted py-1">
                  No venue promotions yet. Click <strong>Create Promotion</strong> to launch one.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {(state.promotions || []).map((promo) => {
                    const scopeText =
                      promo.scope === 'zone'
                        ? state.zones[promo.zoneId || '']?.venueName || promo.zoneId
                        : promo.scope === 'tag'
                        ? `Tag: ${(state.tags || []).find((t) => t.id === promo.tagId)?.label || promo.tagId}`
                        : 'All Zones';
                    return (
                      <div
                        key={promo.id}
                        className={`rounded-xl border p-3 flex items-center justify-between gap-3 transition-opacity ${
                          promo.active
                            ? 'bg-bistro-sand border-bistro-border'
                            : 'bg-bistro-cream border-bistro-border opacity-60'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-bistro-ink truncate">
                              {promo.title}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-bistro-terracotta text-white text-[10px] font-bold">
                              {promo.badgeText}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-bistro-card border border-bistro-border text-[10px] font-semibold text-bistro-muted">
                              {scopeText}
                            </span>
                          </div>
                          <p className="text-[11px] text-bistro-muted truncate mt-0.5">
                            {promo.subtitle}
                            {promo.minOrderAmount ? ` · Min bill ${promo.minOrderAmount}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={promo.active}
                            aria-label={`Toggle ${promo.title}`}
                            onClick={() => updatePromotion(promo.id, { active: !promo.active })}
                            className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                              promo.active
                                ? 'bg-bistro-basil'
                                : 'bg-bistro-card border border-bistro-border'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 rounded-full transition-transform ${
                                promo.active
                                  ? 'translate-x-4 bg-white'
                                  : 'translate-x-0 bg-bistro-muted'
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => deletePromotion(promo.id)}
                            aria-label={`Delete ${promo.title}`}
                            className="w-7 h-7 rounded-full bg-bistro-card hover:bg-bistro-red-bg hover:text-bistro-red-text flex items-center justify-center text-bistro-muted transition-colors"
                          >
                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                              delete
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Dish Promos & Combo Offers Card */}
            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 sm:p-5 flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-editorial text-lg font-bold text-bistro-ink">
                    Dish Promos &amp; Combo Offers
                  </h2>
                  <p className="text-xs text-bistro-muted">
                    Attach % discounts or 1-tap upsell pairings to any dish.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    local_offer
                  </span>
                  <span>New Dish / Promo</span>
                </button>
              </div>

              {promoDishes.length === 0 ? (
                <p className="text-xs text-bistro-muted py-2">
                  No dish discounts or combos active yet. Click Edit on any dish to attach one.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {promoDishes.map((dish) => {
                    const curr = state.zones[dish.zoneId]?.currencySymbol || '₹';
                    const hasDisc = (dish.promoDiscountPercent ?? 0) > 0;
                    return (
                      <div
                        key={dish.id}
                        className="rounded-xl bg-bistro-sand border border-bistro-border p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-bistro-ink truncate">
                              {dish.name}
                            </span>
                            <span className="text-[10px] font-semibold text-bistro-muted">
                              · {state.zones[dish.zoneId]?.venueName || dish.zoneId}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {hasDisc && (
                              <span className="px-2 py-0.5 rounded bg-bistro-amber-bg text-bistro-saffron text-[11px] font-bold">
                                {dish.promoLabel || `${dish.promoDiscountPercent}% Off`}
                              </span>
                            )}
                            {dish.comboOffer && (
                              <span className="px-2 py-0.5 rounded bg-bistro-green-bg text-bistro-basil text-[11px] font-bold">
                                {dish.comboOffer.title} · {curr}
                                {dish.comboOffer.bundlePrice}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openEditModal(dish)}
                          className="px-3 py-1.5 rounded-full bg-bistro-card border border-bistro-border text-xs font-bold text-bistro-ink hover:bg-bistro-terracotta hover:text-white transition-colors shrink-0"
                        >
                          Edit Promo
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Prepaid Voucher Manager */}
            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 sm:p-5 flex flex-col gap-4">
              <h2 className="font-editorial text-lg font-bold text-bistro-ink">
                Prepaid Guest Vouchers
              </h2>

            <form onSubmit={handleCreateVoucher} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                placeholder="Code (e.g. BISTRO200)"
                value={newVoucherCode}
                onChange={(e) => setNewVoucherCode(e.target.value)}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs uppercase text-bistro-ink"
              />
              <input
                type="number"
                required
                min={1}
                placeholder="Value (₹)"
                value={newVoucherAmount}
                onChange={(e) => setNewVoucherAmount(Number(e.target.value))}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink"
              />
              <input
                type="text"
                placeholder="Offer title"
                value={newVoucherTitle}
                onChange={(e) => setNewVoucherTitle(e.target.value)}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink"
              />
              <input
                type="text"
                placeholder="Guest name"
                value={newVoucherBuyer}
                onChange={(e) => setNewVoucherBuyer(e.target.value)}
                className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink"
              />
              <button
                type="submit"
                className="sm:col-span-2 py-2.5 px-4 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold"
              >
                Create Prepaid Voucher
              </button>
              {voucherError && (
                <p className="sm:col-span-2 text-xs font-semibold text-bistro-red-text">
                  {voucherError}
                </p>
              )}
            </form>

            <div className="flex flex-col gap-2 border-t border-bistro-border pt-3">
              {state.vouchers.map((v) => (
                <div
                  key={v.code}
                  className="rounded-xl bg-bistro-sand border border-bistro-border p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-bistro-ink">{v.code}</span>
                      <span className="font-mono text-xs font-bold text-bistro-terracotta tabular-nums">
                        {v.currencySymbol}
                        {v.discountAmount}
                      </span>
                    </div>
                    <p className="text-xs text-bistro-muted truncate">
                      {v.buyerName} · {v.title}
                      {v.redeemedTable ? ` · Redeemed (${v.redeemedTable})` : ''}
                    </p>
                  </div>
                  {v.status === 'active' ? (
                    <button
                      type="button"
                      onClick={() => redeemVoucherAtCounter(v.code, 'Counter')}
                      className="px-3 py-1.5 rounded-full bg-bistro-card border border-bistro-border text-xs font-bold text-bistro-ink hover:bg-bistro-terracotta hover:text-white transition-colors shrink-0"
                    >
                      Verify &amp; Redeem
                    </button>
                  ) : (
                    <span className="px-2.5 py-1 rounded-md bg-bistro-green-bg text-bistro-basil text-xs font-bold shrink-0">
                      Redeemed
                    </span>
                  )}
                </div>
              ))}
            </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: LIVE MENU & FLOOR ANALYTICS */}
      {tab === 'stats' && (
        <section className="flex flex-col gap-4" aria-label="Live Menu Analytics">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4">
              <p className="text-xs text-bistro-muted font-semibold">Most Viewed</p>
              <p className="font-editorial text-lg font-bold text-bistro-ink mt-1">
                Sourdough Tartine
              </p>
              <p className="font-mono text-xs text-bistro-basil font-bold mt-0.5 tabular-nums">
                142 views
              </p>
            </div>

            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4">
              <p className="text-xs text-bistro-muted font-semibold">Peak Pager Hour</p>
              <p className="font-editorial text-lg font-bold text-bistro-ink mt-1 tabular-nums">
                10–11 AM
              </p>
              <p className="font-mono text-xs text-bistro-terracotta font-bold mt-0.5 tabular-nums">
                28 requests
              </p>
            </div>

            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4">
              <p className="text-xs text-bistro-muted font-semibold">Avg Staff Response</p>
              <p className="font-editorial text-lg font-bold text-bistro-ink mt-1 tabular-nums">
                {state.analytics.avgResponseSeconds} sec
              </p>
              <p className="font-mono text-xs text-bistro-basil font-bold mt-0.5 tabular-nums">
                {state.analytics.resolvedCount} pings resolved
              </p>
            </div>

            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4">
              <p className="text-xs text-bistro-muted font-semibold">Upsell Revenue Lift</p>
              <p className="font-editorial text-lg font-bold text-bistro-ink mt-1 tabular-nums">
                +₹{state.analytics.upsellLiftAmount.toLocaleString()}
              </p>
              <p className="font-mono text-xs text-bistro-basil font-bold mt-0.5 tabular-nums">
                {state.analytics.upsellAttachPercent}% combo attach
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Cart Abandoned Insight & Peak Hours Bar Chart */}
            <div className="lg:col-span-6 flex flex-col gap-4">
              <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-bistro-ink">Cart-Abandoned Insight</p>
                  <span className="font-mono text-xs font-bold text-bistro-saffron tabular-nums">
                    18% drop
                  </span>
                </div>
                <p className="text-xs text-bistro-muted">
                  Basque Cheesecake is often removed—suggest a coffee pairing chip to lift
                  conversion.
                </p>
              </div>

              <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3">
                <h3 className="font-editorial text-base font-bold text-bistro-ink">
                  Peak Table-Request Hours
                </h3>
                <div className="flex items-end gap-2.5 h-32 pt-2">
                  {state.analytics.peakHours.map((bar) => {
                    const heightPct = Math.round((bar.requests / maxPeak) * 100);
                    return (
                      <div key={bar.hour} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                        <span className="font-mono text-[10px] font-bold text-bistro-muted tabular-nums">
                          {bar.requests}
                        </span>
                        <div
                          className={`w-full rounded-t-lg transition-all ${
                            bar.requests === maxPeak ? 'bg-bistro-terracotta' : 'bg-bistro-sand border border-bistro-border'
                          }`}
                          style={{ height: `${Math.max(16, heightPct)}%` }}
                        />
                        <span className="font-mono text-[10px] text-bistro-muted">{bar.hour}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Top Voted Dishes Leaderboard */}
            <div className="lg:col-span-6 rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3">
              <h3 className="font-editorial text-base font-bold text-bistro-ink">
                Top-Voted Dishes (Live Diner Ratings)
              </h3>
              <div className="flex flex-col divide-y divide-bistro-border">
                {topVotedDishes.slice(0, 5).map((dish, i) => (
                  <div key={dish.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-xs font-bold text-bistro-muted w-4 tabular-nums">
                        {i + 1}.
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-bistro-ink truncate">
                          {dish.name}
                        </p>
                        <p className="text-xs text-bistro-muted tabular-nums">
                          {dish.orderedToday} ordered today · {dish.votesCount} votes
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs font-bold text-bistro-saffron shrink-0 tabular-nums">
                      {dish.rating.toFixed(1)} ★
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
      {/* Add / Edit Menu Item & Promo Builder Modal */}
      {builderOpen && (
        <MenuItemBuilderModal
          zones={allZones}
          schedules={state.schedules}
          tags={state.tags || []}
          initialZoneId={zoneFilter === 'all' ? allZones[0]?.id || 'dining' : zoneFilter}
          editingItem={editingItem}
          onClose={() => {
            setBuilderOpen(false);
            setEditingItem(null);
          }}
          onSave={handleSaveMenuItem}
          onDelete={deleteMenuItem}
          onQuickCreateTag={(label) => createTag({ label })}
        />
      )}
    </div>
  );
};
