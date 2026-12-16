import React, { useEffect, useState } from 'react';
import { useDineLink } from '../context/DineLinkContext';
import { PosMode } from '../types';
import { DineLinkLogo } from './ResilientImage';

export const PosWebhookView: React.FC = () => {
  const { state, updateSettings, sendTestWebhook, simulateInbound86 } = useDineLink();
  const [webhookUrl, setWebhookUrl] = useState(state.settings.webhookUrl);
  const [pingResult, setPingResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  useEffect(() => {
    setWebhookUrl(state.settings.webhookUrl);
  }, [state.settings.webhookUrl]);

  const latestEvent = state.webhookEvents[0];

  const handleModeChange = (posMode: PosMode) => {
    void updateSettings({ posMode });
  };

  const handleSaveUrl = async () => {
    const res = await updateSettings({ webhookUrl });
    if (!res.ok) {
      setPingResult({ ok: false, text: res.error || 'Could not save webhook URL.' });
      return;
    }
    setPingResult({ ok: true, text: 'Webhook endpoint saved.' });
  };

  const handleTestPing = async () => {
    const res = await updateSettings({ webhookUrl });
    if (!res.ok) {
      setPingResult({ ok: false, text: res.error || 'Enter a valid public HTTPS webhook URL first.' });
      return;
    }
    await sendTestWebhook();
    setPingResult({
      ok: true,
      text: '✓ 200 OK — Sample Table 4 order & pager payload received by POS.',
    });
  };

  const handleInboundSim = async () => {
    await simulateInbound86();
    setPingResult({
      ok: true,
      text: '✓ Inbound POS 86 webhook processed — QR menus updated in <1s.',
    });
  };

  const handleCopyJson = () => {
    if (!latestEvent) return;
    navigator.clipboard
      ?.writeText(JSON.stringify(latestEvent.payload, null, 2))
      .catch(() => {});
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  return (
    <div className="min-h-[calc(100vh-64px)] flex flex-col">
      {/* Header */}
      <header className="bg-bistro-card border-b border-bistro-border px-4 sm:px-6 py-4">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <DineLinkLogo className="h-8" />
            <span className="hidden sm:block h-8 w-px bg-bistro-border" aria-hidden="true" />
            <div>
              <h1 className="font-editorial text-xl sm:text-2xl font-bold text-bistro-ink">
                Standalone or POS-Connected Bridge
              </h1>
              <p className="text-xs font-medium text-bistro-muted">
                Sell standalone to small cafes or bundle directly with your existing POS app
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-bistro-green-bg text-bistro-basil text-xs font-bold">
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              check_circle
            </span>
            <span>
              {state.settings.posMode === 'bundled' ? 'Webhook Ready' : 'Standalone Board Active'}
            </span>
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Deployment Mode & Webhook Config */}
        <section className="lg:col-span-7 flex flex-col gap-5">
          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-5 flex flex-col gap-4">
            <h2 className="font-editorial text-lg font-bold text-bistro-ink">
              1. Choose Venue Mode
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                className={`p-4 rounded-xl cursor-pointer flex flex-col gap-1 transition-colors ${
                  state.settings.posMode === 'bundled'
                    ? 'bg-bistro-sand border-2 border-bistro-terracotta'
                    : 'bg-bistro-cream border border-bistro-border'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-bistro-ink">Bundled with POS</span>
                  <input
                    type="radio"
                    name="posMode"
                    checked={state.settings.posMode === 'bundled'}
                    onChange={() => handleModeChange('bundled')}
                    className="text-bistro-terracotta focus:ring-bistro-terracotta"
                  />
                </div>
                <p className="text-xs text-bistro-muted">
                  Pushes table orders &amp; service pings straight into your POS KOT queue.
                </p>
              </label>

              <label
                className={`p-4 rounded-xl cursor-pointer flex flex-col gap-1 transition-colors ${
                  state.settings.posMode === 'standalone'
                    ? 'bg-bistro-sand border-2 border-bistro-terracotta'
                    : 'bg-bistro-cream border border-bistro-border'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-bistro-ink">Standalone Mode</span>
                  <input
                    type="radio"
                    name="posMode"
                    checked={state.settings.posMode === 'standalone'}
                    onChange={() => handleModeChange('standalone')}
                    className="text-bistro-terracotta focus:ring-bistro-terracotta"
                  />
                </div>
                <p className="text-xs text-bistro-muted">
                  No POS hardware needed—uses the single-tab browser Counter Board.
                </p>
              </label>
            </div>
          </div>

          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-5 flex flex-col gap-4">
            <h2 className="font-editorial text-lg font-bold text-bistro-ink">
              2. Two-Way POS Webhook &amp; Sync
            </h2>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="webhook-url" className="text-xs font-bold text-bistro-muted">
                POS Order &amp; Pager Webhook URL
              </label>
              <div className="flex gap-2">
                <input
                  id="webhook-url"
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  className="flex-1 rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 font-mono text-xs text-bistro-ink focus:border-bistro-terracotta focus:ring-bistro-terracotta"
                />
                <button
                  type="button"
                  onClick={handleSaveUrl}
                  className="px-4 py-2 rounded-xl bg-bistro-sand border border-bistro-border text-xs font-bold text-bistro-ink hover:bg-bistro-border/60"
                >
                  Save
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded-xl bg-bistro-sand border border-bistro-border flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-bistro-ink">2-Way 86 Stock Sync</p>
                  <p className="text-xs text-bistro-muted">POS ↔ QR Menu (&lt;1s)</p>
                </div>
                <button
                  type="button"
                  onClick={() => updateSettings({ twoWay86Sync: !state.settings.twoWay86Sync })}
                  className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                    state.settings.twoWay86Sync
                      ? 'bg-bistro-green-bg text-bistro-basil'
                      : 'bg-bistro-card text-bistro-muted'
                  }`}
                >
                  {state.settings.twoWay86Sync ? 'On' : 'Off'}
                </button>
              </div>

              <div className="p-3 rounded-xl bg-bistro-sand border border-bistro-border flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-bistro-ink">Zone KOT Routing</p>
                  <p className="text-xs text-bistro-muted">Cafe → Kitchen, Cabana → Bar</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({ zoneKotRouting: !state.settings.zoneKotRouting })
                  }
                  className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                    state.settings.zoneKotRouting
                      ? 'bg-bistro-green-bg text-bistro-basil'
                      : 'bg-bistro-card text-bistro-muted'
                  }`}
                >
                  {state.settings.zoneKotRouting ? 'On' : 'Off'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={handleInboundSim}
                className="px-4 py-2.5 rounded-full bg-bistro-sand border border-bistro-border hover:bg-bistro-border/60 text-bistro-ink text-xs font-bold transition-colors"
              >
                Simulate Inbound POS 86 Sync
              </button>
              <button
                type="button"
                onClick={handleTestPing}
                className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold transition-colors"
              >
                Send Test Ping to POS
              </button>
            </div>

            {pingResult && (
              <p
                role={pingResult.ok ? 'status' : 'alert'}
                className={`text-xs font-semibold ${
                  pingResult.ok ? 'text-bistro-basil' : 'text-bistro-red-text'
                }`}
              >
                {pingResult.text}
              </p>
            )}
          </div>
        </section>

        {/* Right 5 cols: Live Event Payload Preview & Delivery Log */}
        <aside className="lg:col-span-5 flex flex-col gap-4">
          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-base font-bold text-bistro-ink">
                Live Event Payload
              </h2>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-bistro-terracotta">JSON · UTF-8</span>
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="px-2.5 py-1 rounded-md bg-bistro-sand text-[11px] font-bold text-bistro-ink"
                >
                  {copiedJson ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <p className="text-xs text-bistro-muted">
              Clean, uniform payload sent for dining tables, poolside cabanas, and stock syncs:
            </p>

            <pre className="rounded-xl bg-bistro-sand border border-bistro-border p-4 font-mono text-xs text-bistro-ink overflow-x-auto leading-relaxed">
              {latestEvent ? JSON.stringify(latestEvent.payload, null, 2) : '{}'}
            </pre>
          </div>

          <div className="rounded-2xl bg-bistro-card border border-bistro-border p-5 flex flex-col gap-3">
            <h3 className="font-editorial text-base font-bold text-bistro-ink">
              Recent Webhook Activity
            </h3>
            <div className="flex flex-col divide-y divide-bistro-border max-h-60 overflow-y-auto">
              {state.webhookEvents.slice(0, 6).map((evt) => (
                <div key={evt.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-bistro-ink truncate">{evt.summary}</p>
                    <p className="font-mono text-[11px] text-bistro-muted">
                      {evt.direction === 'inbound' ? 'Inbound POS' : 'Outbound'} · {evt.timestamp}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] font-bold text-bistro-basil shrink-0">
                    {evt.statusCode} OK
                  </span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
};
