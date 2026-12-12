/** Move sounds synthesized with Web Audio (no audio files needed, works offline). */
let ctx: AudioContext | null = null;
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
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

const clickBuffers = new Map<string, AudioBuffer>();

function clickBuffer(c: AudioContext, freq: number, dur: number, noise: number): AudioBuffer {
  const key = `${c.sampleRate}:${freq}:${dur}:${noise}`;
  const hit = clickBuffers.get(key);
  if (hit) return hit;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const env = Math.exp((-i / n) * 7);
    d[i] = (Math.random() * 2 - 1) * noise * env + Math.sin((2 * Math.PI * freq * i) / c.sampleRate) * (1 - noise) * env;
  }
  clickBuffers.set(key, buf);
  return buf;
}

function click(c: AudioContext, t: number, freq: number, dur: number, gain: number, noise = 0.6) {
  const buf = clickBuffer(c, freq, dur, noise);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = freq * 4;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination);
  src.start(t);
}

function tone(c: AudioContext, t: number, freq: number, dur: number, gain: number) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export type SoundKind = 'move' | 'capture' | 'check' | 'castle';

export function soundFor(san: string): SoundKind {
  if (/[+#]/.test(san)) return 'check';
  if (/^O-O/.test(san)) return 'castle';
  if (san.includes('x')) return 'capture';
  return 'move';
}

export function playSound(kind: SoundKind) {
  if (muted) return;
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  if (kind === 'move') click(c, t, 300, 0.07, 0.5, 0.35);
  else if (kind === 'capture') {
    click(c, t, 220, 0.12, 0.8, 0.7);
    click(c, t + 0.02, 500, 0.06, 0.4, 0.8);
  } else if (kind === 'castle') {
    click(c, t, 300, 0.07, 0.5, 0.35);
    click(c, t + 0.11, 260, 0.08, 0.6, 0.35);
  } else {
    click(c, t, 260, 0.09, 0.6, 0.5);
    tone(c, t + 0.05, 880, 0.18, 0.15);
  }
}
