export type OrderSoundType = 'sent_to_kitchen' | 'preparing';

let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export function bindAudioUnlock(): void {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume: number,
  wave: OscillatorType = 'sine'
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = wave;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playOrderNotificationSound(type: OrderSoundType): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const trigger = () => {
      if (type === 'sent_to_kitchen') {
        // Crisp 2-note hospitality bell chime (D5 -> A5)
        scheduleTone(ctx, 587.33, 0, 0.28, 0.2, 'triangle');
        scheduleTone(ctx, 1174.66, 0, 0.22, 0.08, 'sine');
        scheduleTone(ctx, 880.0, 0.14, 0.42, 0.22, 'triangle');
        scheduleTone(ctx, 1760.0, 0.14, 0.34, 0.07, 'sine');
      } else {
        // Warm 3-note ascending chime (C5 -> E5 -> G5) for Preparing
        scheduleTone(ctx, 523.25, 0, 0.22, 0.18, 'triangle');
        scheduleTone(ctx, 659.25, 0.12, 0.24, 0.2, 'triangle');
        scheduleTone(ctx, 783.99, 0.24, 0.45, 0.22, 'triangle');
        scheduleTone(ctx, 1567.98, 0.24, 0.36, 0.07, 'sine');
      }
    };

    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(trigger)
        .catch(() => {});
    } else {
      trigger();
    }
  } catch {
    // Ignore audio playback errors if browser restricts autoplay
  }
}
