// The audio graph, over any audio context, so the tests can render it offline with the production code.
import {
  BAND_Q,
  filtersOf,
  FLAT,
  headroomDb,
  isFlat,
  sameTone,
  toGain,
  type MasterSound,
  type Processing,
  type Tone,
} from '../core/sound.ts';
import type { StripSettings } from './dsp.ts';
import type { HEARD, Levels, READY, StripOptions, ToWorklet } from './worklet.ts';

export const WORKLET = 'worklet.js';
const nothing = () => undefined;
/** Long enough to hide a step, short enough to follow a slider. */
const GLIDE = 0.03;

export interface ChannelSettings {
  volume: number;
  muted: boolean;
  duck: number;
  processing: Processing;
}

/** A ramp starts at the event before it, however long ago that was, so each one gets a start of its own. */
function glide(param: AudioParam, value: number, start: number, from = param.value): void {
  param.cancelScheduledValues(0);
  param.setValueAtTime(from, start);
  param.linearRampToValueAtTime(value, start + GLIDE);
}

/** New connections reach the audio thread a few blocks late. Nothing may depend on them before this has passed. */
const LEAD = 0.02;
/** How long a flat tone has to last before its filters rest, so that a moving slider does not wake them again. */
const REST_AFTER = 0.5;

/**
 * Headroom, then bass, eight bands and treble in series. Ten filters cost more than everything else in the
 * graph, even at 0 dB, where each passes its input unchanged. So a flat tone goes around them:
 *
 *   input -> filters -> wet --+
 *   input ------------> dry --+-> next
 *
 * wet and dry always add up to 1 and are swapped only while the filters are flat or start from there, when both
 * ways carry the same sound: a filter at 0 dB repeats its input exactly. The filters are disconnected only after
 * wet has reached 0.
 */
class ToneStage {
  readonly input: GainNode;
  private readonly filters: BiquadFilterNode[];
  private readonly wet: GainNode;
  private readonly dry: GainNode;
  private readonly context: BaseAudioContext;
  private readonly next: AudioNode;
  private tone: Tone;
  /** Whether sound goes through the filters, and whether they are connected at all. */
  private filtering: boolean;
  private connected = false;
  /** What to do next on the way to rest, and the moment in the sound from which it is allowed. */
  private due: { at: number; step: () => void } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(context: BaseAudioContext, tone: Tone, next: AudioNode) {
    this.context = context;
    this.tone = tone;
    this.next = next;
    this.filtering = !isFlat(tone);
    this.input = new GainNode(context, { gain: toGain(headroomDb(tone, context.sampleRate)) });
    this.filters = filtersOf(tone).map(
      ({ type, frequency, gain }) => new BiquadFilterNode(context, { type, frequency, gain, Q: BAND_Q }),
    );
    this.wet = new GainNode(context, { gain: this.filtering ? 1 : 0 });
    this.dry = new GainNode(context, { gain: this.filtering ? 0 : 1 });
    [...this.filters, this.wet].reduce<AudioNode | null>((from, to) => (from?.connect(to), to), null);
    this.input.connect(this.dry).connect(next);
    if (this.filtering) this.connect();
  }

  set(tone: Tone): void {
    if (sameTone(tone, this.tone)) return;
    this.tone = tone;
    const now = this.context.currentTime;
    this.wait(null);
    let start = now;
    if (!isFlat(tone) && !this.filtering) {
      start += LEAD;
      this.connect();
      this.swap(true, start);
    }
    glide(this.input.gain, toGain(headroomDb(tone, this.context.sampleRate)), start);
    if (this.connected)
      filtersOf(tone).forEach(({ gain }, i) => {
        const filter = this.filters[i];
        if (filter) glide(filter.gain, gain, start);
      });
    if (isFlat(tone) && this.connected) this.rest(start + GLIDE + REST_AFTER);
  }

  /** Flat for a while: swap over, and disconnect the filters once nothing of them can be heard. */
  private rest(from: number): void {
    this.wait(from, () => {
      const start = this.context.currentTime;
      this.swap(false, start);
      this.wait(start + GLIDE + LEAD, () => {
        const [first] = this.filters;
        if (first) this.input.disconnect(first);
        this.wet.disconnect();
        this.connected = false;
      });
    });
  }

  private connect(): void {
    const [first] = this.filters;
    if (!first) return;
    // Connecting twice changes nothing, so a rest that was cut short needs no care.
    this.input.connect(first);
    this.wet.connect(this.next);
    this.connected = true;
  }

  private swap(filtering: boolean, start: number): void {
    this.filtering = filtering;
    const wet = this.wet.gain.value;
    glide(this.wet.gain, filtering ? 1 : 0, start, wet);
    glide(this.dry.gain, filtering ? 0 : 1, start, 1 - wet);
  }

  /** The clock of the sound decides, because the page's own timers know nothing of it. */
  private wait(at: number | null, step: () => void = nothing): void {
    clearTimeout(this.timer);
    this.due = at === null ? null : { at, step };
    if (at !== null)
      this.timer = setTimeout(() => this.settle(), Math.max(10, (at - this.context.currentTime) * 1000));
  }

  settle(): void {
    const { due } = this;
    if (!due) return;
    if (this.context.currentTime < due.at) {
      this.wait(due.at, due.step);
      return;
    }
    this.due = null;
    due.step();
  }

  get resting(): boolean {
    return !this.connected;
  }

  dispose(): void {
    this.wait(null);
    for (const node of [this.input, ...this.filters, this.wet, this.dry]) node.disconnect();
  }
}

/** How long a new processor may take to deliver its first block. */
const PATIENCE = 3000;

/**
 * One processor on the audio thread. If it throws, Chrome keeps the node and plays silence from it for good,
 * so the node is worthless from then on and its owner has to let go of whatever it was playing.
 */
class Stage<S> {
  readonly node: AudioWorkletNode;
  failed = false;
  private onHeard: () => void = nothing;
  private readonly first: Promise<void>;
  constructor(
    context: BaseAudioContext,
    name: string,
    processorOptions: object,
    onFailed: () => void,
    onLevels: (levels: Levels) => void = nothing,
  ) {
    this.node = worklet(context, name, processorOptions);
    this.first = new Promise((resolve, reject) => {
      this.node.port.onmessage = ({ data }: MessageEvent<Levels | typeof READY | typeof HEARD>) => {
        if (data === 'ready') resolve();
        else if (data === 'heard') this.onHeard();
        else onLevels(data);
      };
      this.node.onprocessorerror = () => {
        if (this.failed) return;
        this.failed = true;
        reject(new Error(`${name} failed`));
        onFailed();
      };
    });
    // Nobody may be waiting for it. The owner hears of a failure either way.
    this.first.catch(() => undefined);
  }

  /** Settles once the processor has really produced sound, or has failed to. */
  async ready(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('The audio processor did not start')), PATIENCE);
    });
    await Promise.race([this.first, late]).finally(() => clearTimeout(timer));
  }

  /** Calls back once, when the first sound has arrived. */
  listen(onHeard: () => void): void {
    this.onHeard = onHeard;
    this.send({ listen: true });
  }

  send(message: ToWorklet<S>): void {
    this.node.port.postMessage(message);
  }

  dispose(): void {
    this.send(null);
    this.node.port.onmessage = null;
    this.node.onprocessorerror = null;
    this.node.disconnect();
  }
}

function worklet(context: BaseAudioContext, name: string, processorOptions: object): AudioWorkletNode {
  return new AudioWorkletNode(context, name, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    // One-channel sound is put on both sides, and surround is folded down, before it gets here.
    channelCount: 2,
    channelCountMode: 'explicit',
    channelInterpretation: 'speakers',
    processorOptions,
  });
}

function stripSettings({ volume, muted, duck, processing: p }: ChannelSettings, fade: number): StripSettings {
  const { bypass } = p;
  return {
    volume,
    muted,
    duck,
    fade,
    compressor: { ...p.compressor, on: p.compressor.on && !bypass },
    normalize: p.normalize && !bypass,
    lift: bypass ? 0 : p.lift,
    balance: bypass ? 0 : p.balance,
    mono: p.mono && !bypass,
  };
}
const audibleTone = (s: { tone: Tone; bypass: boolean }) => (s.bypass ? FLAT : s.tone);

let made = 0;

/** One tab: tone, then dynamics, sides and levels. Complete and running before it is given any sound. */
export class ChannelGraph {
  readonly output: AudioNode;
  private source: AudioNode | null = null;
  private readonly tone: ToneStage;
  private readonly strip: Stage<StripSettings>;
  /** Tells this tab's readings from those of the others. */
  readonly id = ++made;

  constructor(
    context: BaseAudioContext,
    settings: ChannelSettings,
    fade: number,
    onFailed: () => void = nothing,
  ) {
    const options: StripOptions = { id: this.id, settings: stripSettings(settings, fade) };
    this.strip = new Stage(context, 'alloy-strip', options, onFailed);
    this.output = this.strip.node;
    this.tone = new ToneStage(context, audibleTone(settings.processing), this.strip.node);
  }

  get failed(): boolean {
    return this.strip.failed;
  }

  ready(): Promise<void> {
    return this.strip.ready();
  }

  play(source: AudioNode, onHeard?: () => void): void {
    this.source = source;
    if (onHeard) this.strip.listen(onHeard);
    source.connect(this.tone.input);
  }

  set(settings: ChannelSettings, fade: number, toneChanged = true): void {
    if (toneChanged) this.tone.set(audibleTone(settings.processing));
    this.strip.send({ set: stripSettings(settings, fade) });
  }

  /** True while no equalizer is running for this tab. */
  get resting(): boolean {
    return this.tone.resting;
  }

  /** Does now what a timer would do soon. For tests, whose sound runs faster than the clock. */
  settle(): void {
    this.tone.settle();
  }

  dispose(): void {
    this.source?.disconnect();
    this.tone.dispose();
    this.strip.dispose();
  }
}

/** Where all tabs meet: shared tone, master level, and the limiter, which nothing can turn off. */
export class OutputGraph {
  readonly input: AudioNode;
  readonly output: AudioNode;
  private readonly tone: ToneStage;
  private readonly stage: Stage<number>;
  constructor(
    context: BaseAudioContext,
    level: number,
    sound: MasterSound,
    onLevels: (levels: Levels) => void = nothing,
    onFailed: () => void = nothing,
  ) {
    this.stage = new Stage(context, 'alloy-output', { level }, onFailed, onLevels);
    this.tone = new ToneStage(context, audibleTone(sound), this.stage.node);
    this.input = this.tone.input;
    this.output = this.stage.node;
    this.stage.node.connect(context.destination);
  }

  ready(): Promise<void> {
    return this.stage.ready();
  }

  set(level: number, sound: MasterSound): void {
    this.tone.set(audibleTone(sound));
    this.stage.send({ set: level });
  }

  settle(): void {
    this.tone.settle();
  }

  /** Turns the readings of the mix and of every tab on or off. They arrive together. */
  meter(metering: boolean): void {
    this.stage.send({ metering });
  }

  dispose(): void {
    this.tone.dispose();
    this.stage.dispose();
  }
}
