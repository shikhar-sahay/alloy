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
import type { ToWorklet } from './worklet.ts';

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

function worklet<S>(context: BaseAudioContext, name: string, processorOptions: object) {
  const node = new AudioWorkletNode(context, name, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    // One-channel sound is put on both sides, and surround is folded down, before it gets here.
    channelCount: 2,
    channelCountMode: 'explicit',
    channelInterpretation: 'speakers',
    processorOptions,
  });
  return { node, send: (message: ToWorklet<S>) => node.port.postMessage(message) };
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

/** One tab: tone, then dynamics, sides and levels. */
export class ChannelGraph {
  readonly output: AudioNode;
  private readonly source: AudioNode;
  private readonly tone: ToneStage;
  private readonly strip: ReturnType<typeof worklet<StripSettings>>;
  reading: StripReading | null = null;

  constructor(context: BaseAudioContext, source: AudioNode, settings: ChannelSettings, fade: number) {
    this.source = source;
    this.tone = new ToneStage(context, audibleTone(settings.processing));
    this.strip = worklet(context, 'alloy-strip', stripSettings(settings, fade));
    this.output = this.strip.node;
    source.connect(this.tone.input);
    this.tone.output.connect(this.strip.node);
    this.strip.node.port.onmessage = ({ data }: MessageEvent<StripReading>) => (this.reading = data);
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
    this.strip.send(null);
    this.strip.node.port.onmessage = null;
    for (const node of [this.source, ...this.tone.nodes, this.strip.node]) node.disconnect();
  }
}

/** Where all tabs meet: shared tone, master level, and the limiter, which nothing can turn off. */
export class OutputGraph {
  readonly input: AudioNode;
  readonly output: AudioNode;
  private readonly tone: ToneStage;
  private readonly stage: ReturnType<typeof worklet<number>>;
  constructor(
    context: BaseAudioContext,
    level: number,
    sound: MasterSound,
    onReading?: (reading: OutputReading) => void,
  ) {
    this.tone = new ToneStage(context, audibleTone(sound));
    this.stage = worklet(context, 'alloy-output', { level });
    this.input = this.tone.input;
    this.output = this.stage.node;
    this.tone.output.connect(this.stage.node);
    this.stage.node.connect(context.destination);
    this.stage.node.port.onmessage = ({ data }: MessageEvent<OutputReading>) => onReading?.(data);
  }

  set(level: number, sound: MasterSound): void {
    this.tone.set(audibleTone(sound));
    this.stage.send({ set: level });
  }

  meter(metering: boolean): void {
    this.stage.send({ metering });
  }
}
