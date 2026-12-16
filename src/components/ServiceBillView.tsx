import React, { useEffect, useState } from 'react';
import { useDineLink } from '../context/DineLinkContext';
import { PaymentMethod } from '../types';
import { getTableLocationLabel } from '../utils/location';
import { DineLinkLogo } from './ResilientImage';

export const ServiceBillView: React.FC = () => {
  const {
    state,
    activeZone,
    activeTableId,
    cartByTable,
    updateCartQty,
    clearCart,
    submitOrder,
    sendPing,
    requestBill,
    setActiveTab,
  } = useDineLink();

  const allZones = Object.values(state.zones);
  const zone = state.zones[activeZone] || allZones[0];
  const table = zone.tables.find((t) => t.id === activeTableId) || zone.tables[0];

  const [payMethod, setPayMethod] = useState<PaymentMethod>(
    zone.supportsRoomCharge ? 'Room Charge' : 'UPI'
  );
  const [pingStatus, setPingStatus] = useState<string>(
    'Counter ready—tap any button to notify staff.'
  );
  const [voucherInput, setVoucherInput] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState<{
    code: string;
    discount: number;
  } | null>(null);
  const [voucherError, setVoucherError] = useState<string | null>(null);
  const [billRequested, setBillRequested] = useState(false);
  const [reviewClicked, setReviewClicked] = useState(false);
  const [orderNote, setOrderNote] = useState('');

  const currentSessionId = state.tableSessions?.[table.id]?.sessionId;

  // Automatically reset bill/voucher/note UI whenever the table is settled for a new guest
  useEffect(() => {
    setBillRequested(false);
    setAppliedVoucher(null);
    setVoucherInput('');
    setVoucherError(null);
    setOrderNote('');
    setPingStatus('Counter ready—tap any button to notify staff.');
  }, [table.id, currentSessionId]);

  const draftCart = cartByTable[table.id] || [];
  const tableOrders = state.orders.filter(
    (o) => o.tableId === table.id && o.paymentStatus !== 'paid'
  );

  const draftSubtotal = draftCart.reduce((s, c) => s + c.price * c.qty, 0);
  const activeOrdersTotal = tableOrders.reduce((s, o) => s + o.totalAmount, 0);
  const grossTotal = activeOrdersTotal + draftSubtotal;

  const autoFlatPromo = (state.promotions || []).find(
    (p) =>
      p.active &&
      p.promoType === 'flat_off' &&
      p.discountValue > 0 &&
      (p.scope === 'all' || (p.scope === 'zone' && p.zoneId === zone.id)) &&
      grossTotal >= (p.minOrderAmount || 0)
  );
  const promoDiscount = autoFlatPromo ? autoFlatPromo.discountValue : 0;

  const combinedTotal = Math.max(
    0,
    grossTotal - promoDiscount - (appliedVoucher?.discount || 0)
  );

  const paymentOptions: PaymentMethod[] = zone.supportsRoomCharge
    ? ['Room Charge', 'Card', 'UPI', 'Cash']
    : ['UPI', 'Card', 'Cash'];

  const tableLocation = getTableLocationLabel(zone, table);

  const handlePager = async (label: string) => {
    await sendPing(
      activeZone,
      table.id,
      label,
      table.roomNumber ? `Room ${table.roomNumber} • ${tableLocation}` : tableLocation,
      'normal'
    );
    setPingStatus(`${label} sent for ${table.name} • Staff notified!`);
  };

  const handleFireDraftOrder = async () => {
    if (!draftCart.length) return;
    const res = await submitOrder(activeZone, table.id, orderNote.trim() || undefined);
    if (!res.ok) {
      setPingStatus(res.error || 'Could not send order. Please check item availability.');
      return;
    }
    setOrderNote('');
    setPingStatus('Order sent to Counter for verification! You will be notified when sent to kitchen.');
  };

  const handleApplyVoucher = () => {
    setVoucherError(null);
    const code = voucherInput.trim().toUpperCase();
    if (!code) return;
    const found = state.vouchers.find(
      (v) => v.code.toUpperCase() === code && v.status === 'active'
    );
    if (!found) {
      setVoucherError('Code not found or already redeemed.');
      return;
    }
    setAppliedVoucher({ code: found.code, discount: found.discountAmount });
    setPingStatus(`Voucher ${found.code} applied (-${found.currencySymbol}${found.discountAmount})`);
  };

  const handleRequestBill = async () => {
    const res = await requestBill(activeZone, table.id, payMethod, appliedVoucher?.code);
    setBillRequested(true);
    setPingStatus(
      `Bill (${payMethod}) requested · ${zone.currencySymbol}${res.finalTotal} — Staff notified!`
    );
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5">
      {/* Header matching Stitch Bistro: Diner Service, Bill & Review */}
      <header className="rounded-2xl bg-bistro-card border border-bistro-border p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <DineLinkLogo className="h-6" />
          <span className="px-2.5 py-1 rounded-md bg-bistro-green-bg text-bistro-basil text-xs font-semibold">
            Live Session
          </span>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('diner')}
            className="w-10 h-10 rounded-full bg-bistro-sand border border-bistro-border flex items-center justify-center text-bistro-ink hover:bg-bistro-border/60 shrink-0"
            aria-label="Back to Menu"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_back
            </span>
          </button>
          <div>
            <h1 className="font-editorial text-xl sm:text-2xl font-bold text-bistro-ink">
              {table.name} • Service &amp; Bill
            </h1>
            <p className="text-xs text-bistro-muted">
              {zone.venueName} · {tableLocation}
              {table.roomNumber ? ` · Room ${table.roomNumber}` : ''}
            </p>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* 1. One-Tap Table Service Pager */}
        <section
          className="lg:col-span-5 rounded-2xl bg-bistro-card border border-bistro-border p-4 sm:p-5 flex flex-col gap-3.5"
          aria-label="Table Service Pager"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-lg font-bold text-bistro-ink">
              Instant Table Pager
            </h2>
            <span className="text-xs font-medium text-bistro-muted tabular-nums">
              Avg reply: {state.analytics.avgResponseSeconds}s
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {zone.pagerButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => handlePager(btn.label)}
                className="py-3 px-3 rounded-xl bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-ink flex items-center justify-center gap-1.5 hover:bg-bistro-border/60 transition-colors min-h-[44px]"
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
                <span>{btn.label}</span>
              </button>
            ))}
          </div>

          <div className="rounded-xl bg-bistro-green-bg border border-bistro-border p-3 flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[18px] text-bistro-basil shrink-0" aria-hidden="true">
              check_circle
            </span>
            <p className="text-xs font-semibold text-bistro-basil">{pingStatus}</p>
          </div>
        </section>

        {/* 2. Active Table Order, Draft Cart, Voucher & Payment */}
        <section
          className="lg:col-span-7 rounded-2xl bg-bistro-card border border-bistro-border p-4 sm:p-5 flex flex-col gap-4"
          aria-label="Table Order Summary"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-lg font-bold text-bistro-ink">
              Your {table.name} Order
            </h2>
            <span className="font-mono text-lg font-bold text-bistro-ink tabular-nums">
              {zone.currencySymbol}
              {combinedTotal}
            </span>
          </div>

          {/* Pending Draft Cart ready to send to Kitchen/Bar */}
          {draftCart.length > 0 && (
            <div className="rounded-xl bg-bistro-sand border border-bistro-terracotta/40 p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-bistro-terracotta">
                  Ready to Send Order
                </span>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => clearCart(table.id)}
                    className="text-[11px] font-semibold text-bistro-muted hover:text-bistro-red-text underline"
                  >
                    Clear Cart
                  </button>
                  <span className="font-mono text-xs font-bold text-bistro-ink tabular-nums">
                    {zone.currencySymbol}
                    {draftSubtotal}
                  </span>
                </div>
              </div>

              <ul className="flex flex-col gap-2">
                {draftCart.map((item) => (
                  <li key={item.key} className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-bistro-ink truncate">{item.name}</p>
                      {item.modifiers && item.modifiers.length > 0 && (
                        <p className="text-xs text-bistro-muted">
                          {item.modifiers.join(' · ')}
                        </p>
                      )}
                      {item.comboSavingsText && (
                        <p className="text-xs text-bistro-basil font-medium">
                          {item.comboSavingsText}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(table.id, item.key, -1)}
                        className="w-7 h-7 rounded-full bg-bistro-card border border-bistro-border text-xs font-bold"
                      >
                        -
                      </button>
                      <span className="font-mono text-xs font-bold w-4 text-center tabular-nums">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(table.id, item.key, 1)}
                        className="w-7 h-7 rounded-full bg-bistro-card border border-bistro-border text-xs font-bold"
                      >
                        +
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              <input
                type="text"
                placeholder="Kitchen / allergy note (optional)"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                className="w-full rounded-xl border border-bistro-border bg-bistro-card px-3 py-2 text-xs text-bistro-ink"
              />

              <button
                type="button"
                onClick={handleFireDraftOrder}
                className="w-full py-2.5 px-4 rounded-full bg-bistro-basil hover:opacity-95 text-white text-xs font-bold transition-opacity"
              >
                Send Order · {zone.currencySymbol}
                {draftSubtotal}
              </button>
            </div>
          )}

          {/* Active Kitchen/Bar Orders on Table Tab */}
          {tableOrders.length === 0 && draftCart.length === 0 ? (
            <div className="py-5 text-center border-t border-b border-bistro-border">
              <p className="text-sm text-bistro-muted">
                No active dishes on this table tab yet.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('diner')}
                className="mt-2 px-4 py-2 rounded-full bg-bistro-sand text-xs font-bold text-bistro-ink"
              >
                Browse Menu
              </button>
            </div>
          ) : (
            tableOrders.length > 0 && (
              <ul className="flex flex-col gap-2.5 border-t border-b border-bistro-border py-3">
                {tableOrders.flatMap((ord) =>
                  ord.items.map((item, idx) => (
                    <li
                      key={`${ord.id}-${idx}`}
                      className="flex items-start justify-between gap-2"
                    >
                      <div>
                        <p className="text-sm font-semibold text-bistro-ink">
                          {item.qty}x {item.name}
                        </p>
                        <p className="text-xs text-bistro-muted">
                          {item.modifiers?.length ? `${item.modifiers.join(', ')} · ` : ''}
                          {item.isCombo ? 'Combo Pairing · ' : ''}
                          <span
                            className={`font-semibold ${
                              ord.stage === 'New'
                                ? 'text-bistro-saffron'
                                : ord.stage === 'Sent to Kitchen'
                                ? 'text-bistro-terracotta'
                                : ord.stage === 'Preparing'
                                ? 'text-bistro-terracotta'
                                : 'text-bistro-basil'
                            }`}
                          >
                            {ord.stage === 'New'
                              ? 'Pending Counter Verification'
                              : ord.stage === 'Sent to Kitchen'
                              ? `Sent to ${ord.kotTarget}`
                              : ord.stage === 'Preparing'
                              ? 'Preparing Now'
                              : 'Served'}
                          </span>
                        </p>
                      </div>
                      <span className="font-mono text-sm font-semibold text-bistro-ink tabular-nums shrink-0">
                        {zone.currencySymbol}
                        {item.price * item.qty}
                      </span>
                    </li>
                  ))
                )}
              </ul>
            )
          )}

          {/* Auto-Applied Flat Bill Promotion */}
          {autoFlatPromo && grossTotal > 0 && (
            <div className="rounded-xl bg-bistro-green-bg border border-bistro-basil/30 px-3 py-2 flex items-center justify-between gap-2 text-xs font-bold text-bistro-basil">
              <span className="inline-flex items-center gap-1.5 truncate">
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  local_offer
                </span>
                <span className="truncate">{autoFlatPromo.title}</span>
              </span>
              <span className="font-mono tabular-nums shrink-0">
                -{zone.currencySymbol}
                {promoDiscount}
              </span>
            </div>
          )}

          {/* Voucher Redemption */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="voucher-code" className="text-xs font-bold text-bistro-muted">
              Prepaid Voucher Code (try NOOK100 or PALMA5)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="voucher-code"
                type="text"
                placeholder="Enter voucher code..."
                value={voucherInput}
                onChange={(e) => setVoucherInput(e.target.value)}
                className="flex-1 rounded-xl border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs uppercase text-bistro-ink focus:border-bistro-terracotta focus:ring-bistro-terracotta"
              />
              <button
                type="button"
                onClick={handleApplyVoucher}
                className="px-4 py-2 rounded-xl bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-ink hover:bg-bistro-border/60"
              >
                Apply
              </button>
            </div>
            {voucherError && <p className="text-xs font-semibold text-bistro-red-text">{voucherError}</p>}
            {appliedVoucher && (
              <p className="text-xs font-semibold text-bistro-basil">
                ✓ Voucher {appliedVoucher.code} applied: -{zone.currencySymbol}
                {appliedVoucher.discount}
              </p>
            )}
          </div>

          {/* Payment Preference */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-bold text-bistro-muted">How would you like to pay?</span>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {paymentOptions.map((method) => {
                const active = payMethod === method;
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPayMethod(method)}
                    className={`py-2 px-2 rounded-full text-xs transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-bistro-terracotta text-white font-bold'
                        : 'bg-bistro-sand border border-bistro-border text-bistro-ink font-semibold hover:bg-bistro-border/50'
                    }`}
                  >
                    {method}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={handleRequestBill}
            className="w-full py-3 px-4 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-sm font-bold transition-colors min-h-[44px]"
          >
            {billRequested
              ? `Bill Requested (${payMethod}) ✓`
              : `Request Bill (${payMethod}) · ${zone.currencySymbol}${combinedTotal}`}
          </button>
        </section>
      </div>

      {/* 3. Post-Bill Frictionless Google Review Nudge */}
      {state.settings.googleReviewNudge && (
        <section
          className={`rounded-2xl border p-4 sm:p-5 flex flex-col gap-2.5 transition-colors ${
            billRequested
              ? 'bg-bistro-amber-bg/50 border-bistro-saffron/40'
              : 'bg-bistro-sand border-bistro-border'
          }`}
          aria-label="Google Review Nudge"
        >
          <div className="flex items-center gap-2">
            <span
              className="material-symbols-outlined text-[20px] text-bistro-saffron"
              style={{ fontVariationSettings: "'FILL' 1" }}
              aria-hidden="true"
            >
              star
            </span>
            <h2 className="font-editorial text-base font-bold text-bistro-ink">
              Enjoyed {zone.venueName}?
            </h2>
          </div>
          <p className="text-xs text-bistro-muted">
            Right after settling up, tap once to leave us a 5-star Google review.
          </p>
          <button
            type="button"
            onClick={() => setReviewClicked(true)}
            className="w-full sm:w-auto self-start py-2.5 px-5 rounded-full bg-bistro-card border border-bistro-border text-xs font-bold text-bistro-terracotta hover:bg-bistro-terracotta hover:text-white transition-colors"
          >
            {reviewClicked
              ? 'Thank you for the 5-star review! ★'
              : 'Leave 5-Star Google Review'}
          </button>
        </section>
      )}
    </div>
  );
};
