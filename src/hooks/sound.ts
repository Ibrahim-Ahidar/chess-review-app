/**
 * Move sounds: wooden "tok" synthesis with Web Audio (no files needed, works offline).
 * Optional pack: drop move/capture/check/castle/promote/game-end/notify (.mp3/.ogg/.wav)
 * into public/sounds/ and they are used instead of the synthesis.
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;
try {
  muted = localStorage.getItem('chess-review-muted') === '1';
} catch {
  /* ignore */
}

export function isMuted() {
  return muted;
}
export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem('chess-review-muted', m ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function ac(): AudioContext | null {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.9;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

let noiseBuf: AudioBuffer | null = null;
function noise(c: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 0.05), c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/**
 * One wooden knock: a very short filtered noise burst exciting detuned resonant
 * bandpass partials, plus a soft low "body" thump with a quick pitch drop.
 * base ~ 180-300 Hz; bright > 1 gives a sharper hit; decay in seconds.
 */
function tok(c: AudioContext, t: number, base: number, gain: number, bright = 1, decay = 0.09) {
  const out = master!;
  const f0 = base * rnd(0.94, 1.06);
  const src = c.createBufferSource();
  src.buffer = noise(c);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1800 * bright;
  const burst = c.createGain();
  burst.gain.setValueAtTime(1, t);
  burst.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
  src.connect(lp).connect(burst);
  const partials: Array<[number, number, number]> = [
    [1, 1, 14],
    [1.9 * rnd(0.97, 1.03), 0.7, 16],
    [2.9 * rnd(0.97, 1.03), 0.45 * bright, 18],
    [4.1 * rnd(0.97, 1.03), 0.25 * bright, 20],
  ];
  for (const [ratio, amp, q] of partials) {
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(f0 * ratio, 4000);
    bp.Q.value = q;
    const g = c.createGain();
    const d = decay * (ratio > 2 ? 0.6 : 1);
    g.gain.setValueAtTime(gain * amp * 5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    burst.connect(bp).connect(g).connect(out);
  }
  src.start(t);
  src.stop(t + 0.05);
  // body thump
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(f0 * 0.9, t);
  o.frequency.exponentialRampToValueAtTime(f0 * 0.55, t + 0.05);
  const og = c.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.linearRampToValueAtTime(gain * 0.5, t + 0.003);
  og.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.8);
  o.connect(og).connect(out);
  o.start(t);
  o.stop(t + decay + 0.02);
}

/** Soft sine chime/ping with gentle attack and exponential decay. */
function chime(c: AudioContext, t: number, freq: number, gain: number, dur = 0.35) {
  const o = c.createOscillator();
  const o2 = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o2.type = 'sine';
  o.frequency.value = freq;
  o2.frequency.value = freq * 2.01;
  const g2 = c.createGain();
  g2.gain.value = 0.15;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  o2.connect(g2).connect(g);
  g.connect(master!);
  o.start(t);
  o2.start(t);
  o.stop(t + dur + 0.02);
  o2.stop(t + dur + 0.02);
}

/** Soft low thud (no noise), for mistakes and blunders. */
function thud(c: AudioContext, t: number, freq: number, gain: number) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.2);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  o.connect(g).connect(master!);
  o.start(t);
  o.stop(t + 0.3);
}

export type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'promote' | 'game-end' | 'notify';

export function soundFor(san: string): SoundKind {
  if (/[+#]/.test(san)) return 'check';
  if (/^O-O/.test(san)) return 'castle';
  if (san.includes('=')) return 'promote';
  if (san.includes('x')) return 'capture';
  return 'move';
}

// ---- optional sound pack in public/sounds/ ----
const packBuffers = new Map<SoundKind, AudioBuffer | null>();
const packLoading = new Set<SoundKind>();

function loadPack(c: AudioContext, kind: SoundKind) {
  if (packLoading.has(kind)) return;
  packLoading.add(kind);
  void (async () => {
    const base = `${import.meta.env.BASE_URL ?? '/'}sounds/${kind}`;
    for (const ext of ['mp3', 'ogg', 'wav']) {
      try {
        const r = await fetch(`${base}.${ext}`);
        if (!r.ok) continue;
        const buf = await c.decodeAudioData(await r.arrayBuffer());
        packBuffers.set(kind, buf);
        return;
      } catch {
        /* missing or not audio (SPA fallback html): try next */
      }
    }
    packBuffers.set(kind, null);
  })();
}

function playPack(c: AudioContext, kind: SoundKind): boolean {
  if (!packBuffers.has(kind)) {
    loadPack(c, kind);
    return false;
  }
  const buf = packBuffers.get(kind);
  if (!buf) return false;
  const s = c.createBufferSource();
  s.buffer = buf;
  s.connect(master!);
  s.start();
  return true;
}

export function playSound(kind: SoundKind) {
  if (muted) return;
  const c = ac();
  if (!c || !master) return;
  if (playPack(c, kind)) return;
  const t = c.currentTime + 0.005;
  switch (kind) {
    case 'move':
      tok(c, t, 230, 0.55);
      break;
    case 'capture':
      tok(c, t, 200, 0.7, 1.4, 0.11);
      tok(c, t + 0.035, 260, 0.55, 1.7, 0.08);
      break;
    case 'check':
      tok(c, t, 230, 0.55);
      chime(c, t + 0.04, 1320, 0.07, 0.3);
      break;
    case 'castle':
      tok(c, t, 240, 0.5);
      tok(c, t + 0.13, 190, 0.55, 1, 0.1);
      break;
    case 'promote':
      tok(c, t, 230, 0.5);
      chime(c, t + 0.07, 660, 0.08, 0.3);
      chime(c, t + 0.15, 880, 0.08, 0.3);
      chime(c, t + 0.23, 1320, 0.07, 0.4);
      break;
    case 'game-end':
      for (const f of [196, 247, 294]) chime(c, t, f, 0.09, 1.1);
      break;
    case 'notify':
      tok(c, t, 150, 0.35, 0.6, 0.08);
      tok(c, t + 0.09, 150, 0.3, 0.6, 0.08);
      break;
  }
}

/** Review-feel sounds: pleasant chime for brilliant/great, soft thud for mistake/blunder. */
export function playClassification(cls: string) {
  if (muted) return;
  const k = cls.toLowerCase();
  const good = k === 'brilliant' || k === 'great';
  const bad = k === 'mistake' || k === 'blunder';
  if (!good && !bad) return;
  const c = ac();
  if (!c || !master) return;
  const t = c.currentTime + 0.005;
  if (good) {
    chime(c, t, 784, 0.1, 0.25);
    chime(c, t + 0.09, 1175, 0.1, 0.4);
  } else thud(c, t, k === 'blunder' ? 110 : 140, 0.35);
}
