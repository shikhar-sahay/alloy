// The arithmetic behind the audio worklets. Plain classes over sample arrays, with no browser API, so the
// tests can run the exact production code on known signals and read every sample.
import {
  BOOST,
  boostDb,
  CEILING_DB,
  COMPRESSOR,
  LOUDNESS,
  toDb,
  toGain,
  type CompressorSettings,
} from '../core/sound.ts';

/** Moves in a straight line and lands exactly on its target, so a mute ends in real silence. */
export class Ramp {
  value: number;
  private target: number;
  private step = 0;
  private left = 0;
  constructor(value: number) {
    this.value = value;
    this.target = value;
  }

  to(target: number, samples: number): void {
    // Repeating a target must not restart its ramp, or a stream of equal updates would never arrive.
    if (target === this.target) return;
    this.target = target;
    this.left = Math.max(1, Math.round(samples));
    this.step = (target - this.value) / this.left;
  }

  get settled(): boolean {
    return this.left === 0;
  }

  next(): number {
    if (this.left > 0) {
      this.left--;
      this.value = this.left === 0 ? this.target : this.value + this.step;
    }
    return this.value;
  }
}

/**
 * Feed-forward compressor. Both sides share one gain, so the stereo image stays put. It only ever turns down
 * and adds no make-up gain. The gain is worked out every 16 samples and drawn as a line between them.
 */
const STEP = 16;
export class Compressor {
  private settings: CompressorSettings = { on: false, threshold: -30, ratio: 3 };
  private readonly rate: number;
  private readonly amount = new Ramp(0);
  private readonly attack: number;
  private readonly release: number;
  private peak = 0;
  private count = 0;
  private reduction = 0;
  private gain = 1;
  private slope = 0;
  constructor(rate: number) {
    this.rate = rate;
    this.attack = Math.exp(-STEP / (rate * COMPRESSOR.attack));
    this.release = Math.exp(-STEP / (rate * COMPRESSOR.release));
  }

  set(settings: CompressorSettings): void {
    this.settings = settings;
    this.amount.to(settings.on ? 1 : 0, (0.1 * this.rate) / STEP);
  }

  /** How far a steady level is turned down, in dB. */
  static curve(level: number, { threshold, ratio }: CompressorSettings): number {
    const over = level - threshold;
    const half = COMPRESSOR.knee / 2;
    const slope = 1 - 1 / ratio;
    if (over <= -half) return 0;
    if (over >= half) return over * slope;
    return (slope * (over + half) ** 2) / (2 * COMPRESSOR.knee);
  }

  next(level: number): number {
    if (level > this.peak) this.peak = level;
    if (++this.count === STEP) {
      const wanted = Compressor.curve(toDb(this.peak), this.settings) * this.amount.next();
      const smooth = wanted > this.reduction ? this.attack : this.release;
      this.reduction = wanted + (this.reduction - wanted) * smooth;
      if (this.reduction < 1e-4) this.reduction = 0;
      this.slope = (toGain(-this.reduction) - this.gain) / STEP;
      // Rounding leaves the gain a hair off 1, which nobody hears but which would keep it from ever resting.
      if (this.reduction === 0 && Math.abs(this.slope) < 1e-9) {
        this.slope = 0;
        this.gain = 1;
      }
      // Falls away slowly enough to bridge the zero crossings of a low note.
      this.peak *= 0.98;
      this.count = 0;
    }
    this.gain += this.slope;
    return this.gain;
  }

  /** Off, and done letting go, so that every further sample would be multiplied by exactly 1. */
  get idle(): boolean {
    return !this.settings.on && this.amount.settled && this.reduction === 0 && this.gain === 1;
  }

  get reductionDb(): number {
    return this.reduction;
  }
}

interface Coefficients {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}
/** The two filters of ITU-R BS.1770, worked out for any sample rate. */
function kWeighting(rate: number): [Coefficients, Coefficients] {
  const shelf = (() => {
    const k = Math.tan((Math.PI * 1681.974450955533) / rate);
    const q = 0.7071752369554196;
    const vh = 10 ** (3.999843853973347 / 20);
    const vb = vh ** 0.4996667741545416;
    const a0 = 1 + k / q + k * k;
    return {
      b0: (vh + (vb * k) / q + k * k) / a0,
      b1: (2 * (k * k - vh)) / a0,
      b2: (vh - (vb * k) / q + k * k) / a0,
      a1: (2 * (k * k - 1)) / a0,
      a2: (1 - k / q + k * k) / a0,
    };
  })();
  const k = Math.tan((Math.PI * 38.13547087602444) / rate);
  const q = 0.5003270373238773;
  const a0 = 1 + k / q + k * k;
  return [shelf, { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 }];
}

class Biquad {
  private z1 = 0;
  private z2 = 0;
  private readonly c: Coefficients;
  constructor(c: Coefficients) {
    this.c = c;
  }
  next(x: number): number {
    const { b0, b1, b2, a1, a2 } = this.c;
    const y = b0 * x + this.z1;
    this.z1 = b1 * x - a1 * y + this.z2;
    this.z2 = b2 * x - a2 * y;
    return y;
  }
}

/**
 * Estimates loudness the way BS.1770 does, over the last ten seconds instead of a whole programme. Windows
 * of 400 ms, one every 100 ms. Silence and the quiet parts between phrases do not count.
 */
export class LoudnessMeter {
  private readonly left: Biquad[];
  private readonly right: Biquad[];
  private readonly block: number;
  private sum = 0;
  private count = 0;
  private readonly recent: number[] = [];
  private readonly windows: number[] = [];
  constructor(rate: number) {
    const filters = kWeighting(rate);
    this.left = filters.map((c) => new Biquad(c));
    this.right = filters.map((c) => new Biquad(c));
    this.block = Math.round(rate / 10);
  }

  /** True each time another 100 ms has been heard. */
  add(l: number, r: number): boolean {
    for (const f of this.left) l = f.next(l);
    for (const f of this.right) r = f.next(r);
    this.sum += l * l + r * r;
    if (++this.count < this.block) return false;
    this.recent.push(this.sum / this.block);
    if (this.recent.length > 4) this.recent.shift();
    this.sum = 0;
    this.count = 0;
    if (this.recent.length === 4) {
      const power = mean(this.recent);
      if (lufs(power) > LOUDNESS.gate) this.windows.push(power);
      if (this.windows.length > 100) this.windows.shift();
    }
    return true;
  }

  /** Null until a second of real sound has been heard. */
  get value(): number | null {
    if (this.windows.length < 10) return null;
    const floor = mean(this.windows) / 10;
    return lufs(mean(this.windows.filter((p) => p >= floor)));
  }
}
const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const lufs = (power: number) => (power > 0 ? -0.691 + 10 * Math.log10(power) : -120);

/** How fast the correction may move, in dB per 100 ms. Down quickly, up slowly. */
const CUT_STEP = 0.8;
const LIFT_STEP = 0.2;

/** Turns a source down to the common loudness. It never turns one up. */
export class Normalizer {
  private meter: LoudnessMeter | null = null;
  private readonly rate: number;
  private readonly gain = new Ramp(1);
  private cut = 0;
  constructor(rate: number) {
    this.rate = rate;
  }

  set(on: boolean): void {
    if (on) this.meter ??= new LoudnessMeter(this.rate);
    else if (this.meter) {
      this.meter = null;
      this.cut = 0;
      this.gain.to(1, 0.5 * this.rate);
    }
  }

  next(l: number, r: number): number {
    if (this.meter?.add(l, r)) {
      const heard = this.meter.value;
      if (heard !== null) {
        const wanted = Math.min(LOUDNESS.maxCut, Math.max(0, heard - LOUDNESS.target));
        this.cut += Math.min(CUT_STEP, Math.max(-LIFT_STEP, wanted - this.cut));
        this.gain.to(toGain(-this.cut), 0.1 * this.rate);
      }
    }
    return this.gain.next();
  }

  get idle(): boolean {
    return this.meter === null && this.gain.settled && this.gain.value === 1;
  }

  get loudness(): number | null {
    return this.meter?.value ?? null;
  }
  get cutDb(): number {
    return this.cut;
  }
}

/** How fast a boost may change in dB per 100 ms: after the user asked, when the sound got loud, and on its own. */
const BOOST_PEAK = toGain(BOOST.peak);
const ASKED_STEP = 4;
const BACK_OFF_STEP = 12;
const RECOVER_STEP = 0.5;

/**
 * Brings quiet sound up, by no more than asked and never past BOOST.loudest. It listens to what comes in, so it
 * backs off within a tenth of a second when a quiet scene turns loud, and comes back over a few seconds.
 * Without a measurement it adds nothing: the first 100 ms of a sound always pass as they are.
 */
export class Booster {
  private readonly rate: number;
  private readonly block: number;
  private readonly gain = new Ramp(1);
  private readonly tamer: Compressor;
  private left: Biquad[] = [];
  private right: Biquad[] = [];
  private sum = 0;
  private count = 0;
  /** Power of the last three seconds, in blocks of 100 ms, without the silent ones. */
  private heard: number[] = [];
  private wanted = 0;
  private db = 0;
  /** The user asked for more a moment ago, and should hear it at once. */
  private asked = false;

  constructor(rate: number) {
    this.rate = rate;
    this.block = Math.round(rate / 10);
    this.tamer = new Compressor(rate);
  }

  set(wanted: number): void {
    if (wanted === this.wanted) return;
    if (this.wanted === 0) {
      this.left = kWeighting(this.rate).map((c) => new Biquad(c));
      this.right = kWeighting(this.rate).map((c) => new Biquad(c));
      this.heard = [];
      this.sum = this.count = 0;
    }
    this.asked = wanted > this.wanted;
    this.wanted = wanted;
    this.tamer.set({ ...BOOST.tame, on: wanted > 0 });
    if (this.db > wanted) this.move(wanted, 0.05);
  }

  private move(db: number, seconds: number): void {
    this.db = db;
    this.gain.to(toGain(db), seconds * this.rate);
  }

  /** The most this sound may be raised by right now, in dB. */
  private get room(): number {
    const { loudest, moment, instant } = BOOST;
    const recent = this.heard.slice(-4);
    return Math.max(
      0,
      Math.min(
        loudest - lufs(mean(this.heard)),
        loudest + moment - lufs(mean(recent)),
        loudest + instant - lufs(recent.at(-1) ?? 0),
      ),
    );
  }

  private listen(l: number, r: number): void {
    for (const f of this.left) l = f.next(l);
    for (const f of this.right) r = f.next(r);
    this.sum += l * l + r * r;
    if (++this.count < this.block) return;
    const power = this.sum / this.block;
    this.sum = this.count = 0;
    // In silence nothing is learned, so the boost waits where it is.
    if (lufs(power) <= LOUDNESS.gate) return;
    this.heard.push(power);
    if (this.heard.length > 30) this.heard.shift();
    const next = Math.min(this.wanted, this.room);
    const up = this.asked ? ASKED_STEP : RECOVER_STEP;
    this.move(this.db + Math.min(up, Math.max(-BACK_OFF_STEP, next - this.db)), 0.1);
    if (this.db >= next) this.asked = false;
  }

  /** The factor for this pair. */
  next(l: number, r: number): number {
    if (this.wanted > 0) this.listen(l, r);
    const gain = this.gain.next();
    const peak = Math.max(Math.abs(l), Math.abs(r));
    const tamed = gain * this.tamer.next(peak * gain);
    // Neither the loudness window nor the compressor's attack sees a new peak ahead of time.
    if (peak * tamed > BOOST_PEAK) return Math.max(1, BOOST_PEAK / peak);
    return Math.max(1, tamed);
  }

  get idle(): boolean {
    return this.wanted === 0 && this.gain.settled && this.gain.value === 1 && this.tamer.idle;
  }

  /** What it is adding now, in dB. */
  get addedDb(): number {
    return this.db;
  }
}

export interface StripSettings {
  /** The level of the tab, see MAX_LEVEL. */
  volume: number;
  muted: boolean;
  /** Attenuation while another tab has focus. Not a mute, and never stored as one. */
  duck: number;
  compressor: CompressorSettings;
  normalize: boolean;
  lift: number;
  balance: number;
  mono: boolean;
  /** Seconds that mute, unmute, focus and its release take. */
  fade: number;
}

export interface StripReading {
  peak: [number, number];
  /** dB the compressor is taking away. */
  reduction: number;
  loudness: number | null;
  /** dB the loudness correction is taking away. */
  cut: number;
  /** dB the boost is adding to quiet sound. */
  added: number;
}

const QUICK = 0.02;
/** A damaged sample from a page must not poison filters that remember. */
const sane = (x: number | undefined) => (x !== undefined && x > -1e3 && x < 1e3 ? x : 0);

function highest(samples: Float32Array, peak: number): number {
  for (const x of samples) {
    const size = x < 0 ? -x : x;
    if (size > peak) peak = size;
  }
  return peak;
}

/** Everything after a tab's equalizer: compressor, loudness, boost, mono, balance, and the three separate levels. */
export class Strip {
  private readonly rate: number;
  private readonly compressor: Compressor;
  private readonly normalizer: Normalizer;
  private readonly booster: Booster;
  private readonly volume: Ramp;
  private readonly mute: Ramp;
  private readonly duck: Ramp;
  private readonly mono: Ramp;
  private readonly left: Ramp;
  private readonly right: Ramp;
  private peakL = 0;
  private peakR = 0;
  private most = 0;

  constructor(rate: number, s: StripSettings) {
    this.rate = rate;
    this.compressor = new Compressor(rate);
    this.normalizer = new Normalizer(rate);
    this.booster = new Booster(rate);
    this.volume = new Ramp(Math.min(1, s.volume));
    this.mute = new Ramp(s.muted ? 0 : 1);
    this.duck = new Ramp(s.duck);
    this.mono = new Ramp(s.mono ? 1 : 0);
    this.left = new Ramp(Math.min(1, 1 - s.balance));
    this.right = new Ramp(Math.min(1, 1 + s.balance));
    this.set(s);
  }

  set(s: StripSettings): void {
    const quick = QUICK * this.rate;
    const fade = s.fade * this.rate;
    this.compressor.set(s.compressor);
    this.normalizer.set(s.normalize);
    this.booster.set(boostDb(s.volume) + s.lift);
    this.volume.to(Math.min(1, s.volume), quick);
    this.mute.to(s.muted ? 0 : 1, fade);
    this.duck.to(s.duck, fade);
    this.mono.to(s.mono ? 1 : 0, quick);
    this.left.to(Math.min(1, 1 - s.balance), quick);
    this.right.to(Math.min(1, 1 + s.balance), quick);
  }

  /** Nothing is moving and no effect is on, which is how a tab spends most of its time. */
  private get still(): boolean {
    return (
      this.compressor.idle &&
      this.normalizer.idle &&
      this.booster.idle &&
      this.volume.settled &&
      this.mute.settled &&
      this.duck.settled &&
      this.mono.settled &&
      this.left.settled &&
      this.right.settled
    );
  }

  process(
    inL?: Float32Array,
    inR?: Float32Array,
    outL?: Float32Array,
    outR?: Float32Array,
    metering = true,
  ): void {
    if (!outL || !outR) return;
    if (this.still) this.scale(outL, outR, inL, inR ?? inL);
    else this.shape(outL, outR, inL, inR ?? inL);
    if (!metering) return;
    this.peakL = highest(outL, this.peakL);
    this.peakR = highest(outR, this.peakR);
    this.most = Math.max(this.most, this.compressor.reductionDb);
  }

  /** The same sums as shape, in the same order, with every factor known beforehand. */
  private scale(outL: Float32Array, outR: Float32Array, inL?: Float32Array, inR?: Float32Array): void {
    const mix = this.mono.value;
    const left = this.left.value;
    const right = this.right.value;
    const level = this.volume.value * this.mute.value * this.duck.value;
    for (let i = 0; i < outL.length; i++) {
      const l = sane(inL?.[i]);
      const r = sane(inR?.[i]);
      const middle = (l + r) / 2;
      outL[i] = (l + (middle - l) * mix) * left * level;
      outR[i] = (r + (middle - r) * mix) * right * level;
    }
  }

  private shape(outL: Float32Array, outR: Float32Array, inL?: Float32Array, inR?: Float32Array): void {
    for (let i = 0; i < outL.length; i++) {
      let l = sane(inL?.[i]);
      let r = sane(inR?.[i]);
      const squeeze = this.compressor.next(Math.max(Math.abs(l), Math.abs(r)));
      l *= squeeze;
      r *= squeeze;
      const even = this.normalizer.next(l, r);
      const boost = this.booster.next(l * even, r * even);
      const mix = this.mono.next();
      const middle = (l + r) / 2;
      const level = even * boost * this.volume.next() * this.mute.next() * this.duck.next();
      l = (l + (middle - l) * mix) * this.left.next() * level;
      r = (r + (middle - r) * mix) * this.right.next() * level;
      outL[i] = l;
      outR[i] = r;
    }
  }

  /** The highest values since the last reading. */
  read(): StripReading {
    const reading: StripReading = {
      peak: [this.peakL, this.peakR],
      reduction: this.most,
      loudness: this.normalizer.loudness,
      cut: this.normalizer.cutDb,
      added: this.booster.addedDb,
    };
    this.peakL = this.peakR = this.most = 0;
    return reading;
  }
}

/** Look-ahead of the limiter. This is the delay that protection costs. */
export const LOOKAHEAD = 0.0015;
const RECOVERY = 0.08;

/**
 * The last thing before the speakers. It sees every peak 1.5 ms before it is played, so the gain is already
 * down when the peak arrives. No sample leaves above the ceiling. It works on samples: the wave a converter
 * draws between two samples can be higher, and nothing here says how loud a speaker is.
 */
export class Limiter {
  readonly ceiling = toGain(CEILING_DB);
  readonly delay: number;
  private readonly size: number;
  private readonly bufferL: Float32Array;
  private readonly bufferR: Float32Array;
  /** Gains waiting to be averaged, and a queue holding the smallest gain wanted in the window. */
  private readonly gains: Float64Array;
  private readonly wanted: Float64Array;
  private readonly times: Float64Array;
  private head = 0;
  private tail = 0;
  private at = 0;
  private now = 0;
  private sum: number;
  private held = 1;
  private readonly recovery: number;
  /** The gain used for the last sample. */
  gain = 1;

  constructor(rate: number) {
    this.size = Math.max(2, Math.ceil(rate * LOOKAHEAD));
    this.delay = this.size - 1;
    this.bufferL = new Float32Array(this.size);
    this.bufferR = new Float32Array(this.size);
    this.gains = new Float64Array(this.size).fill(1);
    this.wanted = new Float64Array(this.size + 1);
    this.times = new Float64Array(this.size + 1);
    this.sum = this.size;
    this.recovery = 1 - Math.exp(-1 / (rate * RECOVERY));
  }

  /** Takes one pair in, and leaves the delayed, limited pair in outL and outR. */
  outL = 0;
  outR = 0;
  next(l: number, r: number): void {
    const { size } = this;
    const peak = Math.max(Math.abs(l), Math.abs(r));
    const want = peak > this.ceiling ? this.ceiling / peak : 1;
    const ring = size + 1;
    // The queue only rises, so its front is always the smallest gain any sample in the window needs.
    while (this.head !== this.tail && (this.wanted[(this.tail + size) % ring] ?? 0) >= want)
      this.tail = (this.tail + size) % ring;
    this.wanted[this.tail] = want;
    this.times[this.tail] = this.now;
    this.tail = (this.tail + 1) % ring;
    if ((this.times[this.head] ?? 0) <= this.now - size) this.head = (this.head + 1) % ring;
    const lowest = this.wanted[this.head] ?? 1;
    this.held = lowest < this.held ? lowest : this.held + (lowest - this.held) * this.recovery;
    if (this.held > 1 - 1e-6) this.held = 1;

    // The average of a window turns the step into a slope that is complete when the peak comes out.
    this.sum += this.held - (this.gains[this.at] ?? 1);
    this.gains[this.at] = this.held;
    this.bufferL[this.at] = l;
    this.bufferR[this.at] = r;
    this.at = (this.at + 1) % size;
    if (this.at === 0) this.sum = this.gains.reduce((a, b) => a + b, 0);
    this.now++;
    const gain = Math.min(1, this.sum / size);
    this.gain = gain;
    const bound = this.ceiling;
    // Rounding can miss by a hair. This makes the promise exact and is otherwise never reached.
    this.outL = Math.min(bound, Math.max(-bound, (this.bufferL[this.at] ?? 0) * gain));
    this.outR = Math.min(bound, Math.max(-bound, (this.bufferR[this.at] ?? 0) * gain));
  }
}

export interface OutputReading {
  /** What reached the speakers. */
  peak: [number, number];
  /** The mix as it arrived at the limiter. Above 1, it would have clipped. */
  before: number;
  /** dB the limiter took away at most. */
  reduction: number;
}

/** Master level, then the limiter. */
export class Output {
  private readonly rate: number;
  private readonly level: Ramp;
  private readonly limiter: Limiter;
  private peakL = 0;
  private peakR = 0;
  private before = 0;
  private lowest = 1;
  constructor(rate: number, level: number) {
    this.rate = rate;
    this.level = new Ramp(level);
    this.limiter = new Limiter(rate);
  }

  set(level: number): void {
    this.level.to(level, QUICK * this.rate);
  }

  /** The limiter works on every sample of every block. metering decides only whether anyone keeps count. */
  process(
    inL?: Float32Array,
    inR?: Float32Array,
    outL?: Float32Array,
    outR?: Float32Array,
    metering = true,
  ): void {
    if (!outL || !outR) return;
    const { limiter } = this;
    for (let i = 0; i < outL.length; i++) {
      const level = this.level.next();
      const l = sane(inL?.[i]) * level;
      const r = sane((inR ?? inL)?.[i]) * level;
      limiter.next(l, r);
      outL[i] = limiter.outL;
      outR[i] = limiter.outR;
      if (!metering) continue;
      this.before = Math.max(this.before, Math.abs(l), Math.abs(r));
      this.peakL = Math.max(this.peakL, Math.abs(limiter.outL));
      this.peakR = Math.max(this.peakR, Math.abs(limiter.outR));
      this.lowest = Math.min(this.lowest, limiter.gain);
    }
  }

  read(): OutputReading {
    const reading: OutputReading = {
      peak: [this.peakL, this.peakR],
      before: this.before,
      reduction: this.lowest < 0.999 ? -toDb(this.lowest) : 0,
    };
    this.peakL = this.peakR = this.before = 0;
    this.lowest = 1;
    return reading;
  }
}
