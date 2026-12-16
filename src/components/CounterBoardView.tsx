import React, { useEffect, useMemo, useState } from 'react';
import { useDineLink } from '../context/DineLinkContext';
import { PaymentMethod, StockStatus } from '../types';
import { resolveActiveSchedule } from '../utils/schedule';
import { DineLinkLogo } from './ResilientImage';

function formatElapsed(createdAt: number, now: number): string {
  const diff = Math.max(0, Math.floor((now - createdAt) / 1000));
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  return `${mins}m ${secs.toString().padStart(2, '0')}s`;
}

export const CounterBoardView: React.FC = () => {
  const {
    state,
    resolvePing,
    advanceOrder,
    settleTable,
    setItemStock,
    chimeMuted,
    setChimeMuted,
    playChime,
  } = useDineLink();

  const [now, setNow] = useState(() => Date.now());
  const [showServed, setShowServed] = useState(false);
  const [counterPayMethod, setCounterPayMethod] = useState<PaymentMethod>('Cash');
  const [manualClearTableId, setManualClearTableId] = useState<string>('');
  const [settleToast, setSettleToast] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const scheduleInfo = resolveActiveSchedule(state, new Date(now));
  const visibleOrders = showServed
    ? state.orders
    : state.orders.filter((o) => o.stage !== 'Served');
  const activeTicketCount = state.orders.filter((o) => o.stage !== 'Served').length;

  // Group all unpaid orders by table so walk-up counter payments can settle & clear a table in 1 click
  const openTableTabs = useMemo(() => {
    const map = new Map<
      string,
      {
        tableId: string;
        tableCode: string;
        zoneId: string;
        currency: string;
        orderCount: number;
        totalAmount: number;
        hasBillRequest: boolean;
      }
    >();
    for (const ord of state.orders) {
      if (ord.paymentStatus === 'paid') continue;
      const currency = state.zones[ord.zoneId]?.currencySymbol || '₹';
      const existing = map.get(ord.tableId);
      if (existing) {
        existing.orderCount += 1;
        existing.totalAmount += ord.totalAmount;
        if (ord.paymentStatus === 'bill_requested') existing.hasBillRequest = true;
      } else {
        map.set(ord.tableId, {
          tableId: ord.tableId,
          tableCode: ord.tableCode,
          zoneId: ord.zoneId,
          currency,
          orderCount: 1,
          totalAmount: ord.totalAmount,
          hasBillRequest: ord.paymentStatus === 'bill_requested',
        });
      }
    }
    return Array.from(map.values());
  }, [state.orders, state.zones]);

  const allTablesFlat = useMemo(() => {
    const list: { id: string; label: string }[] = [];
    for (const z of Object.values(state.zones)) {
      for (const tb of z.tables) {
        list.push({ id: tb.id, label: `${tb.code} · ${tb.name} (${z.venueName})` });
      }
    }
    return list;
  }, [state.zones]);

  const handleSettleTable = async (tableId: string, label: string) => {
    const res = await settleTable(tableId, counterPayMethod);
    const msg =
      res.settledOrders > 0
        ? `${label} marked Paid (${counterPayMethod}) & table cleared for next guest.`
        : `${label} session cleared — ready for next guest.`;
    setSettleToast(msg);
    setTimeout(() => {
      setSettleToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const handleToggle86 = async (itemId: string, current: StockStatus) => {
    const next: StockStatus = current === 'out_of_stock' ? 'in_stock' : 'out_of_stock';
    await setItemStock(itemId, next);
  };

  return (
    <div className="min-h-[calc(100vh-64px)] flex flex-col">
      {/* Owner & Counter Unified Header */}
      <header className="bg-bistro-card border-b border-bistro-border px-4 sm:px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <DineLinkLogo className="h-8" />
            <span className="hidden sm:block h-8 w-px bg-bistro-border" aria-hidden="true" />
            <div>
              <h1 className="font-editorial text-xl sm:text-2xl font-bold text-bistro-ink">
                Cafe Nook &amp; Palma — Owner &amp; Counter Command
              </h1>
              <p className="text-xs font-medium text-bistro-muted">
                Zero-hardware browser board · {scheduleInfo.displayLabel}
              </p>
            </div>
          </div>

          {/* Owner ROI, Speed Metrics & Audio Chime Controls */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                const nextMuted = !chimeMuted;
                setChimeMuted(nextMuted);
                if (!nextMuted) playChime();
              }}
              className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                chimeMuted
                  ? 'bg-bistro-sand border-bistro-border text-bistro-muted'
                  : 'bg-bistro-card border-bistro-border text-bistro-ink hover:bg-bistro-sand'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                {chimeMuted ? 'notifications_off' : 'notifications_active'}
              </span>
              <span>{chimeMuted ? 'Chime Muted' : 'Audio Chime On'}</span>
            </button>

            <div className="px-3.5 py-2 rounded-xl bg-bistro-green-bg border border-bistro-border flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] text-bistro-basil" aria-hidden="true">
                trending_up
              </span>
              <div>
                <p className="text-[11px] text-bistro-basil font-semibold">Upsell Lift Today</p>
                <p className="font-mono text-sm font-bold text-bistro-basil tabular-nums">
                  +₹{state.analytics.upsellLiftAmount.toLocaleString()} ({state.analytics.upsellAttachPercent}% attach)
                </p>
              </div>
            </div>

            <div className="px-3.5 py-2 rounded-xl bg-bistro-sand border border-bistro-border flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] text-bistro-terracotta" aria-hidden="true">
                timer
              </span>
              <div>
                <p className="text-[11px] text-bistro-muted font-semibold">Avg Table Response</p>
                <p className="font-mono text-sm font-bold text-bistro-ink tabular-nums">
                  {state.analytics.avgResponseSeconds} sec
                </p>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* 3-Zone Command Grid: Walk-up Settlement Bar + Table Pings | Kitchen Queue | 2-Second 86 Stock Control */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Walk-up Counter Settlement & Table Session Reset Strip */}
        <section
          aria-label="Open table tabs and counter settlement"
          className="lg:col-span-12 rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-editorial text-base sm:text-lg font-bold text-bistro-ink">
                Open Table Tabs &amp; Walk-up Counter Pay
              </h2>
              <p className="text-xs text-bistro-muted">
                When guests pay directly at the counter or leave, mark their table paid to close the tab and wipe any leftover cart for the next QR scan.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-full bg-bistro-sand border border-bistro-border p-0.5">
                {(['Cash', 'UPI', 'Card'] as PaymentMethod[]).map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setCounterPayMethod(pm)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors ${
                      counterPayMethod === pm
                        ? 'bg-bistro-card text-bistro-ink shadow-xs'
                        : 'text-bistro-muted hover:text-bistro-ink'
                    }`}
                  >
                    {pm}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Reset any table session"
                  value={manualClearTableId}
                  onChange={(e) => setManualClearTableId(e.target.value)}
                  className="rounded-full border border-bistro-border bg-bistro-cream px-3 py-1.5 text-xs font-semibold text-bistro-ink max-w-[190px]"
                >
                  <option value="">Clear any table...</option>
                  {allTablesFlat.map((tb) => (
                    <option key={tb.id} value={tb.id}>
                      {tb.label}
                    </option>
                  ))}
                </select>
                {manualClearTableId && (
                  <button
                    type="button"
                    onClick={() => {
                      const found = allTablesFlat.find((t) => t.id === manualClearTableId);
                      void handleSettleTable(manualClearTableId, found?.label || manualClearTableId);
                      setManualClearTableId('');
                    }}
                    className="px-3 py-1.5 rounded-full bg-bistro-ink text-white text-xs font-bold hover:opacity-90 whitespace-nowrap"
                  >
                    Clear Session
                  </button>
                )}
              </div>
            </div>
          </div>

          {settleToast && (
            <p className="text-xs font-semibold text-bistro-basil bg-bistro-green-bg border border-bistro-basil/25 rounded-xl px-3 py-2 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                task_alt
              </span>
              <span>{settleToast}</span>
            </p>
          )}

          {openTableTabs.length === 0 ? (
            <p className="text-xs text-bistro-muted">
              All tables are settled — new QR scans start with a clean cart and fresh tab.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              {openTableTabs.map((tab) => (
                <div
                  key={tab.tableId}
                  className="rounded-xl bg-bistro-cream border border-bistro-border px-3 py-2 flex items-center gap-3"
                >
                  <span className="px-2 py-0.5 rounded-md bg-bistro-sand font-mono text-xs font-bold text-bistro-ink">
                    {tab.tableCode}
                  </span>
                  <div className="text-xs">
                    <p className="font-mono font-bold text-bistro-ink tabular-nums">
                      {tab.currency}
                      {tab.totalAmount}
                    </p>
                    <p className="text-[11px] text-bistro-muted">
                      {tab.orderCount} {tab.orderCount === 1 ? 'order' : 'orders'}
                      {tab.hasBillRequest ? ' · Bill Requested' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSettleTable(tab.tableId, `Table ${tab.tableCode}`)}
                    className="px-3 py-1.5 rounded-full bg-bistro-basil hover:opacity-95 text-white text-xs font-bold transition-opacity whitespace-nowrap"
                  >
                    Paid ({counterPayMethod}) &amp; Clear
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Column 1 (4 cols): Live Table Service Pings */}
        <section className="lg:col-span-4 flex flex-col gap-3" aria-label="Live table pings">
          {(() => {
            const overdueCount = state.pings.filter(
              (p) => Math.floor((now - p.createdAt) / 1000) >= 45
            ).length;
            return (
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-editorial text-xl font-bold text-bistro-ink">
                  Table Service Pings
                </h2>
                <div className="flex items-center gap-2 font-mono text-xs font-bold tabular-nums">
                  {overdueCount > 0 && (
                    <span className="text-red-700 inline-flex items-center gap-0.5">
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        warning
                      </span>
                      <span>{overdueCount} Overdue</span>
                    </span>
                  )}
                  <span className="text-bistro-terracotta">{state.pings.length} Active</span>
                </div>
              </div>
            );
          })()}

          {state.pings.length === 0 ? (
            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-6 text-center flex flex-col items-center gap-2">
              <span className="material-symbols-outlined text-2xl text-bistro-basil" aria-hidden="true">
                task_alt
              </span>
              <p className="text-sm font-bold text-bistro-ink">All table pings cleared</p>
              <p className="text-xs text-bistro-muted">
                New Waiter, Water, Towel, or Bill requests from any zone appear here immediately.
              </p>
            </div>
          ) : (
            state.pings.map((ping) => {
              const elapsedSeconds = Math.max(0, Math.floor((now - ping.createdAt) / 1000));
              const isOverdue = elapsedSeconds >= 45;
              const isFresh = elapsedSeconds < 12;
              const isHigh = ping.priority === 'high';

              return (
                <article
                  key={ping.id}
                  className={`rounded-2xl p-4 flex flex-col gap-3 transition-colors ${
                    isOverdue
                      ? 'ping-overdue-blink border-2 border-red-600'
                      : isHigh
                      ? 'bg-orange-50 border-2 border-bistro-terracotta shadow-sm shadow-orange-200/60'
                      : isFresh
                      ? 'ping-fresh-glow border-2 border-orange-500'
                      : 'bg-orange-50 border-2 border-orange-400 shadow-xs shadow-orange-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`px-2.5 py-1 rounded-lg font-mono text-sm font-bold tabular-nums shrink-0 ${
                          isOverdue
                            ? 'bg-red-600 text-white'
                            : isHigh
                            ? 'bg-bistro-terracotta text-white'
                            : 'bg-orange-500 text-white'
                        }`}
                      >
                        {ping.tableCode}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-bold text-bistro-ink truncate">
                            {ping.actionLabel}
                          </h3>
                          {!isOverdue && isFresh && (
                            <span className="px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-700 text-[10px] font-bold uppercase tracking-wide shrink-0">
                              New
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-bistro-muted truncate">{ping.detailText}</p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end shrink-0">
                      <span
                        className={`font-mono text-xs font-bold tabular-nums inline-flex items-center gap-1 ${
                          isOverdue
                            ? 'text-red-700'
                            : isHigh
                            ? 'text-bistro-terracotta'
                            : 'text-orange-700'
                        }`}
                      >
                        <span
                          className="material-symbols-outlined text-[14px]"
                          aria-hidden="true"
                        >
                          {isOverdue ? 'schedule' : 'notifications_active'}
                        </span>
                        <span>{formatElapsed(ping.createdAt, now)}</span>
                      </span>
                      {isOverdue && (
                        <span className="text-[10px] font-bold text-red-700">
                          Overdue (&gt;45s)
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => resolvePing(ping.id)}
                    className={`w-full py-2 rounded-full text-xs font-bold transition-colors ${
                      isOverdue
                        ? 'bg-red-600 hover:bg-red-700 text-white'
                        : isHigh
                        ? 'bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white'
                        : 'bg-orange-500 hover:bg-orange-600 text-white'
                    }`}
                  >
                    {isHigh ? 'Mark Settled & Resolved' : 'Mark Resolved'}
                  </button>
                </article>
              );
            })
          )}
        </section>

        {/* Column 2 (4 cols): Incoming Orders — Counter Verification & Kitchen Queue */}
        <section className="lg:col-span-4 flex flex-col gap-3" aria-label="Incoming orders">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-editorial text-xl font-bold text-bistro-ink">
              Orders &amp; Kitchen Queue
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowServed((s) => !s)}
                className="text-xs font-semibold text-bistro-muted hover:text-bistro-ink underline"
              >
                {showServed ? 'Hide Served' : 'Show Served'}
              </button>
              <span className="font-mono text-xs font-semibold text-bistro-muted tabular-nums">
                {activeTicketCount} Active
              </span>
            </div>
          </div>

          {visibleOrders.length === 0 ? (
            <div className="rounded-2xl bg-bistro-card border border-bistro-border p-6 text-center">
              <p className="text-sm font-bold text-bistro-ink">No active kitchen tickets</p>
              <p className="text-xs text-bistro-muted mt-1">
                Orders sent from Diner Menu or Service &amp; Bill arrive here for counter verification.
              </p>
            </div>
          ) : (
            visibleOrders.map((order) => {
              const currency = state.zones[order.zoneId]?.currencySymbol || '₹';
              const isAwaitingVerification = order.stage === 'New';
              const isSentToKitchen = order.stage === 'Sent to Kitchen';
              const isPreparing = order.stage === 'Preparing';
              return (
                <article
                  key={order.id}
                  className={`rounded-2xl bg-bistro-card p-4 flex flex-col gap-3 ${
                    isAwaitingVerification
                      ? 'border-2 border-bistro-terracotta'
                      : 'border border-bistro-border'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-2.5 py-1 rounded-lg font-mono text-sm font-bold tabular-nums ${
                          isAwaitingVerification
                            ? 'bg-bistro-terracotta text-white'
                            : 'bg-bistro-sand text-bistro-ink'
                        }`}
                      >
                        {order.tableCode}
                      </span>
                      <div className="min-w-0">
                        <span className="font-mono text-xs text-bistro-muted tabular-nums block truncate">
                          {order.ticketNumber} · {order.timestampLabel}
                        </span>
                        {state.settings.zoneKotRouting && (
                          <span className="text-[11px] font-semibold text-bistro-muted">
                            {isAwaitingVerification
                              ? `Counter Verify → ${order.kotTarget}`
                              : `Route: ${order.kotTarget}`}
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-md text-xs font-bold shrink-0 ${
                        isAwaitingVerification
                          ? 'bg-bistro-terracotta/15 text-bistro-terracotta'
                          : isSentToKitchen
                          ? 'bg-purple-100 text-purple-800'
                          : isPreparing
                          ? 'bg-bistro-amber-bg text-bistro-saffron'
                          : 'bg-bistro-green-bg text-bistro-basil'
                      }`}
                    >
                      {isAwaitingVerification
                        ? 'Verify Order'
                        : isSentToKitchen
                        ? `Sent to ${order.kotTarget}`
                        : order.stage}
                    </span>
                  </div>

                  <ul className="text-sm flex flex-col gap-1 border-t border-bistro-border pt-2.5">
                    {order.items.map((item, idx) => (
                      <li key={idx} className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-bistro-ink">
                            {item.qty}x {item.name}
                          </p>
                          {item.modifiers && item.modifiers.length > 0 && (
                            <p className="text-xs text-bistro-muted">
                              {item.modifiers.join(', ')}
                            </p>
                          )}
                          {item.isCombo && (
                            <p className="text-xs text-bistro-basil font-medium">
                              ★ {item.comboSavingsText || 'Smart Combo Upsell'}
                            </p>
                          )}
                        </div>
                        <span className="font-mono text-xs font-semibold text-bistro-muted tabular-nums shrink-0">
                          {currency}
                          {item.price * item.qty}
                        </span>
                      </li>
                    ))}
                    {order.note && (
                      <li className="text-xs text-bistro-muted">Note: {order.note}</li>
                    )}
                  </ul>

                  <button
                    type="button"
                    disabled={order.stage === 'Served'}
                    onClick={() => advanceOrder(order.id)}
                    className={`w-full py-2.5 px-3 rounded-full text-xs font-bold transition-colors inline-flex items-center justify-center gap-1.5 ${
                      isAwaitingVerification
                        ? 'bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white'
                        : isSentToKitchen
                        ? 'bg-amber-600 hover:bg-amber-700 text-white'
                        : isPreparing
                        ? 'bg-bistro-basil hover:opacity-90 text-white'
                        : 'bg-bistro-sand text-bistro-muted opacity-60 cursor-default'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      {isAwaitingVerification
                        ? 'verified'
                        : isSentToKitchen
                        ? 'skillet'
                        : isPreparing
                        ? 'check_circle'
                        : 'done_all'}
                    </span>
                    <span>
                      {isAwaitingVerification
                        ? `Verify & Send to ${order.kotTarget}`
                        : isSentToKitchen
                        ? 'Start Preparing'
                        : isPreparing
                        ? 'Mark Served'
                        : 'Served'}
                    </span>
                  </button>
                </article>
              );
            })
          )}
        </section>

        {/* Column 3 (4 cols): Instant "2-Second" 86 & Scarcity Control */}
        <section className="lg:col-span-4 flex flex-col gap-3" aria-label="Instant inventory control">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-xl font-bold text-bistro-ink">
              2-Second Stock &amp; 86
            </h2>
            <span className="text-xs font-semibold text-bistro-basil">Syncs in &lt;1s</span>
          </div>

          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-4 flex flex-col divide-y divide-bistro-border">
            {state.menuItems.map((item) => {
              const isAvailable = item.stockStatus !== 'out_of_stock';
              const isLow = item.stockStatus === 'low_stock';
              const zoneName = state.zones[item.zoneId]?.venueName;
              return (
                <div
                  key={item.id}
                  className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-bistro-ink truncate">{item.name}</p>
                    <p
                      className={`text-xs font-medium truncate ${
                        item.stockStatus === 'out_of_stock'
                          ? 'text-bistro-red-text font-semibold'
                          : isLow
                          ? 'text-bistro-saffron font-semibold'
                          : 'text-bistro-basil'
                      }`}
                    >
                      {item.stockStatus === 'out_of_stock'
                        ? "86'd — Hidden from ordering"
                        : isLow
                        ? `Low Stock: "${item.scarcityLabel || 'Only 3 left'}"`
                        : `In Stock · ${zoneName}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setItemStock(item.id, isLow ? 'in_stock' : 'low_stock', 'Only 3 left')
                      }
                      className={`px-2 py-1 rounded-md text-[11px] font-bold border transition-colors ${
                        isLow
                          ? 'bg-bistro-amber-bg border-bistro-saffron/40 text-bistro-saffron'
                          : 'bg-bistro-sand border-bistro-border text-bistro-muted hover:text-bistro-ink'
                      }`}
                      title="Toggle Low Stock Scarcity Badge"
                    >
                      Low
                    </button>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isAvailable}
                      aria-label={`Toggle ${item.name}`}
                      onClick={() => handleToggle86(item.id, item.stockStatus)}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors ${
                        isAvailable
                          ? 'bg-bistro-basil'
                          : 'bg-bistro-sand border border-bistro-border'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 rounded-full transition-transform ${
                          isAvailable
                            ? 'translate-x-5 bg-white'
                            : 'translate-x-0 bg-bistro-muted'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
};
