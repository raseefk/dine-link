import React, { useEffect, useMemo, useState } from 'react';
import { useDineLink } from '../context/DineLinkContext';
import { DISH_TRANSLATIONS, TRANSLATIONS } from '../data/translations';
import { LanguageCode, MenuItem, ZoneId } from '../types';
import { evaluateDishVisibility, resolveActiveSchedule } from '../utils/schedule';
import { getTableLocationLabel } from '../utils/location';
import { DineLinkLogo, ResilientImage } from './ResilientImage';

const LANG_ORDER: LanguageCode[] = ['EN', 'HI', 'ML', 'AR', 'FR'];

export const DinerMenuView: React.FC = () => {
  const {
    state,
    activeZone,
    setActiveZone,
    activeTableId,
    setActiveTableId,
    language,
    setLanguage,
    cartByTable,
    addToCart,
    sendPing,
    voteDish,
    createVoucher,
    setActiveTab,
    isStaffAuthenticated,
  } = useDineLink();

  const [filter, setFilter] = useState<string>('all');
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);

  // Modals
  const [customizingDish, setCustomizingDish] = useState<MenuItem | null>(null);
  const [customizingAsCombo, setCustomizingAsCombo] = useState(false);
  const [selectedPortionId, setSelectedPortionId] = useState<string | null>(null);
  const [selectedGroupChoices, setSelectedGroupChoices] = useState<Record<string, string[]>>({});
  const [selectedMods, setSelectedMods] = useState<string[]>([]);
  const [customizerError, setCustomizerError] = useState<string | null>(null);
  const [attemptedConfirm, setAttemptedConfirm] = useState(false);
  const [reviewingDish, setReviewingDish] = useState<MenuItem | null>(null);
  const [reviewStars, setReviewStars] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [reviewAuthor, setReviewAuthor] = useState('');
  const [buyVoucherOpen, setBuyVoucherOpen] = useState(false);
  const [voucherBuyer, setVoucherBuyer] = useState('');
  const [voucherVal, setVoucherVal] = useState(250);
  const [issuedVoucherCode, setIssuedVoucherCode] = useState<string | null>(null);

  const [nowDate, setNowDate] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNowDate(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setBannerDismissed(false);
  }, [state.announcement.text, state.announcement.updatedAt]);

  const allZones = Object.values(state.zones);
  const zone = state.zones[activeZone] || allZones[0];
  const table = zone.tables.find((t) => t.id === activeTableId) || zone.tables[0];
  const t = TRANSLATIONS[language];
  const dishT = DISH_TRANSLATIONS[language];
  const scheduleInfo = resolveActiveSchedule(state, nowDate);
  const activeSchedule = scheduleInfo.activeSchedule;
  const scheduleDiscountPercent =
    scheduleInfo.mode !== 'disabled' && (activeSchedule?.discountPercent ?? 0) > 0
      ? activeSchedule?.discountPercent || 0
      : 0;

  const activeZonePromotions = useMemo(() => {
    return (state.promotions || []).filter((p) => {
      if (!p.active) return false;
      if (p.scope === 'zone') return p.zoneId === zone.id;
      return true;
    });
  }, [state.promotions, zone.id]);

  const getDishPromoInfo = (dish: MenuItem): { percent: number; label: string | null } => {
    let bestPct = dish.promoDiscountPercent ?? 0;
    let bestLabel: string | null =
      bestPct > 0 ? dish.promoLabel || `${bestPct}% Off` : null;

    // Schedule auto-discount
    if (scheduleDiscountPercent > 0 && activeSchedule) {
      const appliesBySchedule =
        activeSchedule.id === 'happy_hour'
          ? dish.categoryTags.includes('drinks') || dish.id === 'dish-iced-latte'
          : dish.scheduleId === activeSchedule.id || dish.scheduleId === 'all';
      if (appliesBySchedule && scheduleDiscountPercent > bestPct) {
        bestPct = scheduleDiscountPercent;
        bestLabel = `${activeSchedule.name} · ${scheduleDiscountPercent}% Off`;
      }
    }

    // Storewide / Zone / Tag percent_off promotions
    for (const promo of activeZonePromotions) {
      if (promo.promoType !== 'percent_off' || promo.discountValue <= 0) continue;
      const matchesScope =
        promo.scope === 'all' ||
        (promo.scope === 'zone' && promo.zoneId === zone.id) ||
        (promo.scope === 'tag' && Boolean(promo.tagId) && dish.categoryTags.includes(promo.tagId!));
      if (matchesScope && promo.discountValue > bestPct) {
        bestPct = promo.discountValue;
        bestLabel = promo.badgeText || `${promo.discountValue}% Off`;
      }
    }

    return { percent: bestPct, label: bestLabel };
  };

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const matchesZoneMenu = (dishZoneId: string) => {
    if (dishZoneId === zone.id) return true;
    const hasOwnDishes = state.menuItems.some((m) => m.zoneId === zone.id);
    if (hasOwnDishes) return false;
    if (zone.menuTemplate === 'all') return true;
    return dishZoneId === (zone.menuTemplate || 'dining');
  };

  const carryoverIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of state.menuItems) {
      if (!matchesZoneMenu(m.zoneId)) continue;
      const vis = evaluateDishVisibility(m, state, scheduleInfo);
      if (vis.visible && vis.isUntilSoldOutCarryover) {
        ids.add(m.id);
      }
    }
    return ids;
  }, [state, zone.id, zone.menuTemplate, scheduleInfo]);

  const zoneDishes = useMemo(() => {
    return state.menuItems.filter((m) => {
      if (!matchesZoneMenu(m.zoneId)) return false;
      return evaluateDishVisibility(m, state, scheduleInfo).visible;
    });
  }, [state, zone.id, zone.menuTemplate, scheduleInfo]);

  const availableDishes = useMemo(() => {
    return zoneDishes.filter((d) => {
      if (d.stockStatus === 'out_of_stock') return false;
      if (filter === 'all') return true;
      if (filter === 'offers')
        return Boolean(d.comboOffer) || getDishPromoInfo(d).percent > 0;
      if (filter === 'under_200') return d.price <= (zone.currencySymbol === '$' ? 12 : 200);
      return d.categoryTags.includes(filter);
    });
  }, [zoneDishes, filter, scheduleDiscountPercent, activeZonePromotions, zone.currencySymbol]);

  const outOfStockDishes = useMemo(
    () => zoneDishes.filter((d) => d.stockStatus === 'out_of_stock'),
    [zoneDishes]
  );

  const heroDish = availableDishes.find((d) => d.isGoldenPick) || availableDishes[0];
  const otherDishes = availableDishes.filter((d) => d.id !== heroDish?.id);

  const cartItems = cartByTable[table.id] || [];
  const tableOrders = state.orders.filter(
    (o) => o.tableId === table.id && o.paymentStatus !== 'paid'
  );
  const cartCount = cartItems.reduce((s, c) => s + c.qty, 0);
  const cartTotal = cartItems.reduce((s, c) => s + c.price * c.qty, 0);
  const existingOrderTotal = tableOrders.reduce((s, o) => s + o.totalAmount, 0);
  const displayCount = cartCount > 0 ? cartCount : tableOrders.reduce((s, o) => s + o.items.length, 0);
  const displayTotal = cartCount > 0 ? cartTotal : existingOrderTotal;

  const getLocalizedDish = (dish: MenuItem) => {
    const tr = dishT[dish.id];
    return {
      name: tr?.name || dish.name,
      description: tr?.description || dish.description,
    };
  };

  const getPortionEffectivePrice = (dish: MenuItem, rawPrice: number) => {
    const promo = getDishPromoInfo(dish);
    if (promo.percent > 0) {
      return Math.max(1, Math.round(rawPrice * (1 - promo.percent / 100)));
    }
    return rawPrice;
  };

  const getEffectivePrice = (dish: MenuItem) => {
    if (dish.portions && dish.portions.length > 0) {
      const def = dish.portions.find((p) => p.isDefault) || dish.portions[0];
      return getPortionEffectivePrice(dish, def.price);
    }
    return getPortionEffectivePrice(dish, dish.price);
  };

  const getDishBaseListPrice = (dish: MenuItem) => {
    if (dish.portions && dish.portions.length > 0) {
      const def = dish.portions.find((p) => p.isDefault) || dish.portions[0];
      return def.price;
    }
    return dish.price;
  };

  const openCustomizer = (dish: MenuItem, asCombo = false) => {
    setCustomizingDish(dish);
    setCustomizingAsCombo(Boolean(asCombo && dish.comboOffer));
    const defaultPortion =
      dish.portions && dish.portions.length > 0
        ? dish.portions.find((p) => p.isDefault) || dish.portions[0]
        : null;
    setSelectedPortionId(defaultPortion ? defaultPortion.id : null);
    setSelectedGroupChoices({});
    setSelectedMods([]);
    setCustomizerError(null);
    setAttemptedConfirm(false);
  };

  const getMissingRequiredGroups = (dish: MenuItem) => {
    return (dish.optionGroups || []).filter(
      (g) => g.required && g.choices.length > 0 && (selectedGroupChoices[g.id] || []).length === 0
    );
  };

  const toggleGroupChoice = (
    groupId: string,
    choiceId: string,
    multiSelect: boolean,
    required: boolean
  ) => {
    setCustomizerError(null);
    setSelectedGroupChoices((prev) => {
      const current = prev[groupId] || [];
      if (multiSelect) {
        const next = current.includes(choiceId)
          ? current.filter((id) => id !== choiceId)
          : [...current, choiceId];
        return { ...prev, [groupId]: next };
      }
      if (required && current.includes(choiceId)) {
        return prev;
      }
      return {
        ...prev,
        [groupId]: current.includes(choiceId) ? [] : [choiceId],
      };
    });
  };

  const computeCustomizerTotal = (dish: MenuItem) => {
    const portions = dish.portions || [];
    const activePortion =
      portions.find((p) => p.id === selectedPortionId) ||
      portions.find((p) => p.isDefault) ||
      portions[0] ||
      null;
    const basePrice =
      customizingAsCombo && dish.comboOffer
        ? dish.comboOffer.bundlePrice
        : activePortion
        ? getPortionEffectivePrice(dish, activePortion.price)
        : getEffectivePrice(dish);

    const groups = dish.optionGroups || [];
    let groupExtra = 0;
    for (const g of groups) {
      const pickedIds = selectedGroupChoices[g.id] || [];
      for (const cid of pickedIds) {
        const ch = g.choices.find((c) => c.id === cid);
        if (ch && ch.extraPrice > 0) {
          groupExtra += ch.extraPrice;
        }
      }
    }

    const legacyExtra =
      groups.length === 0
        ? selectedMods.reduce((acc, m) => {
            const match = m.match(/\+[₹$](\d+)/);
            return acc + (match ? Number(match[1]) : 0);
          }, 0)
        : 0;

    return basePrice + groupExtra + legacyExtra;
  };

  const handleCycleLanguage = () => {
    const idx = LANG_ORDER.indexOf(language);
    const next = LANG_ORDER[(idx + 1) % LANG_ORDER.length];
    setLanguage(next);
    showToast(`Menu language: ${TRANSLATIONS[next].nativeLabel}`);
  };

  const handleSwitchZone = (z: ZoneId) => {
    setFilter('all');
    setActiveZone(z);
  };

  const hasMandatoryOptions = (dish: MenuItem) =>
    Boolean(dish.optionGroups && dish.optionGroups.some((g) => g.required && g.choices.length > 0));

  const handleQuickAdd = (dish: MenuItem, isCombo = false) => {
    if (state.settings.dinerMode === 'browse_pager') {
      showToast(t.browseOnlyNotice);
      return;
    }
    const mustSelectRequired = hasMandatoryOptions(dish);

    if (isCombo && dish.comboOffer) {
      if (mustSelectRequired) {
        openCustomizer(dish, true);
        return;
      }
      addToCart(table.id, {
        menuItemId: dish.id,
        name: `${dish.name} + ${dish.comboOffer.addonName}`,
        price: dish.comboOffer.bundlePrice,
        isCombo: true,
        comboSavingsText: dish.comboOffer.subtitle,
      });
      showToast(`Added ${dish.name} Combo`);
      return;
    }

    const requiresChoice = (dish.portions && dish.portions.length > 1) || mustSelectRequired;
    if (requiresChoice) {
      openCustomizer(dish, false);
      return;
    }

    const basePrice = getEffectivePrice(dish);
    const singlePortion = dish.portions && dish.portions.length === 1 ? dish.portions[0] : null;
    addToCart(table.id, {
      menuItemId: dish.id,
      name: singlePortion ? `${dish.name} (${singlePortion.name})` : dish.name,
      price: basePrice,
    });
    showToast(`Added ${singlePortion ? `${dish.name} (${singlePortion.name})` : dish.name}`);
  };

  const handleConfirmCustomized = () => {
    if (!customizingDish) return;
    const missing = getMissingRequiredGroups(customizingDish);
    if (missing.length > 0) {
      setAttemptedConfirm(true);
      setCustomizerError(
        missing.length === 1
          ? `Please select a mandatory option for "${missing[0].name}" before adding to your order.`
          : `Please complete all mandatory selections (${missing.map((g) => g.name).join(', ')}) to continue.`
      );
      const firstEl = document.getElementById(`option-group-${missing[0].id}`);
      if (firstEl) {
        firstEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    const portions = customizingDish.portions || [];
    const activePortion =
      !customizingAsCombo && portions.length > 0
        ? portions.find((p) => p.id === selectedPortionId) ||
          portions.find((p) => p.isDefault) ||
          portions[0] ||
          null
        : null;

    const finalPrice = computeCustomizerTotal(customizingDish);
    const formattedMods: string[] = [];
    const groups = customizingDish.optionGroups || [];

    if (groups.length > 0) {
      for (const g of groups) {
        const pickedIds = selectedGroupChoices[g.id] || [];
        for (const cid of pickedIds) {
          const ch = g.choices.find((c) => c.id === cid);
          if (ch) {
            formattedMods.push(
              ch.extraPrice > 0
                ? `${g.name}: ${ch.label} (+${zone.currencySymbol}${ch.extraPrice})`
                : `${g.name}: ${ch.label}`
            );
          }
        }
      }
    } else {
      formattedMods.push(...selectedMods);
    }

    const isComboOrder = customizingAsCombo && Boolean(customizingDish.comboOffer);
    const displayName = isComboOrder && customizingDish.comboOffer
      ? `${customizingDish.name} + ${customizingDish.comboOffer.addonName}`
      : activePortion
      ? `${customizingDish.name} (${activePortion.name})`
      : customizingDish.name;

    addToCart(table.id, {
      menuItemId: customizingDish.id,
      name: displayName,
      price: finalPrice,
      modifiers: formattedMods.length > 0 ? formattedMods : undefined,
      isCombo: isComboOrder || undefined,
      comboSavingsText: isComboOrder ? customizingDish.comboOffer?.subtitle : undefined,
    });
    showToast(`Added ${displayName}`);
    setCustomizingDish(null);
    setCustomizingAsCombo(false);
    setSelectedPortionId(null);
    setSelectedGroupChoices({});
    setSelectedMods([]);
    setCustomizerError(null);
    setAttemptedConfirm(false);
  };

  const handlePagerTap = async (label: string) => {
    const locLabel = getTableLocationLabel(zone, table);
    await sendPing(
      zone.id,
      table.id,
      label,
      table.roomNumber
        ? `Room ${table.roomNumber} • ${locLabel}`
        : locLabel,
      'normal'
    );
    showToast(`${label} requested for ${table.name}`);
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingDish) return;
    await voteDish(reviewingDish.id, reviewStars, reviewAuthor, reviewText);
    showToast(`Thank you for rating ${reviewingDish.name}!`);
    setReviewingDish(null);
    setReviewText('');
    setReviewAuthor('');
    setReviewStars(5);
  };

  const handleBuyVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    const randomCode = `${activeZone === 'dining' ? 'NOOK' : 'PALMA'}${Math.floor(100 + Math.random() * 899)}`;
    const res = await createVoucher({
      code: randomCode,
      title: `${zone.venueName} Prepaid Credit`,
      discountAmount: voucherVal,
      currencySymbol: zone.currencySymbol,
      buyerName: voucherBuyer || 'Table Guest',
    });
    if (res.ok) {
      setIssuedVoucherCode(randomCode);
      showToast(`Voucher ${randomCode} issued!`);
    }
  };

  const isPoolsideStyle = zone.menuTemplate === 'cabana';
  const baseFilterChips: { id: string; label: string; icon?: string; iconClass?: string }[] =
    !isPoolsideStyle
      ? [
          { id: 'all', label: t.allCravings },
          { id: 'signature', label: t.mostOrdered },
          { id: 'veg', label: t.pureVeg, icon: 'eco', iconClass: 'text-bistro-basil' },
          { id: 'sweet', label: t.sweetFix },
          { id: 'under_200', label: t.underPrice },
          { id: 'offers', label: t.offersCombos },
        ]
      : [
          { id: 'all', label: t.allPoolside },
          { id: 'drinks', label: t.chilledDrinks },
          { id: 'bites', label: t.lightBites },
          { id: 'vegan', label: t.vegan, icon: 'eco', iconClass: 'text-bistro-basil' },
          { id: 'offers', label: t.offersCombos },
        ];

  const baseIds = new Set(baseFilterChips.map((c) => c.id));
  const customTagChips = (state.tags || [])
    .filter((tg) => !baseIds.has(tg.id))
    .map((tg) => ({
      id: tg.id,
      label: tg.label,
      icon: tg.icon,
      iconClass:
        tg.colorTone === 'basil'
          ? 'text-bistro-basil'
          : tg.colorTone === 'saffron'
          ? 'text-bistro-saffron'
          : 'text-bistro-terracotta',
    }));

  const filterChips = [...baseFilterChips, ...customTagChips];

  return (
    <div dir={t.dir} className="max-w-7xl mx-auto px-4 sm:px-6 py-5 pb-32 lg:pb-10">
      {/* Location Bar: Locked to scanned table for guests; interactive preview switcher for staff */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-bistro-border">
        {isStaffAuthenticated ? (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-bistro-muted">Staff Preview Table:</span>
            <div className="inline-flex flex-wrap items-center p-1 rounded-full bg-bistro-sand border border-bistro-border">
              {allZones.map((z) => (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => handleSwitchZone(z.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    zone.id === z.id
                      ? 'bg-bistro-terracotta text-white'
                      : 'text-bistro-muted hover:text-bistro-ink'
                  }`}
                >
                  {z.venueName}
                </button>
              ))}
            </div>

            <label className="sr-only" htmlFor="diner-table-select">
              Select Table or Cabana
            </label>
            <select
              id="diner-table-select"
              value={table.id}
              onChange={(e) => setActiveTableId(e.target.value)}
              className="rounded-full border border-bistro-border bg-bistro-card px-3 py-1.5 text-xs font-semibold text-bistro-ink focus:border-bistro-terracotta focus:ring-bistro-terracotta"
            >
              {zone.tables.map((tb) => (
                <option key={tb.id} value={tb.id}>
                  {tb.name} · {getTableLocationLabel(zone, tb)}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-ink">
              <span className="material-symbols-outlined text-[15px] text-bistro-terracotta" aria-hidden="true">
                table_restaurant
              </span>
              <span>{zone.venueName}</span>
              <span className="text-bistro-muted" aria-hidden="true">·</span>
              <span className="text-bistro-terracotta">{table.name}</span>
            </span>
            <span className="text-xs text-bistro-muted">
              {getTableLocationLabel(zone, table)}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setBuyVoucherOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-border/60 transition-colors whitespace-nowrap shrink-0"
          >
            <span className="material-symbols-outlined text-[15px] text-bistro-terracotta" aria-hidden="true">
              confirmation_number
            </span>
            <span>Prepaid Vouchers</span>
          </button>
          {state.settings.autoTranslate && (
            <button
              type="button"
              onClick={handleCycleLanguage}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-bistro-card border border-bistro-border text-xs font-bold text-bistro-ink hover:bg-bistro-sand transition-colors whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[15px] text-bistro-terracotta" aria-hidden="true">
                translate
              </span>
              <span>{language}</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Announcement Banner */}
      {state.announcement.active && !bannerDismissed && state.announcement.text && (
        <div className="mb-5 rounded-2xl bg-bistro-amber-bg/70 border border-bistro-saffron/30 px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="material-symbols-outlined text-[18px] text-bistro-saffron shrink-0" aria-hidden="true">
              campaign
            </span>
            <p className="text-xs sm:text-sm font-semibold text-bistro-ink truncate">
              {state.announcement.text}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dismiss announcement"
            className="w-7 h-7 rounded-full hover:bg-bistro-sand flex items-center justify-center text-bistro-muted shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>
      )}

      {/* Main Responsive Grid: Menu Content (Left 8 cols) + Sticky Desktop Pager & Order Dock (Right 4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 flex flex-col gap-5">
          {/* Venue Header Card matching Stitch design */}
          <section className="rounded-2xl bg-bistro-card border border-bistro-border p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <DineLinkLogo className="h-6" />
              <div className="flex items-center gap-1.5 text-xs text-bistro-muted font-medium">
                <span className="material-symbols-outlined text-[14px] text-bistro-terracotta" aria-hidden="true">
                  {isPoolsideStyle ? 'beach_access' : 'verified_user'}
                </span>
                <span>Verified Table QR · {table.code}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="font-editorial text-3xl sm:text-4xl font-bold tracking-tight text-bistro-ink">
                  {zone.venueName}
                </h1>
                <p className="text-xs sm:text-sm font-medium text-bistro-muted mt-0.5">
                  {table.name} · {getTableLocationLabel(zone, table)} ·{' '}
                  {isPoolsideStyle ? zone.subHeaderSuffix : scheduleInfo.displayLabel}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-semibold text-bistro-basil">
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  bolt
                </span>
                <span>{isPoolsideStyle ? zone.openStatus : t.liveMenu}</span>
              </div>
            </div>

            {state.settings.dinerMode === 'browse_pager' && (
              <div className="rounded-xl bg-bistro-sand border border-bistro-border px-3.5 py-2.5 flex items-center gap-2 text-xs font-medium text-bistro-ink">
                <span className="material-symbols-outlined text-[16px] text-bistro-terracotta" aria-hidden="true">
                  room_service
                </span>
                <span>{t.browseOnlyNotice}</span>
              </div>
            )}

            {/* Craving / Poolside Filter Chips */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1" aria-label="Menu filters">
              {filterChips.map((chip) => {
                const active = filter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setFilter(chip.id)}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-bistro-terracotta text-white'
                        : 'bg-bistro-sand/60 border border-bistro-border text-bistro-ink hover:bg-bistro-sand'
                    }`}
                  >
                    {chip.icon && (
                      <span
                        className={`material-symbols-outlined text-[14px] ${
                          active ? 'text-white' : chip.iconClass || ''
                        }`}
                        aria-hidden="true"
                      >
                        {chip.icon}
                      </span>
                    )}
                    <span>{chip.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Active Venue Promotions Strip */}
          {activeZonePromotions.length > 0 && (
            <section className="flex gap-3 overflow-x-auto pb-1" aria-label="Active Promotions">
              {activeZonePromotions.map((promo) => (
                <button
                  key={promo.id}
                  type="button"
                  onClick={() => {
                    if (promo.scope === 'tag' && promo.tagId) {
                      setFilter(promo.tagId);
                    } else {
                      setFilter('offers');
                    }
                  }}
                  className="shrink-0 text-left rounded-2xl bg-bistro-card border border-bistro-terracotta/30 hover:border-bistro-terracotta px-4 py-3 flex items-center gap-3 transition-colors max-w-xs sm:max-w-sm"
                >
                  <span className="w-9 h-9 rounded-full bg-bistro-terracotta/10 text-bistro-terracotta flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      local_offer
                    </span>
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-bistro-terracotta text-white text-[10px] font-bold shrink-0">
                        {promo.badgeText}
                      </span>
                      <p className="text-xs font-bold text-bistro-ink truncate">{promo.title}</p>
                    </div>
                    <p className="text-[11px] text-bistro-muted truncate mt-0.5">{promo.subtitle}</p>
                  </div>
                </button>
              ))}
            </section>
          )}

          {/* 1. Golden Pick / Hero Spotlight */}
          {heroDish && (
            <section aria-label="Featured Dish">
              <div className="flex items-center justify-between mb-2 px-1">
                <span className="text-xs font-bold tracking-wider text-bistro-terracotta uppercase">
                  {isPoolsideStyle ? t.poolsideFavorite : t.chefsSignature}
                </span>
                <button
                  type="button"
                  onClick={() => setReviewingDish(heroDish)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-bistro-saffron hover:underline"
                >
                  <span
                    className="material-symbols-outlined text-[15px]"
                    style={{ fontVariationSettings: "'FILL' 1" }}
                    aria-hidden="true"
                  >
                    star
                  </span>
                  <span className="tabular-nums">
                    {heroDish.rating.toFixed(1)} ({heroDish.orderedToday} {t.orderedToday})
                  </span>
                </button>
              </div>

              <article className="rounded-2xl bg-bistro-card border border-bistro-border overflow-hidden">
                <div className="relative h-56 sm:h-64 w-full bg-bistro-sand">
                  <ResilientImage
                    src={heroDish.imageUrl}
                    alt={heroDish.name}
                    fallbackLabel={heroDish.name}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/45 to-transparent pointer-events-none" />
                  <div className="absolute top-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-bistro-basil text-white text-xs font-semibold">
                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                      eco
                    </span>
                    <span>{heroDish.badgeLabel}</span>
                  </div>
                  {heroDish.stockStatus === 'low_stock' && (
                    <div className="absolute top-3 right-3 px-2.5 py-1 rounded-md bg-bistro-amber-bg text-bistro-saffron text-xs font-bold">
                      {heroDish.scarcityLabel || 'Only 3 left'}
                    </div>
                  )}
                  {getDishPromoInfo(heroDish).percent > 0 && (
                    <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-md bg-bistro-terracotta text-white text-xs font-bold">
                      {getDishPromoInfo(heroDish).label}
                    </div>
                  )}
                </div>

                <div className="p-4 sm:p-5 flex flex-col gap-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="font-editorial text-xl sm:text-2xl font-bold text-bistro-ink">
                        {getLocalizedDish(heroDish).name}
                      </h2>
                      <p className="text-sm text-bistro-muted mt-1 text-pretty">
                        {getLocalizedDish(heroDish).description}
                      </p>
                      {heroDish.portions && heroDish.portions.length > 0 && (
                        <p className="text-xs text-bistro-muted mt-1.5 font-medium">
                          Portions: {heroDish.portions.map((p) => p.name).join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col items-end shrink-0">
                      <span className="font-mono text-lg font-bold text-bistro-ink tabular-nums">
                        {heroDish.portions && heroDish.portions.length > 1 ? 'From ' : ''}
                        {zone.currencySymbol}
                        {heroDish.portions && heroDish.portions.length > 1
                          ? Math.min(
                              ...heroDish.portions.map((p) =>
                                getPortionEffectivePrice(heroDish, p.price)
                              )
                            )
                          : getEffectivePrice(heroDish)}
                      </span>
                      {getEffectivePrice(heroDish) < getDishBaseListPrice(heroDish) && (
                        <span className="font-mono text-xs text-bistro-muted line-through tabular-nums">
                          {zone.currencySymbol}
                          {getDishBaseListPrice(heroDish)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* High-Margin Combo Anchor */}
                  {heroDish.comboOffer && (
                    <div className="rounded-xl bg-bistro-sand border border-bistro-border p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="material-symbols-outlined text-[20px] text-bistro-terracotta shrink-0" aria-hidden="true">
                          {heroDish.comboOffer.icon}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-bistro-ink truncate">
                            {heroDish.comboOffer.title}
                          </p>
                          <p className="text-xs text-bistro-basil font-medium">
                            {heroDish.comboOffer.subtitle}
                          </p>
                        </div>
                      </div>
                      {state.settings.dinerMode === 'self_order' && (
                        <button
                          type="button"
                          onClick={() => handleQuickAdd(heroDish, true)}
                          className="px-3.5 py-1.5 rounded-full bg-bistro-card border border-bistro-terracotta text-bistro-terracotta text-xs font-bold hover:bg-bistro-terracotta hover:text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          {t.pairCombo}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    {state.settings.dinerMode === 'self_order' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleQuickAdd(heroDish, false)}
                          className="flex-1 py-2.5 px-4 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 min-h-[44px]"
                        >
                          <span>
                            {heroDish.portions && heroDish.portions.length > 1
                              ? 'Choose Portion'
                              : hasMandatoryOptions(heroDish)
                              ? 'Choose Options'
                              : activeZone === 'cabana'
                              ? `${t.deliverTo} ${table.name}`
                              : t.addToOrder}
                          </span>
                          <span className="font-mono tabular-nums">
                            · {zone.currencySymbol}
                            {heroDish.portions && heroDish.portions.length > 1
                              ? `${Math.min(
                                  ...heroDish.portions.map((p) =>
                                    getPortionEffectivePrice(heroDish, p.price)
                                  )
                                )}+`
                              : getEffectivePrice(heroDish)}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openCustomizer(heroDish)}
                          className="py-2.5 px-4 rounded-full bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-ink hover:bg-bistro-border/60 transition-colors min-h-[44px]"
                        >
                          {t.customizeAdd}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handlePagerTap(`Order ${heroDish.name}`)}
                        className="w-full py-2.5 px-4 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-sm font-semibold transition-colors min-h-[44px]"
                      >
                        Call {zone.id === 'cabana' ? 'Attendant' : 'Waiter'} to Order ·{' '}
                        {zone.currencySymbol}
                        {getEffectivePrice(heroDish)}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            </section>
          )}

          {/* 2. Scarcity & Sensory Picks */}
          <section className="flex flex-col gap-3" aria-label="Fresh picks">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-editorial text-xl font-bold text-bistro-ink">
                {activeZone === 'cabana' ? t.chilledRefreshers : t.freshFromBar}
              </h2>
              {scheduleDiscountPercent > 0 && activeSchedule && (
                <span className="text-xs font-bold text-bistro-terracotta">
                  {activeSchedule.name}: {scheduleDiscountPercent}% Off
                </span>
              )}
            </div>

            {otherDishes.length === 0 && !heroDish && (
              <div className="rounded-2xl bg-bistro-card border border-bistro-border p-6 text-center">
                <p className="text-sm font-semibold text-bistro-ink">
                  No dishes match this craving filter right now.
                </p>
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="mt-2 px-4 py-2 rounded-full bg-bistro-sand text-xs font-bold text-bistro-ink"
                >
                  Show All Dishes
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {otherDishes.map((dish) => {
                const loc = getLocalizedDish(dish);
                const promoInfo = getDishPromoInfo(dish);
                const effPrice = getEffectivePrice(dish);
                const baseListPrice = getDishBaseListPrice(dish);
                const isDiscounted = effPrice < baseListPrice;
                const hasMultiplePortions = Boolean(dish.portions && dish.portions.length > 1);
                const minPortionEffPrice = hasMultiplePortions
                  ? Math.min(...dish.portions!.map((p) => getPortionEffectivePrice(dish, p.price)))
                  : effPrice;
                const hasCustomOptions =
                  Boolean(dish.portions && dish.portions.length > 0) ||
                  Boolean(dish.optionGroups && dish.optionGroups.length > 0) ||
                  dish.modifiers.length > 0;
                return (
                  <article
                    key={dish.id}
                    className="rounded-2xl bg-bistro-card border border-bistro-border p-3.5 flex flex-col gap-2.5"
                  >
                    <div className="flex items-start gap-3.5">
                      <ResilientImage
                        src={dish.imageUrl}
                        alt={dish.name}
                        fallbackLabel={dish.name}
                        className="w-24 h-24 rounded-xl object-cover shrink-0 bg-bistro-sand"
                      />
                      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          {promoInfo.percent > 0 ? (
                            <span className="px-2 py-0.5 rounded-md bg-bistro-terracotta text-white text-xs font-bold truncate">
                              {promoInfo.label}
                            </span>
                          ) : carryoverIds.has(dish.id) ? (
                            <span className="px-2 py-0.5 rounded-md bg-bistro-amber-bg text-bistro-saffron text-xs font-bold truncate">
                              Available until sold out
                            </span>
                          ) : dish.stockStatus === 'low_stock' ? (
                            <span className="px-2 py-0.5 rounded-md bg-bistro-amber-bg text-bistro-saffron text-xs font-bold truncate">
                              {dish.scarcityLabel || 'Only 3 left'}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md bg-bistro-green-bg text-bistro-basil text-xs font-semibold truncate">
                              {dish.badgeLabel}
                            </span>
                          )}
                          <div className="flex items-baseline gap-1 shrink-0">
                            {isDiscounted && !hasMultiplePortions && (
                              <span className="font-mono text-[11px] text-bistro-muted line-through tabular-nums">
                                {zone.currencySymbol}
                                {baseListPrice}
                              </span>
                            )}
                            <span className="font-mono text-sm font-bold text-bistro-ink tabular-nums">
                              {zone.currencySymbol}
                              {minPortionEffPrice}
                              {hasMultiplePortions ? '+' : ''}
                            </span>
                          </div>
                        </div>

                        <h3 className="font-editorial text-base font-bold text-bistro-ink leading-snug">
                          {loc.name}
                        </h3>
                        <p className="text-xs text-bistro-muted line-clamp-2">{loc.description}</p>
                        {dish.portions && dish.portions.length > 0 && (
                          <p className="text-[11px] text-bistro-muted font-medium truncate">
                            {dish.portions.map((p) => p.name).join(' · ')}
                          </p>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1 mt-auto">
                          <button
                            type="button"
                            onClick={() => setReviewingDish(dish)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-bistro-saffron hover:underline"
                          >
                            <span
                              className="material-symbols-outlined text-[14px]"
                              style={{ fontVariationSettings: "'FILL' 1" }}
                              aria-hidden="true"
                            >
                              star
                            </span>
                            <span className="tabular-nums">
                              {dish.rating.toFixed(1)} · {dish.votesCount}
                            </span>
                          </button>

                          {state.settings.dinerMode === 'self_order' ? (
                            <div className="flex items-center gap-1.5">
                              {hasCustomOptions && (
                                <button
                                  type="button"
                                  onClick={() => openCustomizer(dish)}
                                  aria-label={`Customize ${dish.name}`}
                                  className="w-8 h-8 rounded-full bg-bistro-sand border border-bistro-border flex items-center justify-center text-bistro-ink hover:bg-bistro-border/60"
                                >
                                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                                    tune
                                  </span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleQuickAdd(dish, false)}
                                className="px-3.5 py-1.5 rounded-full bg-bistro-terracotta text-white text-xs font-semibold hover:bg-bistro-terracotta-dark transition-colors whitespace-nowrap"
                              >
                                {hasMultiplePortions
                                  ? `Choose · ${zone.currencySymbol}${minPortionEffPrice}+`
                                  : hasMandatoryOptions(dish)
                                  ? `Choose · ${zone.currencySymbol}${effPrice}`
                                  : `Add +${zone.currencySymbol}${effPrice}`}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handlePagerTap(`Inquire: ${dish.name}`)}
                              className="px-3 py-1.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink"
                            >
                              Ask Staff
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Inline Combo Pairing Chip for non-hero dishes */}
                    {dish.comboOffer && (
                      <div className="rounded-xl bg-bistro-sand border border-bistro-border px-2.5 py-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="material-symbols-outlined text-[16px] text-bistro-terracotta shrink-0"
                            aria-hidden="true"
                          >
                            {dish.comboOffer.icon}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-bistro-ink truncate">
                              {dish.comboOffer.title}
                            </p>
                            <p className="text-[11px] font-semibold text-bistro-basil truncate">
                              {dish.comboOffer.subtitle}
                            </p>
                          </div>
                        </div>
                        {state.settings.dinerMode === 'self_order' && (
                          <button
                            type="button"
                            onClick={() => handleQuickAdd(dish, true)}
                            className="px-2.5 py-1 rounded-full bg-bistro-card border border-bistro-terracotta text-bistro-terracotta text-[11px] font-bold hover:bg-bistro-terracotta hover:text-white transition-colors whitespace-nowrap shrink-0"
                          >
                            {t.pairCombo} · {zone.currencySymbol}
                            {dish.comboOffer.bundlePrice}
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          {/* 3. Soft 86'd Section */}
          {outOfStockDishes.length > 0 && (
            <section className="flex flex-col gap-2" aria-label="Sold out dishes">
              {outOfStockDishes.map((dish) => (
                <div
                  key={dish.id}
                  className="rounded-2xl bg-bistro-sand border border-bistro-border p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ResilientImage
                      src={dish.imageUrl}
                      alt={dish.name}
                      className="w-12 h-12 rounded-lg object-cover grayscale opacity-60 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-bistro-ink truncate">
                        {getLocalizedDish(dish).name}
                      </p>
                      <p className="text-xs text-bistro-muted truncate">{dish.restockNote}</p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-md bg-bistro-red-bg text-bistro-red-text text-xs font-semibold shrink-0">
                    {t.soldOut86}
                  </span>
                </div>
              ))}
            </section>
          )}

          {/* Cabana Room Charge Card OR Post-Bill Google Review Nudge */}
          {activeZone === 'cabana' && table.roomNumber && (
            <section className="rounded-2xl bg-bistro-sand border border-bistro-border p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs sm:text-sm font-bold text-bistro-ink">
                  Bill to Room {table.roomNumber} or Pay by Card
                </p>
                <p className="text-xs text-bistro-muted">
                  No wallet needed by the pool—tap Request Bill anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('bill')}
                className="px-3.5 py-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-bold text-bistro-terracotta hover:bg-bistro-terracotta hover:text-white transition-colors shrink-0"
              >
                Room Charge
              </button>
            </section>
          )}

          {state.settings.googleReviewNudge && (
            <section className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="material-symbols-outlined text-[20px] text-bistro-saffron"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                  aria-hidden="true"
                >
                  star
                </span>
                <h2 className="font-editorial text-base font-bold text-bistro-ink">
                  {t.lovingExperience}
                </h2>
              </div>
              <p className="text-xs text-bistro-muted">{t.tapGoogleReview}</p>
              <button
                type="button"
                onClick={() => {
                  setReviewSubmitted(true);
                  showToast(`Thank you for supporting ${zone.venueName}! ★`);
                }}
                className="mt-1 w-full py-2.5 px-4 rounded-full bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-ink hover:bg-bistro-border/60 transition-colors"
              >
                {reviewSubmitted
                  ? `Thank you for supporting ${zone.venueName}! ★`
                  : t.leaveGoogleReview}
              </button>
            </section>
          )}
        </div>

        {/* Desktop Sticky Right Rail: Live Table Service Pager & Order Summary */}
        <aside className="hidden lg:flex lg:col-span-4 flex-col gap-4 sticky top-24">
          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-editorial text-lg font-bold text-bistro-ink">
                  {table.name} Service Dock
                </h2>
                <p className="text-xs text-bistro-muted">
                  Custom zone buttons · Avg reply {state.analytics.avgResponseSeconds}s
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-bistro-terracotta">
                {table.code}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {zone.pagerButtons.map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => handlePagerTap(btn.label)}
                  className="py-3 px-3 rounded-xl bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-ink inline-flex items-center justify-center gap-1.5 hover:bg-bistro-border/50 transition-colors"
                >
                  <span
                    className={`material-symbols-outlined text-[18px] ${
                      btn.colorTone === 'basil'
                        ? 'text-bistro-basil'
                        : btn.colorTone === 'saffron'
                        ? 'text-bistro-saffron'
                        : 'text-bistro-terracotta'
                    }`}
                    aria-hidden="true"
                  >
                    {btn.icon}
                  </span>
                  <span className="truncate">{btn.label}</span>
                </button>
              ))}
            </div>

            <div className="border-t border-bistro-border pt-3 flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-semibold text-bistro-muted">
                <span>
                  {cartCount > 0
                    ? `Draft Cart (${cartCount} items)`
                    : `Active Table Tab (${tableOrders.length} tickets)`}
                </span>
                <span className="font-mono text-sm font-bold text-bistro-ink tabular-nums">
                  {zone.currencySymbol}
                  {displayTotal}
                </span>
              </div>

              {cartItems.length > 0 && (
                <ul className="flex flex-col gap-1.5 max-h-40 overflow-y-auto py-1">
                  {cartItems.map((c) => (
                    <li
                      key={c.key}
                      className="flex items-center justify-between text-xs text-bistro-ink gap-2"
                    >
                      <span className="truncate">
                        {c.qty}x {c.name}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {zone.currencySymbol}
                        {c.price * c.qty}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('bill')}
                className="w-full py-3 px-4 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors mt-1"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  shopping_bag
                </span>
                <span className="font-mono tabular-nums">
                  {state.settings.dinerMode === 'browse_pager'
                    ? `${t.requestBill} · ${zone.currencySymbol}${displayTotal}`
                    : `${t.orderLabel} (${displayCount}) · ${zone.currencySymbol}${displayTotal}`}
                </span>
              </button>
            </div>

            {toastMsg && (
              <p className="text-center text-xs font-semibold text-bistro-basil bg-bistro-green-bg rounded-xl py-2 px-3">
                {toastMsg}
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* Mobile Floating One-Tap Service Pager & Order Bar */}
      <nav
        aria-label="Table service and cart"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 p-3 bg-bistro-cream/95 backdrop-blur-md border-t border-bistro-border"
      >
        <div className="max-w-[430px] mx-auto">
          <div className="flex items-center gap-2">
            {zone.pagerButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => handlePagerTap(btn.label)}
                className="flex-1 min-h-[44px] py-2 px-2 rounded-full bg-bistro-card border border-bistro-border text-xs font-semibold text-bistro-ink inline-flex items-center justify-center gap-1 hover:bg-bistro-sand transition-colors"
              >
                <span
                  className={`material-symbols-outlined text-[16px] ${
                    btn.colorTone === 'basil'
                      ? 'text-bistro-basil'
                      : btn.colorTone === 'saffron'
                      ? 'text-bistro-saffron'
                      : 'text-bistro-terracotta'
                  }`}
                  aria-hidden="true"
                >
                  {btn.icon}
                </span>
                <span className="truncate">{btn.label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setActiveTab('bill')}
              className="flex-[1.6] min-h-[44px] py-2 px-3 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                shopping_bag
              </span>
              <span className="font-mono tabular-nums">
                {state.settings.dinerMode === 'browse_pager'
                  ? t.requestBill
                  : `${t.orderLabel} (${displayCount}) · ${zone.currencySymbol}${displayTotal}`}
              </span>
            </button>
          </div>
          {toastMsg && (
            <p className="text-center text-xs font-semibold text-bistro-basil mt-1.5">{toastMsg}</p>
          )}
        </div>
      </nav>

      {/* Customize Dish (Portions & Option Groups) Modal */}
      {customizingDish && (() => {
        const missingRequiredGroups = getMissingRequiredGroups(customizingDish);
        const canAddToOrder = missingRequiredGroups.length === 0;
        const computedTotal = computeCustomizerTotal(customizingDish);
        return (
          <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
            <div className="w-full max-w-md max-h-[88vh] rounded-2xl bg-bistro-card border border-bistro-border flex flex-col overflow-hidden">
              <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-bistro-border shrink-0">
                <div>
                  <h3 className="font-editorial text-lg font-bold text-bistro-ink">
                    {customizingAsCombo && customizingDish.comboOffer
                      ? `Customize ${customizingDish.name} Combo`
                      : `Customize ${customizingDish.name}`}
                  </h3>
                  <p className="text-xs text-bistro-muted">
                    {missingRequiredGroups.length > 0
                      ? `${missingRequiredGroups.length} mandatory ${
                          missingRequiredGroups.length === 1 ? 'choice' : 'choices'
                        } required before adding to order`
                      : customizingDish.portions && customizingDish.portions.length > 0 && !customizingAsCombo
                      ? 'Choose portion size and customize to taste'
                      : 'Select dietary preferences or add-ons'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCustomizingDish(null);
                    setCustomizingAsCombo(false);
                    setCustomizerError(null);
                    setAttemptedConfirm(false);
                  }}
                  className="w-8 h-8 rounded-full bg-bistro-sand flex items-center justify-center text-bistro-ink shrink-0"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>

              <div className="p-5 overflow-y-auto flex flex-col gap-5">
                {/* 1. Portion Sizes (hidden when ordering fixed-price combo) */}
                {!customizingAsCombo &&
                  customizingDish.portions &&
                  customizingDish.portions.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-bistro-ink">
                          Portion Size
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-bistro-basil">
                          <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                            check_circle
                          </span>
                          Required · Selected
                        </span>
                      </div>
                      <div className="flex flex-col gap-2">
                        {customizingDish.portions.map((portion) => {
                          const isSelected = selectedPortionId === portion.id;
                          const effPortionPrice = getPortionEffectivePrice(
                            customizingDish,
                            portion.price
                          );
                          const isDisc = effPortionPrice < portion.price;
                          return (
                            <button
                              key={portion.id}
                              type="button"
                              onClick={() => {
                                setSelectedPortionId(portion.id);
                                setCustomizerError(null);
                              }}
                              className={`flex items-center justify-between p-3 rounded-xl border text-left transition-colors ${
                                isSelected
                                  ? 'bg-bistro-amber-bg/60 border-bistro-terracotta'
                                  : 'bg-bistro-cream border-bistro-border hover:bg-bistro-sand'
                              }`}
                            >
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                    isSelected
                                      ? 'border-bistro-terracotta'
                                      : 'border-bistro-muted/50'
                                  }`}
                                >
                                  {isSelected && (
                                    <span className="w-2 h-2 rounded-full bg-bistro-terracotta" />
                                  )}
                                </span>
                                <span className="text-sm font-semibold text-bistro-ink">
                                  {portion.name}
                                </span>
                              </div>
                              <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                                {isDisc && (
                                  <span className="text-[11px] text-bistro-muted line-through">
                                    {zone.currencySymbol}
                                    {portion.price}
                                  </span>
                                )}
                                <span className="text-sm font-bold text-bistro-ink">
                                  {zone.currencySymbol}
                                  {effPortionPrice}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {/* 2. Structured Customization Option Groups */}
                {customizingDish.optionGroups && customizingDish.optionGroups.length > 0 && (
                  <div className="flex flex-col gap-4">
                    {customizingDish.optionGroups.map((group) => {
                      const picked = selectedGroupChoices[group.id] || [];
                      const isMulti = Boolean(group.multiSelect);
                      const isMissing = group.required && group.choices.length > 0 && picked.length === 0;
                      const isFulfilled = group.required && picked.length > 0;
                      return (
                        <div
                          key={group.id}
                          id={`option-group-${group.id}`}
                          className={`flex flex-col gap-2 rounded-2xl transition-colors ${
                            isMissing && attemptedConfirm
                              ? 'p-3 -mx-3 bg-bistro-red-bg/50 border border-bistro-red-text/40'
                              : isMissing
                              ? 'p-3 -mx-3 bg-bistro-amber-bg/35 border border-bistro-terracotta/30'
                              : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-bistro-ink">
                              {group.name}
                            </span>
                            {isMissing ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-bistro-red-bg text-bistro-red-text text-[11px] font-bold">
                                <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                                  priority_high
                                </span>
                                Required · {isMulti ? 'Pick at least 1' : 'Pick 1'}
                              </span>
                            ) : isFulfilled ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-bistro-basil">
                                <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                                  check_circle
                                </span>
                                Selected
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-bistro-muted">
                                Optional · {isMulti ? 'Select any' : 'Choose 1'}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-col gap-1.5">
                            {group.choices.map((choice) => {
                              const checked = picked.includes(choice.id);
                              return (
                                <button
                                  key={choice.id}
                                  type="button"
                                  onClick={() =>
                                    toggleGroupChoice(group.id, choice.id, isMulti, group.required)
                                  }
                                  className={`flex items-center justify-between p-3 rounded-xl border text-left transition-colors ${
                                    checked
                                      ? 'bg-bistro-sand border-bistro-terracotta'
                                      : 'bg-bistro-cream border-bistro-border hover:bg-bistro-sand/60'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {isMulti ? (
                                      <span
                                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                          checked
                                            ? 'bg-bistro-terracotta border-bistro-terracotta text-white'
                                            : 'border-bistro-muted/50 bg-bistro-card'
                                        }`}
                                      >
                                        {checked && (
                                          <span className="material-symbols-outlined text-[12px]">
                                            check
                                          </span>
                                        )}
                                      </span>
                                    ) : (
                                      <span
                                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                          checked
                                            ? 'border-bistro-terracotta'
                                            : 'border-bistro-muted/50'
                                        }`}
                                      >
                                        {checked && (
                                          <span className="w-2 h-2 rounded-full bg-bistro-terracotta" />
                                        )}
                                      </span>
                                    )}
                                    <span className="text-xs sm:text-sm font-semibold text-bistro-ink truncate">
                                      {choice.label}
                                    </span>
                                  </div>
                                  <span className="font-mono text-xs font-semibold text-bistro-muted tabular-nums shrink-0">
                                    {choice.extraPrice > 0
                                      ? `+${zone.currencySymbol}${choice.extraPrice}`
                                      : 'Included'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 3. Legacy Flat Modifiers Fallback */}
                {(!customizingDish.optionGroups || customizingDish.optionGroups.length === 0) &&
                  customizingDish.modifiers.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-bistro-ink">
                        Preferences &amp; Add-ons
                      </span>
                      {customizingDish.modifiers.map((mod) => {
                        const checked = selectedMods.includes(mod);
                        return (
                          <label
                            key={mod}
                            className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer ${
                              checked
                                ? 'bg-bistro-sand border-bistro-terracotta'
                                : 'bg-bistro-cream border-bistro-border'
                            }`}
                          >
                            <span className="text-xs sm:text-sm font-semibold text-bistro-ink">
                              {mod}
                            </span>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedMods((prev) =>
                                  prev.includes(mod)
                                    ? prev.filter((x) => x !== mod)
                                    : [...prev, mod]
                                )
                              }
                              className="rounded text-bistro-terracotta focus:ring-bistro-terracotta"
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}

                {(!customizingDish.portions || customizingDish.portions.length === 0) &&
                  (!customizingDish.optionGroups || customizingDish.optionGroups.length === 0) &&
                  customizingDish.modifiers.length === 0 && (
                    <p className="text-xs text-bistro-muted text-center py-3">
                      No extra customization options configured for this dish.
                    </p>
                  )}

                {customizerError && (
                  <p
                    role="alert"
                    className="text-xs font-semibold text-bistro-red-text bg-bistro-red-bg border border-bistro-red-text/20 rounded-xl px-3 py-2 flex items-center gap-2"
                  >
                    <span className="material-symbols-outlined text-[16px] shrink-0" aria-hidden="true">
                      error
                    </span>
                    <span>{customizerError}</span>
                  </p>
                )}
              </div>

              <div className="px-5 py-4 border-t border-bistro-border bg-bistro-card shrink-0">
                <button
                  type="button"
                  aria-disabled={!canAddToOrder}
                  onClick={handleConfirmCustomized}
                  className={`w-full py-3 px-4 rounded-full text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                    canAddToOrder
                      ? 'bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white'
                      : 'bg-bistro-sand border border-bistro-border text-bistro-muted hover:bg-bistro-border/50'
                  }`}
                >
                  {!canAddToOrder && (
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      lock
                    </span>
                  )}
                  <span className="truncate">
                    {canAddToOrder
                      ? customizingAsCombo
                        ? 'Add Combo to Order'
                        : 'Add to Order'
                      : missingRequiredGroups.length === 1
                      ? `Select ${missingRequiredGroups[0].name} (Required)`
                      : `Select ${missingRequiredGroups.length} Required Options`}
                  </span>
                  <span className="font-mono tabular-nums shrink-0">
                    · {zone.currencySymbol}
                    {computedTotal}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Dish Vote & Micro-Review Modal */}
      {reviewingDish && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReview}
            className="w-full max-w-md rounded-2xl bg-bistro-card border border-bistro-border p-5 flex flex-col gap-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-editorial text-lg font-bold text-bistro-ink">
                  Rate {reviewingDish.name}
                </h3>
                <p className="text-xs text-bistro-muted">
                  Current: {reviewingDish.rating.toFixed(1)} ★ ({reviewingDish.votesCount} votes)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewingDish(null)}
                className="w-8 h-8 rounded-full bg-bistro-sand flex items-center justify-center text-bistro-ink"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            {reviewingDish.reviews.length > 0 && (
              <div className="rounded-xl bg-bistro-sand border border-bistro-border p-3 flex flex-col gap-2 max-h-32 overflow-y-auto">
                {reviewingDish.reviews.map((rev) => (
                  <div key={rev.id} className="text-xs">
                    <span className="font-bold text-bistro-ink">{rev.author}</span> ·{' '}
                    <span className="text-bistro-saffron font-semibold">{rev.rating} ★</span>
                    <p className="text-bistro-muted mt-0.5">{rev.comment}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setReviewStars(star)}
                  className="p-1.5 rounded-lg bg-bistro-sand"
                  aria-label={`Rate ${star} stars`}
                >
                  <span
                    className={`material-symbols-outlined text-[22px] ${
                      star <= reviewStars ? 'text-bistro-saffron' : 'text-bistro-border'
                    }`}
                    style={{ fontVariationSettings: `'FILL' ${star <= reviewStars ? 1 : 0}` }}
                  >
                    star
                  </span>
                </button>
              ))}
            </div>

            <input
              type="text"
              placeholder="Your first name (optional)"
              value={reviewAuthor}
              onChange={(e) => setReviewAuthor(e.target.value)}
              className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:ring-bistro-terracotta"
            />
            <textarea
              rows={2}
              placeholder="Quick tasting note for fellow diners..."
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:ring-bistro-terracotta"
            />

            <button
              type="submit"
              className="w-full py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold"
            >
              Submit Dish Vote &amp; Review
            </button>
          </form>
        </div>
      )}

      {/* Buy Prepaid Voucher Modal */}
      {buyVoucherOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <form
            onSubmit={handleBuyVoucher}
            className="w-full max-w-md rounded-2xl bg-bistro-card border border-bistro-border p-5 flex flex-col gap-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-editorial text-lg font-bold text-bistro-ink">
                  Prepaid Dining Vouchers
                </h3>
                <p className="text-xs text-bistro-muted">
                  Buy online or apply a gift code on your table bill
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBuyVoucherOpen(false);
                  setIssuedVoucherCode(null);
                }}
                className="w-8 h-8 rounded-full bg-bistro-sand flex items-center justify-center text-bistro-ink"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            {issuedVoucherCode ? (
              <div className="rounded-xl bg-bistro-green-bg border border-bistro-border p-4 text-center flex flex-col gap-2">
                <p className="text-xs font-semibold text-bistro-basil">
                  Prepaid Voucher Ready!
                </p>
                <p className="font-mono text-2xl font-bold text-bistro-ink tracking-wider">
                  {issuedVoucherCode}
                </p>
                <p className="text-xs text-bistro-muted">
                  Use this code on the Service &amp; Bill screen or at the counter.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {(activeZone === 'dining' ? [100, 250, 500] : [5, 15, 25]).map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setVoucherVal(amt)}
                      className={`py-2.5 rounded-xl font-mono text-sm font-bold border ${
                        voucherVal === amt
                          ? 'bg-bistro-terracotta text-white border-bistro-terracotta'
                          : 'bg-bistro-sand text-bistro-ink border-bistro-border'
                      }`}
                    >
                      {zone.currencySymbol}
                      {amt}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  placeholder="Guest / Recipient Name"
                  value={voucherBuyer}
                  onChange={(e) => setVoucherBuyer(e.target.value)}
                  className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink"
                />

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold"
                >
                  Issue Prepaid Voucher ({zone.currencySymbol}
                  {voucherVal})
                </button>
              </>
            )}
          </form>
        </div>
      )}
    </div>
  );
};
