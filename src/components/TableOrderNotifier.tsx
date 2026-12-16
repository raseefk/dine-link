import React, { useEffect, useRef, useState } from 'react';
import { useDineLink } from '../context/DineLinkContext';
import { OrderTicket } from '../types';
import {
  bindAudioUnlock,
  OrderSoundType,
  playOrderNotificationSound,
} from '../utils/sound';

interface TableOrderNotification {
  id: string;
  tableId: string;
  tableCode: string;
  ticketNumber: string;
  kotTarget: 'Kitchen' | 'Bar';
  stage: 'Sent to Kitchen' | 'Preparing';
  title: string;
  message: string;
  soundType: OrderSoundType;
  createdAt: number;
  shownAt?: number;
  soundPlayed: boolean;
}

export const TableOrderNotifier: React.FC = () => {
  const { state, loading, activeTableId, activeTab } = useDineLink();
  const [notifications, setNotifications] = useState<TableOrderNotification[]>([]);
  const [soundMuted, setSoundMuted] = useState(false);

  const prevStagesRef = useRef<Map<string, OrderTicket['stage']>>(new Map());
  const hydratedRef = useRef(false);

  useEffect(() => {
    bindAudioUnlock();
  }, []);

  // Watch live order stage transitions across SSE updates
  useEffect(() => {
    if (loading) return;
    const prevMap = prevStagesRef.current;

    if (!hydratedRef.current) {
      for (const ord of state.orders) {
        prevMap.set(ord.id, ord.stage);
      }
      hydratedRef.current = true;
      return;
    }

    const incoming: TableOrderNotification[] = [];

    for (const ord of state.orders) {
      const prevStage = prevMap.get(ord.id);
      if (prevStage && prevStage !== ord.stage) {
        const itemsPreview = ord.items
          .slice(0, 2)
          .map((i) => `${i.qty}x ${i.name}`)
          .join(', ');
        const extraItems = ord.items.length > 2 ? ` +${ord.items.length - 2} more` : '';

        if (ord.stage === 'Sent to Kitchen') {
          incoming.push({
            id: `notif-${ord.id}-kitchen-${Date.now()}`,
            tableId: ord.tableId,
            tableCode: ord.tableCode,
            ticketNumber: ord.ticketNumber,
            kotTarget: ord.kotTarget,
            stage: 'Sent to Kitchen',
            title: `Order ${ord.ticketNumber} Sent to ${ord.kotTarget}!`,
            message: `Counter verified your order (${itemsPreview}${extraItems}) and sent it to the ${ord.kotTarget.toLowerCase()}.`,
            soundType: 'sent_to_kitchen',
            createdAt: Date.now(),
            soundPlayed: false,
          });
        } else if (ord.stage === 'Preparing') {
          incoming.push({
            id: `notif-${ord.id}-prep-${Date.now()}`,
            tableId: ord.tableId,
            tableCode: ord.tableCode,
            ticketNumber: ord.ticketNumber,
            kotTarget: ord.kotTarget,
            stage: 'Preparing',
            title: `Started Preparing Order ${ord.ticketNumber}!`,
            message: `Our ${ord.kotTarget.toLowerCase()} team has started preparing ${itemsPreview}${extraItems}.`,
            soundType: 'preparing',
            createdAt: Date.now(),
            soundPlayed: false,
          });
        }
      }
      prevMap.set(ord.id, ord.stage);
    }

    if (incoming.length > 0) {
      setNotifications((prev) => [...incoming, ...prev].slice(0, 12));
    }
  }, [state.orders, loading]);

  const isGuestView = activeTab === 'diner' || activeTab === 'bill';

  // Play sound & stamp shownAt as soon as the guest view for that table is open
  useEffect(() => {
    if (!isGuestView) return;

    const unplayed = notifications.filter(
      (n) => n.tableId === activeTableId && !n.soundPlayed
    );
    if (unplayed.length === 0) return;

    if (!soundMuted) {
      // Play the chime for the most recent notification on this table
      playOrderNotificationSound(unplayed[0].soundType);
    }

    const now = Date.now();
    const unplayedIds = new Set(unplayed.map((u) => u.id));
    setNotifications((prev) =>
      prev.map((n) =>
        unplayedIds.has(n.id) ? { ...n, soundPlayed: true, shownAt: n.shownAt ?? now } : n
      )
    );
  }, [notifications, activeTableId, isGuestView, soundMuted]);

  // Auto-dismiss shown notifications after 12 seconds
  useEffect(() => {
    if (!isGuestView) return;
    const shownForTable = notifications.filter(
      (n) => n.tableId === activeTableId && n.shownAt
    );
    if (shownForTable.length === 0) return;

    const timer = window.setInterval(() => {
      const now = Date.now();
      setNotifications((prev) =>
        prev.filter((n) => !n.shownAt || now - n.shownAt < 12_000)
      );
    }, 1000);

    return () => window.clearInterval(timer);
  }, [notifications, activeTableId, isGuestView]);

  if (!isGuestView) return null;

  const visibleForTable = notifications
    .filter((n) => n.tableId === activeTableId)
    .slice(0, 2);

  if (visibleForTable.length === 0) return null;

  return (
    <div
      aria-live="assertive"
      className="no-print fixed top-20 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md flex flex-col gap-2.5 pointer-events-none"
    >
      {visibleForTable.map((notif) => {
        const isPreparing = notif.stage === 'Preparing';
        return (
          <div
            key={notif.id}
            role="status"
            className={`pointer-events-auto rounded-2xl border-2 shadow-lg p-3.5 sm:p-4 flex items-start gap-3 transition-all ${
              isPreparing
                ? 'bg-amber-50 border-amber-500 text-bistro-ink'
                : 'bg-emerald-50 border-bistro-basil text-bistro-ink'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white ${
                isPreparing ? 'bg-amber-600' : 'bg-bistro-basil'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                {isPreparing ? 'skillet' : 'notifications_active'}
              </span>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                    isPreparing
                      ? 'bg-amber-200/80 text-amber-900'
                      : 'bg-emerald-200/80 text-emerald-900'
                  }`}
                >
                  {notif.tableCode} · Live Update
                </span>
              </div>
              <p className="font-editorial text-sm sm:text-base font-bold text-bistro-ink mt-1 leading-snug">
                {notif.title}
              </p>
              <p className="text-xs text-bistro-muted mt-0.5 leading-relaxed">
                {notif.message}
              </p>
            </div>

            <div className="flex flex-col items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setNotifications((prev) => prev.filter((item) => item.id !== notif.id))
                }
                aria-label="Dismiss notification"
                className="w-7 h-7 rounded-full bg-white/80 hover:bg-white border border-bistro-border flex items-center justify-center text-bistro-ink"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  close
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextMuted = !soundMuted;
                  setSoundMuted(nextMuted);
                  if (!nextMuted) {
                    playOrderNotificationSound(notif.soundType);
                  }
                }}
                aria-label={soundMuted ? 'Unmute notification sound' : 'Mute notification sound'}
                title={soundMuted ? 'Unmute chime' : 'Mute chime'}
                className="w-7 h-7 rounded-full bg-white/80 hover:bg-white border border-bistro-border flex items-center justify-center text-bistro-muted hover:text-bistro-ink"
              >
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                  {soundMuted ? 'volume_off' : 'volume_up'}
                </span>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
