// The audio graph, over any audio context, so the tests can render it offline with the production code.
import {
  BAND_Q,
  filtersOf,
  FLAT,
  headroomDb,
  toGain,
  type MasterSound,
  type Processing,
  type Tone,
} from '../core/sound.ts';
import type { OutputReading, StripReading, StripSettings } from './dsp.ts';
import type { READY, ToWorklet } from './worklet.ts';

export const WORKLET = 'worklet.js';
/** Long enough to hide a step, short enough to follow a slider. */
const GLIDE = 0.03;

export interface ChannelSettings {
  volume: number;
  muted: boolean;
  duck: number;
  processing: Processing;
}

/** A ramp starts at the event before it, however long ago that was, so each one gets a start of its own. */
function glide(param: AudioParam, value: number, now: number): void {
  const from = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(from, now);
  param.linearRampToValueAtTime(value, now + GLIDE);
}

/**
 * Headroom, then bass, eight bands and treble in series. The filters are always connected. At 0 dB each one
 * passes its input unchanged, so turning tone off and on never rebuilds anything.
 */
class ToneStage {
  readonly input: GainNode;
  readonly output: AudioNode;
  readonly nodes: AudioNode[];
  private readonly filters: BiquadFilterNode[];
  private readonly context: BaseAudioContext;
  constructor(context: BaseAudioContext, tone: Tone) {
    this.context = context;
    this.input = new GainNode(context, { gain: toGain(headroomDb(tone, context.sampleRate)) });
    this.filters = filtersOf(tone).map(
      ({ type, frequency, gain }) => new BiquadFilterNode(context, { type, frequency, gain, Q: BAND_Q }),
    );
    this.nodes = [this.input, ...this.filters];
    this.nodes.reduce((from, to) => from.connect(to));
    this.output = this.filters.at(-1) ?? this.input;
  }

  set(tone: Tone): void {
    const now = this.context.currentTime;
    glide(this.input.gain, toGain(headroomDb(tone, this.context.sampleRate)), now);
    filtersOf(tone).forEach(({ gain }, i) => {
      const filter = this.filters[i];
      if (filter) glide(filter.gain, gain, now);
    });
  }
}

/** How long a new processor may take to deliver its first block. */
const PATIENCE = 3000;

/**
 * One processor on the audio thread. If it throws, Chrome keeps the node and plays silence from it for good,
 * so the node is worthless from then on and its owner has to let go of whatever it was playing.
 */
class Stage<S, R> {
  readonly node: AudioWorkletNode;
  failed = false;
  private readonly first: Promise<void>;
  constructor(
    context: BaseAudioContext,
    name: string,
    processorOptions: object,
    on: { reading: (reading: R) => void; failed: () => void },
  ) {
    this.node = worklet(context, name, processorOptions);
    this.first = new Promise((resolve, reject) => {
      this.node.port.onmessage = ({ data }: MessageEvent<R | typeof READY>) =>
        data === 'ready' ? resolve() : on.reading(data);
      this.node.onprocessorerror = () => {
        if (this.failed) return;
        this.failed = true;
        reject(new Error(`${name} failed`));
        on.failed();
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
    balance: bypass ? 0 : p.balance,
    mono: p.mono && !bypass,
  };
}
const audibleTone = (s: { tone: Tone; bypass: boolean }) => (s.bypass ? FLAT : s.tone);

const nothing = () => undefined;

/** One tab: tone, then dynamics, sides and levels. Complete and running before it is given any sound. */
export class ChannelGraph {
  readonly output: AudioNode;
  private source: AudioNode | null = null;
  private readonly tone: ToneStage;
  private readonly strip: Stage<StripSettings, StripReading>;
  reading: StripReading | null = null;

  constructor(
    context: BaseAudioContext,
    settings: ChannelSettings,
    fade: number,
    onFailed: () => void = nothing,
  ) {
    this.tone = new ToneStage(context, audibleTone(settings.processing));
    this.strip = new Stage(context, 'alloy-strip', stripSettings(settings, fade), {
      reading: (reading) => (this.reading = reading),
      failed: onFailed,
    });
    this.output = this.strip.node;
    this.tone.output.connect(this.strip.node);
  }

  get failed(): boolean {
    return this.strip.failed;
  }

  ready(): Promise<void> {
    return this.strip.ready();
  }

  play(source: AudioNode): void {
    this.source = source;
    source.connect(this.tone.input);
  }

  set(settings: ChannelSettings, fade: number, toneChanged = true): void {
    if (toneChanged) this.tone.set(audibleTone(settings.processing));
    this.strip.send({ set: stripSettings(settings, fade) });
  }

  meter(metering: boolean): void {
    this.strip.send({ metering });
    if (!metering) this.reading = null;
  }

  dispose(): void {
    this.source?.disconnect();
    for (const node of this.tone.nodes) node.disconnect();
    this.strip.dispose();
  }
}

/** Where all tabs meet: shared tone, master level, and the limiter, which nothing can turn off. */
export class OutputGraph {
  readonly input: AudioNode;
  readonly output: AudioNode;
  private readonly tone: ToneStage;
  private readonly stage: Stage<number, OutputReading>;
  constructor(
    context: BaseAudioContext,
    level: number,
    sound: MasterSound,
    onReading: (reading: OutputReading) => void = nothing,
    onFailed: () => void = nothing,
  ) {
    this.tone = new ToneStage(context, audibleTone(sound));
    this.stage = new Stage(context, 'alloy-output', { level }, { reading: onReading, failed: onFailed });
    this.input = this.tone.input;
    this.output = this.stage.node;
    this.tone.output.connect(this.stage.node);
    this.stage.node.connect(context.destination);
  }

  ready(): Promise<void> {
    return this.stage.ready();
  }

  set(level: number, sound: MasterSound): void {
    this.tone.set(audibleTone(sound));
    this.stage.send({ set: level });
  }

  meter(metering: boolean): void {
    this.stage.send({ metering });
  }

  dispose(): void {
    for (const node of this.tone.nodes) node.disconnect();
    this.stage.dispose();
  }
}
