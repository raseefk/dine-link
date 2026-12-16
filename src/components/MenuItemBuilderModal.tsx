import React, { useMemo, useState } from 'react';
import { MenuItemPayload } from '../context/DineLinkContext';
import {
  CustomizationGroup,
  MenuItem,
  MenuSchedule,
  MenuTag,
  PortionOption,
  StockStatus,
  ZoneConfig,
  ZoneId,
} from '../types';

interface MenuItemBuilderModalProps {
  zones: ZoneConfig[];
  schedules: MenuSchedule[];
  tags: MenuTag[];
  initialZoneId: ZoneId;
  editingItem?: MenuItem | null;
  onClose: () => void;
  onSave: (
    payload: MenuItemPayload,
    editingId?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onDelete?: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onQuickCreateTag?: (label: string) => Promise<{ ok: boolean; tag?: MenuTag; error?: string }>;
}

const PHOTO_PRESETS = [
  {
    label: 'Artisan Plate',
    url: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=900&auto=format&fit=crop&q=80',
  },
  {
    label: 'Warm Bowl',
    url: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=900&auto=format&fit=crop&q=80',
  },
  {
    label: 'Bakery & Toast',
    url: 'https://images.unsplash.com/photo-1525351484163-7529414344d8?w=900&auto=format&fit=crop&q=80',
  },
  {
    label: 'Craft Coffee',
    url: 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?w=900&auto=format&fit=crop&q=80',
  },
  {
    label: 'Chilled Drink',
    url: 'https://images.unsplash.com/photo-1514362545857-3bc16c4c7d1b?w=900&auto=format&fit=crop&q=80',
  },
  {
    label: 'Sweet Dessert',
    url: 'https://images.unsplash.com/photo-1565958011703-44f9829ba187?w=900&auto=format&fit=crop&q=80',
  },
];

const COMBO_ICONS = [
  { id: 'local_cafe', label: 'Coffee' },
  { id: 'local_bar', label: 'Cocktail' },
  { id: 'bakery_dining', label: 'Bakery' },
  { id: 'icecream', label: 'Dessert' },
  { id: 'restaurant', label: 'Meal' },
  { id: 'local_pizza', label: 'Bites' },
];

const DISCOUNT_PRESETS = [0, 10, 15, 20, 25, 30];

const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const MenuItemBuilderModal: React.FC<MenuItemBuilderModalProps> = ({
  zones,
  schedules,
  tags,
  initialZoneId,
  editingItem,
  onClose,
  onSave,
  onDelete,
  onQuickCreateTag,
}) => {
  const defaultZoneId =
    editingItem?.zoneId ||
    (zones.some((z) => z.id === initialZoneId) ? initialZoneId : zones[0]?.id || 'dining');

  const [name, setName] = useState(editingItem?.name || '');
  const [zoneId, setZoneId] = useState<ZoneId>(defaultZoneId);
  const [price, setPrice] = useState<number>(editingItem?.price || 240);
  const [description, setDescription] = useState(editingItem?.description || '');
  const [scheduleId, setScheduleId] = useState<string>(editingItem?.scheduleId || 'all');
  const [quickTagLabel, setQuickTagLabel] = useState('');
  const [quickTagError, setQuickTagError] = useState<string | null>(null);
  const [badgeLabel, setBadgeLabel] = useState(editingItem?.badgeLabel || 'Chef Special');
  const [stockStatus, setStockStatus] = useState<StockStatus>(
    editingItem?.stockStatus || 'in_stock'
  );
  const [scarcityLabel, setScarcityLabel] = useState(editingItem?.scarcityLabel || 'Only 4 left');
  const [isGoldenPick, setIsGoldenPick] = useState(Boolean(editingItem?.isGoldenPick));
  const [categoryTags, setCategoryTags] = useState<string[]>(
    editingItem?.categoryTags?.length ? editingItem.categoryTags : ['signature', 'veg']
  );
  const [imageUrl, setImageUrl] = useState(editingItem?.imageUrl || PHOTO_PRESETS[0].url);

  // Portion Sizes & Variable Quantity Pricing
  const [portions, setPortions] = useState<PortionOption[]>(editingItem?.portions || []);

  // Structured Customization Option Groups (Add-ons, Spice, Dips, Cooking Style)
  const [optionGroups, setOptionGroups] = useState<CustomizationGroup[]>(
    editingItem?.optionGroups || []
  );

  // Dish-level discount promo
  const [promoDiscountPercent, setPromoDiscountPercent] = useState<number>(
    editingItem?.promoDiscountPercent || 0
  );
  const [promoLabel, setPromoLabel] = useState(editingItem?.promoLabel || '');

  // Combo / Upsell pairing offer
  const [hasCombo, setHasCombo] = useState(Boolean(editingItem?.comboOffer));
  const [comboAddonName, setComboAddonName] = useState(
    editingItem?.comboOffer?.addonName || 'Iced Oat Latte'
  );
  const [comboAddonPrice, setComboAddonPrice] = useState<number>(
    editingItem?.comboOffer?.addonPrice || 180
  );
  const [comboBundlePrice, setComboBundlePrice] = useState<number>(
    editingItem?.comboOffer?.bundlePrice || Math.max(1, (editingItem?.price || 240) + 90)
  );
  const [comboIcon, setComboIcon] = useState(editingItem?.comboOffer?.icon || 'local_cafe');

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedZone = zones.find((z) => z.id === zoneId) || zones[0];
  const currency = selectedZone?.currencySymbol || '₹';

  const effectiveBasePrice = useMemo(() => {
    if (portions.length > 0) {
      const def = portions.find((p) => p.isDefault) || portions[0];
      return def?.price || price;
    }
    return price;
  }, [portions, price]);

  const discountedPrice = useMemo(() => {
    if (promoDiscountPercent <= 0) return effectiveBasePrice;
    return Math.max(1, Math.round(effectiveBasePrice * (1 - promoDiscountPercent / 100)));
  }, [effectiveBasePrice, promoDiscountPercent]);

  const comboPreview = useMemo(() => {
    const regularTotal = effectiveBasePrice + comboAddonPrice;
    const savings = Math.max(0, regularTotal - comboBundlePrice);
    const addonDelta = Math.max(0, comboBundlePrice - effectiveBasePrice);
    return {
      title: `Pair with ${comboAddonName || 'Drink'}`,
      subtitle:
        savings > 0
          ? `Add for +${currency}${addonDelta} · Save ${currency}${savings}`
          : `Special combo · ${currency}${comboBundlePrice}`,
      savings,
    };
  }, [effectiveBasePrice, comboAddonName, comboAddonPrice, comboBundlePrice, currency]);

  /* ---------------- PORTION SIZE HANDLERS ---------------- */
  const applyPortionPreset = (preset: 'qhf' | 'hf' | 'sml') => {
    const base = Math.max(20, Number(price) || 240);
    const estCost = (p: number) => Math.max(1, Math.round(p * 0.31));

    if (preset === 'qhf') {
      const qPrice = Math.max(1, Math.round(base * 0.55));
      const hPrice = base;
      const fPrice = Math.round(base * 1.85);
      setPortions([
        { id: uid('por'), name: 'Quarter', price: qPrice, cost: estCost(qPrice), isDefault: true },
        { id: uid('por'), name: 'Half', price: hPrice, cost: estCost(hPrice), isDefault: false },
        { id: uid('por'), name: 'Full', price: fPrice, cost: estCost(fPrice), isDefault: false },
      ]);
    } else if (preset === 'hf') {
      const hPrice = base;
      const fPrice = Math.round(base * 1.8);
      setPortions([
        { id: uid('por'), name: 'Half', price: hPrice, cost: estCost(hPrice), isDefault: true },
        { id: uid('por'), name: 'Full', price: fPrice, cost: estCost(fPrice), isDefault: false },
      ]);
    } else {
      const sPrice = Math.max(1, Math.round(base * 0.75));
      const mPrice = base;
      const lPrice = Math.round(base * 1.35);
      setPortions([
        { id: uid('por'), name: 'Small', price: sPrice, cost: estCost(sPrice), isDefault: false },
        { id: uid('por'), name: 'Medium', price: mPrice, cost: estCost(mPrice), isDefault: true },
        { id: uid('por'), name: 'Large', price: lPrice, cost: estCost(lPrice), isDefault: false },
      ]);
    }
  };

  const addCustomPortion = () => {
    const base = Math.max(10, Number(price) || 200);
    setPortions((prev) => [
      ...prev,
      {
        id: uid('por'),
        name: prev.length === 0 ? 'Regular' : `Portion ${prev.length + 1}`,
        price: base,
        cost: Math.round(base * 0.31),
        isDefault: prev.length === 0,
      },
    ]);
  };

  const updatePortion = (id: string, patch: Partial<PortionOption>) => {
    setPortions((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const setDefaultPortion = (id: string) => {
    setPortions((prev) => prev.map((p) => ({ ...p, isDefault: p.id === id })));
  };

  const removePortion = (id: string) => {
    setPortions((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (next.length > 0 && !next.some((p) => p.isDefault)) {
        next[0] = { ...next[0], isDefault: true };
      }
      return next;
    });
  };

  /* ---------------- CUSTOMIZATION OPTION GROUP HANDLERS ---------------- */
  const addEmptyOptionGroup = () => {
    setOptionGroups((prev) => [
      ...prev,
      {
        id: uid('grp'),
        name: `Option Group ${prev.length + 1}`,
        required: false,
        multiSelect: false,
        choices: [
          { id: uid('ch'), label: 'Choice 1', extraPrice: 0 },
          { id: uid('ch'), label: 'Choice 2', extraPrice: 0 },
        ],
      },
    ]);
  };

  const addCustomizationPreset = (preset: 'spice' | 'addons' | 'dips' | 'cooking') => {
    const isDollar = currency.trim() === '$';
    if (preset === 'spice') {
      setOptionGroups((prev) => [
        ...prev,
        {
          id: uid('grp'),
          name: 'Spice Level',
          required: true,
          multiSelect: false,
          choices: [
            { id: uid('ch'), label: 'Mild', extraPrice: 0 },
            { id: uid('ch'), label: 'Medium', extraPrice: 0 },
            { id: uid('ch'), label: 'Spicy', extraPrice: 0 },
          ],
        },
      ]);
    } else if (preset === 'addons') {
      setOptionGroups((prev) => [
        ...prev,
        {
          id: uid('grp'),
          name: 'Add-ons (Cheese / Extras)',
          required: false,
          multiSelect: true,
          choices: [
            { id: uid('ch'), label: 'Extra Cheese', extraPrice: isDollar ? 2 : 40 },
            { id: uid('ch'), label: 'Garlic Butter', extraPrice: isDollar ? 1 : 30 },
            { id: uid('ch'), label: 'Roasted Jalapenos', extraPrice: isDollar ? 1 : 25 },
          ],
        },
      ]);
    } else if (preset === 'dips') {
      setOptionGroups((prev) => [
        ...prev,
        {
          id: uid('grp'),
          name: 'Dips & Sauces',
          required: false,
          multiSelect: true,
          choices: [
            { id: uid('ch'), label: 'Garlic Mayo', extraPrice: isDollar ? 1 : 25 },
            { id: uid('ch'), label: 'Mint Chutney', extraPrice: isDollar ? 1 : 20 },
            { id: uid('ch'), label: 'Peri-Peri Dip', extraPrice: isDollar ? 2 : 35 },
          ],
        },
      ]);
    } else {
      setOptionGroups((prev) => [
        ...prev,
        {
          id: uid('grp'),
          name: 'Cooking Style',
          required: false,
          multiSelect: false,
          choices: [
            { id: uid('ch'), label: 'Regular', extraPrice: 0 },
            { id: uid('ch'), label: 'Less Oil', extraPrice: 0 },
            { id: uid('ch'), label: 'Extra Crispy', extraPrice: 0 },
          ],
        },
      ]);
    }
  };

  const updateGroup = (groupId: string, patch: Partial<CustomizationGroup>) => {
    setOptionGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, ...patch } : g)));
  };

  const removeGroup = (groupId: string) => {
    setOptionGroups((prev) => prev.filter((g) => g.id !== groupId));
  };

  const addChoiceToGroup = (groupId: string) => {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              choices: [
                ...g.choices,
                { id: uid('ch'), label: '', extraPrice: 0 },
              ],
            }
          : g
      )
    );
  };

  const updateChoice = (
    groupId: string,
    choiceId: string,
    patch: { label?: string; extraPrice?: number }
  ) => {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              choices: g.choices.map((c) => (c.id === choiceId ? { ...c, ...patch } : c)),
            }
          : g
      )
    );
  };

  const removeChoice = (groupId: string, choiceId: string) => {
    setOptionGroups((prev) =>
      prev.map((g) =>
        g.id === groupId ? { ...g, choices: g.choices.filter((c) => c.id !== choiceId) } : g
      )
    );
  };

  /* ---------------- TAGS & SUBMIT ---------------- */
  const toggleTag = (tag: string) => {
    setCategoryTags((prev) =>
      prev.includes(tag)
        ? prev.length > 1
          ? prev.filter((t) => t !== tag)
          : prev
        : [...prev, tag]
    );
  };

  const handleQuickAddTag = async () => {
    if (!onQuickCreateTag || !quickTagLabel.trim()) return;
    setQuickTagError(null);
    const res = await onQuickCreateTag(quickTagLabel.trim());
    if (!res.ok) {
      setQuickTagError(res.error || 'Could not create tag');
      return;
    }
    if (res.tag) {
      setCategoryTags((prev) => (prev.includes(res.tag!.id) ? prev : [...prev, res.tag!.id]));
    }
    setQuickTagLabel('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Please enter a dish name.');
      return;
    }

    const validPortions = portions.filter((p) => p.name.trim() && p.price > 0);
    if (validPortions.length === 0 && (!price || price <= 0)) {
      setError('Please enter a valid price or configure portion sizes.');
      return;
    }

    const validGroups = optionGroups
      .map((g) => ({
        ...g,
        name: g.name.trim(),
        choices: g.choices
          .filter((c) => c.label.trim())
          .map((c) => ({
            ...c,
            label: c.label.trim(),
            extraPrice: Math.max(0, Number(c.extraPrice) || 0),
          })),
      }))
      .filter((g) => g.name && g.choices.length > 0);

    setSaving(true);
    const payload: MenuItemPayload = {
      zoneId,
      name: name.trim(),
      description: description.trim() || 'Freshly prepared to order.',
      price: effectiveBasePrice,
      imageUrl: imageUrl.trim() || PHOTO_PRESETS[0].url,
      categoryTags,
      badgeLabel: badgeLabel.trim() || 'Chef Special',
      scarcityLabel: scarcityLabel.trim() || 'Only 4 left',
      stockStatus,
      isGoldenPick,
      scheduleId,
      modifiers: editingItem?.modifiers || [],
      portions: validPortions,
      optionGroups: validGroups,
      promoDiscountPercent: Math.max(
        0,
        Math.min(80, Math.round(Number(promoDiscountPercent) || 0))
      ),
      promoLabel:
        promoDiscountPercent > 0 ? promoLabel.trim() || `${promoDiscountPercent}% Off` : '',
      comboOffer:
        hasCombo && comboAddonName.trim()
          ? {
              title: comboPreview.title,
              subtitle: comboPreview.subtitle,
              addonName: comboAddonName.trim(),
              addonPrice: Math.max(0, Number(comboAddonPrice) || 0),
              bundlePrice: Math.max(1, Number(comboBundlePrice) || effectiveBasePrice),
              icon: comboIcon,
            }
          : null,
    };

    const res = await onSave(payload, editingItem?.id);
    setSaving(false);
    if (!res.ok) {
      setError(res.error || 'Could not save menu item');
      return;
    }
    onClose();
  };

  const handleDelete = async () => {
    if (!editingItem || !onDelete) return;
    setSaving(true);
    const res = await onDelete(editingItem.id);
    setSaving(false);
    if (!res.ok) {
      setError(res.error || 'Could not delete dish');
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="menu-builder-title"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-bistro-cream border border-bistro-border shadow-xl my-auto max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 bg-bistro-card border-b border-bistro-border flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2
              id="menu-builder-title"
              className="font-editorial text-xl font-bold text-bistro-ink"
            >
              {editingItem ? 'Edit Dish, Portions & Promos' : 'Add Menu Item'}
            </h2>
            <p className="text-xs text-bistro-muted">
              Set portion pricing, spice &amp; add-on option groups, schedules, and promos—syncs
              live in &lt;1s.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-full bg-bistro-sand hover:bg-bistro-border/70 flex items-center justify-center text-bistro-ink shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto flex flex-col gap-5">
          {error && (
            <div className="rounded-xl bg-bistro-red-bg border border-bistro-red-text/30 px-3.5 py-2.5 text-xs font-semibold text-bistro-red-text">
              {error}
            </div>
          )}

          {/* SECTION 1: DISH BASICS & SCHEDULE */}
          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-bistro-terracotta">
              1. Dish Details, Zone &amp; Schedule
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-xs font-semibold text-bistro-ink">Dish Name *</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. Charcoal Alfahm or Truffle Flatbread"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-bistro-ink">Venue Zone</span>
                <select
                  value={zoneId}
                  onChange={(e) => setZoneId(e.target.value)}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs sm:text-sm font-semibold text-bistro-ink"
                >
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.venueName} ({z.currencySymbol})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-bistro-ink">
                  {portions.length > 0
                    ? `Default Portion Price (${currency})`
                    : `Base Price (${currency}) *`}
                </span>
                <input
                  type="number"
                  required={portions.length === 0}
                  disabled={portions.length > 0}
                  min={1}
                  step="1"
                  value={effectiveBasePrice}
                  onChange={(e) => setPrice(Math.max(1, Number(e.target.value)))}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-sm font-bold text-bistro-ink disabled:opacity-70 tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-bistro-ink">Time-of-Day Menu</span>
                <select
                  value={scheduleId}
                  onChange={(e) => setScheduleId(e.target.value)}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs sm:text-sm font-semibold text-bistro-ink"
                >
                  <option value="all">All Day (Always visible)</option>
                  {schedules.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.timeWindow})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-bistro-ink">Stock Status</span>
                <select
                  value={stockStatus}
                  onChange={(e) => setStockStatus(e.target.value as StockStatus)}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs sm:text-sm font-semibold text-bistro-ink"
                >
                  <option value="in_stock">In Stock</option>
                  <option value="low_stock">Low Stock (Scarcity Badge)</option>
                  <option value="out_of_stock">86&apos;d / Sold Out</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-xs font-semibold text-bistro-ink">Description</span>
                <textarea
                  rows={2}
                  placeholder="Appetizing 1-line description highlighting ingredients or prep..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs sm:text-sm text-bistro-ink"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-bistro-ink">Highlight Badge</span>
                <input
                  type="text"
                  placeholder="e.g. Pure Veg, Bestseller, Spicy"
                  value={badgeLabel}
                  onChange={(e) => setBadgeLabel(e.target.value)}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-bistro-ink">
                  Low-Stock Scarcity Text
                </span>
                <input
                  type="text"
                  placeholder="e.g. Only 3 slices left"
                  value={scarcityLabel}
                  onChange={(e) => setScarcityLabel(e.target.value)}
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink"
                />
              </label>
            </div>

            {/* Filter Tags */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-bistro-ink">
                Menu Filter Tags (where diners find it)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => {
                  const active = categoryTags.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag.id)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-bistro-terracotta border-bistro-terracotta text-white'
                          : 'bg-bistro-sand border-bistro-border text-bistro-ink hover:bg-bistro-border/60'
                      }`}
                    >
                      {tag.icon && (
                        <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                          {tag.icon}
                        </span>
                      )}
                      <span>{tag.label}</span>
                    </button>
                  );
                })}
              </div>
              {onQuickCreateTag && (
                <div className="flex items-center gap-2 pt-0.5">
                  <input
                    type="text"
                    value={quickTagLabel}
                    onChange={(e) => setQuickTagLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleQuickAddTag();
                      }
                    }}
                    placeholder="Create custom tag (e.g. Keto, Grill, Kids Meal)..."
                    className="flex-1 rounded-xl border border-bistro-border bg-bistro-cream px-3 py-1.5 text-xs text-bistro-ink"
                  />
                  <button
                    type="button"
                    onClick={handleQuickAddTag}
                    className="px-3 py-1.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-ink hover:bg-bistro-terracotta hover:text-white transition-colors shrink-0"
                  >
                    + Add Tag
                  </button>
                </div>
              )}
              {quickTagError && (
                <p className="text-xs font-semibold text-bistro-red-text">{quickTagError}</p>
              )}
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-bistro-ink cursor-pointer">
              <input
                type="checkbox"
                checked={isGoldenPick}
                onChange={(e) => setIsGoldenPick(e.target.checked)}
                className="rounded text-bistro-terracotta focus:ring-bistro-terracotta"
              />
              <span>Feature as Hero Spotlight dish for this zone</span>
            </label>

            {/* Photo URL + Quick Presets */}
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-bistro-ink">Dish Photo URL</span>
                <input
                  type="url"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://..."
                  className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink"
                />
              </label>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {PHOTO_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setImageUrl(preset.url)}
                    className={`shrink-0 flex items-center gap-1.5 pr-2.5 pl-1 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                      imageUrl === preset.url
                        ? 'bg-bistro-terracotta/10 border-bistro-terracotta text-bistro-terracotta'
                        : 'bg-bistro-sand border-bistro-border text-bistro-muted hover:text-bistro-ink'
                    }`}
                  >
                    <img
                      src={preset.url}
                      alt={preset.label}
                      className="w-6 h-6 rounded-full object-cover"
                    />
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* SECTION 2: PORTION SIZES & VARIABLE QUANTITY PRICING */}
          <div className="rounded-2xl bg-[#FFFDF5] border border-amber-300/80 p-4 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="material-symbols-outlined text-[20px] text-amber-600"
                  aria-hidden="true"
                >
                  layers
                </span>
                <h3 className="text-sm font-bold text-bistro-ink">
                  Portion Sizes &amp; Variable Quantity Pricing
                </h3>
              </div>
              <span className="text-xs text-bistro-muted">e.g. Quarter, Half, Full</span>
            </div>

            {/* Quick Portion Presets */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-bistro-muted">Quick Presets:</span>
              <button
                type="button"
                onClick={() => applyPortionPreset('qhf')}
                className="px-3 py-1 rounded-lg bg-white border border-amber-400/70 text-xs font-bold text-amber-900 hover:bg-amber-50 transition-colors"
              >
                + Quarter / Half / Full
              </button>
              <button
                type="button"
                onClick={() => applyPortionPreset('hf')}
                className="px-3 py-1 rounded-lg bg-white border border-amber-400/70 text-xs font-bold text-amber-900 hover:bg-amber-50 transition-colors"
              >
                + Half / Full
              </button>
              <button
                type="button"
                onClick={() => applyPortionPreset('sml')}
                className="px-3 py-1 rounded-lg bg-white border border-amber-400/70 text-xs font-bold text-amber-900 hover:bg-amber-50 transition-colors"
              >
                + Small / Med / Large
              </button>
            </div>

            {portions.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-bistro-muted max-w-sm">
                  Currently using single flat price. Does this dish have portions (e.g. Alfahm
                  Quarter, Half, Full)?
                </p>
                <button
                  type="button"
                  onClick={() => applyPortionPreset('qhf')}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-bistro-ink text-xs font-bold transition-colors whitespace-nowrap"
                >
                  + Enable Portion Sizes
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-12 gap-2 px-2 text-[10px] font-bold uppercase tracking-wider text-bistro-muted">
                  <span className="col-span-5">Portion Name</span>
                  <span className="col-span-3 text-right">Selling Price ({currency})</span>
                  <span className="col-span-2 text-right">Cost ({currency})</span>
                  <span className="col-span-2 text-right">Actions</span>
                </div>

                {portions.map((por) => (
                  <div
                    key={por.id}
                    className="grid grid-cols-12 gap-2 items-center rounded-xl bg-white border border-amber-200 p-2"
                  >
                    <input
                      type="text"
                      value={por.name}
                      placeholder="e.g. Quarter"
                      onChange={(e) => updatePortion(por.id, { name: e.target.value })}
                      className="col-span-5 rounded-lg border border-bistro-border bg-bistro-cream/60 px-2.5 py-1.5 text-xs font-semibold text-bistro-ink"
                    />
                    <input
                      type="number"
                      min={1}
                      value={por.price}
                      onChange={(e) =>
                        updatePortion(por.id, { price: Math.max(1, Number(e.target.value)) })
                      }
                      className="col-span-3 rounded-lg border border-bistro-border bg-bistro-cream/60 px-2.5 py-1.5 font-mono text-xs font-bold text-right text-bistro-ink tabular-nums"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="0"
                      value={por.cost ?? ''}
                      onChange={(e) =>
                        updatePortion(por.id, {
                          cost: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                        })
                      }
                      className="col-span-2 rounded-lg border border-bistro-border bg-bistro-cream/60 px-2 py-1.5 font-mono text-xs text-right text-bistro-muted tabular-nums"
                    />
                    <div className="col-span-2 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setDefaultPortion(por.id)}
                        title={por.isDefault ? 'Default portion' : 'Set as default portion'}
                        aria-label={`Set ${por.name} as default`}
                        className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                          por.isDefault
                            ? 'bg-amber-500 text-bistro-ink'
                            : 'bg-bistro-sand text-bistro-muted hover:text-amber-700'
                        }`}
                      >
                        <span
                          className="material-symbols-outlined text-[15px]"
                          style={{ fontVariationSettings: "'FILL' 1" }}
                          aria-hidden="true"
                        >
                          star
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removePortion(por.id)}
                        aria-label={`Remove ${por.name}`}
                        className="w-7 h-7 rounded-lg hover:bg-bistro-red-bg text-bistro-muted hover:text-bistro-red-text flex items-center justify-center transition-colors"
                      >
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          delete
                        </span>
                      </button>
                    </div>
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={addCustomPortion}
                    className="text-xs font-bold text-amber-900 hover:underline inline-flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      add
                    </span>
                    <span>Add Custom Portion</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortions([])}
                    className="text-xs font-medium text-bistro-muted hover:text-bistro-red-text transition-colors"
                  >
                    Reset to Flat Single Price
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* SECTION 3: CUSTOMIZATION OPTIONS (ADD-ONS, SPICE, DIPS) */}
          <div className="rounded-2xl bg-[#FAF7FF] border border-purple-200 p-4 flex flex-col gap-3.5">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <span
                  className="material-symbols-outlined text-[18px] text-purple-700"
                  aria-hidden="true"
                >
                  tune
                </span>
                <h3 className="text-xs font-bold uppercase tracking-wider text-purple-900">
                  Customization Options (Add-ons, Spice, Dips)
                </h3>
              </div>
              <p className="text-xs text-purple-900/75">
                Modifiers guests or waiters can pick when adding this dish (e.g. Spice Level, Extra
                Cheese, Sauces).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={addEmptyOptionGroup}
                className="px-3.5 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  add
                </span>
                <span>Add Option Group</span>
              </button>
            </div>

            {/* Quick Customization Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-purple-900 mr-1">
                Quick Presets:
              </span>
              <button
                type="button"
                onClick={() => addCustomizationPreset('spice')}
                className="px-2.5 py-1 rounded-lg bg-white border border-purple-200 text-xs font-semibold text-purple-900 hover:bg-purple-50 transition-colors"
              >
                + Spice Level
              </button>
              <button
                type="button"
                onClick={() => addCustomizationPreset('addons')}
                className="px-2.5 py-1 rounded-lg bg-white border border-purple-200 text-xs font-semibold text-purple-900 hover:bg-purple-50 transition-colors"
              >
                + Add-ons (Cheese / Extras)
              </button>
              <button
                type="button"
                onClick={() => addCustomizationPreset('dips')}
                className="px-2.5 py-1 rounded-lg bg-white border border-purple-200 text-xs font-semibold text-purple-900 hover:bg-purple-50 transition-colors"
              >
                + Dips &amp; Sauces
              </button>
              <button
                type="button"
                onClick={() => addCustomizationPreset('cooking')}
                className="px-2.5 py-1 rounded-lg bg-white border border-purple-200 text-xs font-semibold text-purple-900 hover:bg-purple-50 transition-colors"
              >
                + Cooking Style
              </button>
            </div>

            {optionGroups.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-bistro-muted max-w-sm">
                  No customizations active. Need spice level, toppings, or dips for this dish?
                </p>
                <button
                  type="button"
                  onClick={() => addCustomizationPreset('spice')}
                  className="px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold transition-colors whitespace-nowrap"
                >
                  + Enable Customizations
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {optionGroups.map((grp, gIdx) => (
                  <div
                    key={grp.id}
                    className="rounded-xl bg-white border border-purple-200 p-3.5 flex flex-col gap-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 text-[11px] font-bold shrink-0">
                        Option #{gIdx + 1}
                      </span>
                      <input
                        type="text"
                        value={grp.name}
                        placeholder="Group Name (e.g. Spice Level)"
                        onChange={(e) => updateGroup(grp.id, { name: e.target.value })}
                        className="flex-1 min-w-[140px] rounded-lg border border-bistro-border bg-bistro-cream/50 px-2.5 py-1.5 text-xs font-bold text-bistro-ink"
                      />
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-bistro-ink cursor-pointer">
                        <input
                          type="checkbox"
                          checked={grp.required}
                          onChange={(e) => updateGroup(grp.id, { required: e.target.checked })}
                          className="rounded text-purple-700 focus:ring-purple-700"
                        />
                        <span>Required</span>
                      </label>
                      <label
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-bistro-ink cursor-pointer"
                        title="Allow guests to select multiple choices in this group"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(grp.multiSelect)}
                          onChange={(e) => updateGroup(grp.id, { multiSelect: e.target.checked })}
                          className="rounded text-purple-700 focus:ring-purple-700"
                        />
                        <span>Multi</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => removeGroup(grp.id)}
                        aria-label={`Remove ${grp.name}`}
                        className="w-7 h-7 rounded-lg hover:bg-bistro-red-bg text-bistro-muted hover:text-bistro-red-text flex items-center justify-center"
                      >
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          delete
                        </span>
                      </button>
                    </div>

                    <div className="pl-2.5 border-l-2 border-purple-200 flex flex-col gap-2">
                      <div className="grid grid-cols-12 gap-2 text-[10px] font-bold uppercase tracking-wider text-bistro-muted">
                        <span className="col-span-7">Choice Label / Selection</span>
                        <span className="col-span-4 text-right">Extra Price ({currency})</span>
                        <span className="col-span-1" />
                      </div>

                      {grp.choices.map((ch) => (
                        <div key={ch.id} className="grid grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            value={ch.label}
                            placeholder="e.g. Mild, Extra Cheese"
                            onChange={(e) =>
                              updateChoice(grp.id, ch.id, { label: e.target.value })
                            }
                            className="col-span-7 rounded-lg border border-bistro-border bg-bistro-cream/50 px-2.5 py-1.5 text-xs font-medium text-bistro-ink"
                          />
                          <input
                            type="number"
                            min={0}
                            value={ch.extraPrice}
                            onChange={(e) =>
                              updateChoice(grp.id, ch.id, {
                                extraPrice: Math.max(0, Number(e.target.value)),
                              })
                            }
                            className="col-span-4 rounded-lg border border-bistro-border bg-bistro-cream/50 px-2.5 py-1.5 font-mono text-xs font-bold text-right text-bistro-ink tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => removeChoice(grp.id, ch.id)}
                            aria-label={`Remove ${ch.label || 'choice'}`}
                            className="col-span-1 w-7 h-7 rounded-lg hover:bg-bistro-red-bg text-bistro-muted hover:text-bistro-red-text flex items-center justify-center"
                          >
                            <span
                              className="material-symbols-outlined text-[15px]"
                              aria-hidden="true"
                            >
                              close
                            </span>
                          </button>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() => addChoiceToGroup(grp.id)}
                        className="self-start text-xs font-bold text-purple-700 hover:underline inline-flex items-center gap-0.5 pt-0.5"
                      >
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                          add
                        </span>
                        <span>Add Choice</span>
                      </button>
                    </div>
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={addEmptyOptionGroup}
                    className="text-xs font-bold text-purple-700 hover:underline inline-flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      add
                    </span>
                    <span>Add Another Option Group</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOptionGroups([])}
                    className="text-xs font-medium text-bistro-muted hover:text-bistro-red-text transition-colors"
                  >
                    Clear All Customizations
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* SECTION 4: DIRECT DISH DISCOUNT PROMO */}
          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-bistro-terracotta">
                Direct Dish Discount Promo
              </h3>
              {promoDiscountPercent > 0 && (
                <span className="font-mono text-xs font-bold text-bistro-basil tabular-nums">
                  <span className="line-through text-bistro-muted mr-1.5">
                    {currency}
                    {effectiveBasePrice}
                  </span>
                  {currency}
                  {discountedPrice} ({promoDiscountPercent}% off)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {DISCOUNT_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setPromoDiscountPercent(pct)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                    promoDiscountPercent === pct
                      ? 'bg-bistro-terracotta border-bistro-terracotta text-white'
                      : 'bg-bistro-sand border-bistro-border text-bistro-ink hover:bg-bistro-border/60'
                  }`}
                >
                  {pct === 0 ? 'No Discount' : `${pct}% Off`}
                </button>
              ))}
            </div>

            {promoDiscountPercent > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-bistro-ink">Custom Discount %</span>
                  <input
                    type="number"
                    min={1}
                    max={80}
                    value={promoDiscountPercent}
                    onChange={(e) =>
                      setPromoDiscountPercent(Math.min(80, Math.max(0, Number(e.target.value))))
                    }
                    className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs font-bold text-bistro-ink"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-bistro-ink">Promo Badge Label</span>
                  <input
                    type="text"
                    placeholder={`e.g. Launch Deal · ${promoDiscountPercent}% Off`}
                    value={promoLabel}
                    onChange={(e) => setPromoLabel(e.target.value)}
                    className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink"
                  />
                </label>
              </div>
            )}
          </div>

          {/* SECTION 5: SMART COMBO / UPSELL PAIRING */}
          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-bistro-terracotta">
                  Smart Combo / Upsell Pairing
                </h3>
                <p className="text-xs text-bistro-muted">
                  Show a 1-tap pairing prompt inside this dish card to boost check size.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-bistro-ink cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={hasCombo}
                  onChange={(e) => setHasCombo(e.target.checked)}
                  className="rounded text-bistro-terracotta focus:ring-bistro-terracotta"
                />
                <span>Enable Combo</span>
              </label>
            </div>

            {hasCombo && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-bistro-ink">Pairing Add-On *</span>
                    <input
                      type="text"
                      placeholder="e.g. Iced Oat Latte"
                      value={comboAddonName}
                      onChange={(e) => setComboAddonName(e.target.value)}
                      className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-bistro-ink">
                      Regular Add-On ({currency})
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={comboAddonPrice}
                      onChange={(e) => setComboAddonPrice(Math.max(0, Number(e.target.value)))}
                      className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs font-bold text-bistro-ink"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-bistro-ink">
                      Combo Bundle ({currency})
                    </span>
                    <input
                      type="number"
                      min={1}
                      value={comboBundlePrice}
                      onChange={(e) => setComboBundlePrice(Math.max(1, Number(e.target.value)))}
                      className="rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs font-bold text-bistro-ink"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-bistro-muted mr-1">Icon:</span>
                  {COMBO_ICONS.map((ic) => (
                    <button
                      key={ic.id}
                      type="button"
                      onClick={() => setComboIcon(ic.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                        comboIcon === ic.id
                          ? 'bg-bistro-terracotta border-bistro-terracotta text-white'
                          : 'bg-bistro-sand border-bistro-border text-bistro-ink'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        {ic.id}
                      </span>
                      <span>{ic.label}</span>
                    </button>
                  ))}
                </div>

                <div className="rounded-xl bg-bistro-sand border border-bistro-border p-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="material-symbols-outlined text-[20px] text-bistro-terracotta shrink-0"
                      aria-hidden="true"
                    >
                      {comboIcon}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-bistro-ink truncate">
                        {comboPreview.title}
                      </p>
                      <p className="text-xs text-bistro-basil font-semibold">
                        {comboPreview.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-bistro-card border border-bistro-terracotta text-bistro-terracotta text-[11px] font-bold shrink-0">
                    Pair Combo · {currency}
                    {comboBundlePrice}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {editingItem && onDelete ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-bistro-red-text">
                    Delete this dish?
                  </span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDelete}
                    className="px-3 py-1.5 rounded-full bg-bistro-red-text text-white text-xs font-bold"
                  >
                    Yes, Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 rounded-full bg-bistro-sand text-xs font-semibold text-bistro-ink"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-full border border-bistro-red-text/40 text-bistro-red-text text-xs font-bold hover:bg-bistro-red-bg transition-colors"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    delete
                  </span>
                  <span>Delete Dish</span>
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-ink hover:bg-bistro-border/60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingItem ? 'Save Changes' : 'Create Menu Item'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
