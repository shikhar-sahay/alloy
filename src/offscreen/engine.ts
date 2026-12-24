import { AlloyError } from '../core/errors.ts';
import type { ChannelInfo, Mix } from '../core/messaging.ts';
import type { Processing } from '../core/sound.ts';
import type { OutputReading } from './dsp.ts';
import { ChannelGraph, OutputGraph, WORKLET } from './graph.ts';
import { MeterFeed, MIX, Spectrum } from './meters.ts';

interface Channel {
  info: ChannelInfo;
  stream: MediaStream;
  graph: ChannelGraph;
}

/**
 * Owns every captured stream. One context serves all tabs:
 *
 *   tab stream -> tone -> strip --+
 *   tab stream -> tone -> strip --+-> shared tone -> master level -> limiter -> output
 *
 * Tone is Chrome's own filters. A strip is compressor, loudness, mono, balance, then volume, mute and focus.
 * The limiter is part of the only way out, so no setting and no number of tabs can get around it.
 *
 * Capture silences the tab until its audio is routed here, and stopping the tracks hands it back. So every
 * failure path stops the tracks first.
 */
export class AudioEngine {
  private context: AudioContext | null = null;
  private output: OutputGraph | null = null;
  private starting: Promise<void> | null = null;
  private mix: Mix | null = null;
  private readonly channels = new Map<number, Channel>();
  private readonly onEnded: (tabId: number) => void;
  private readonly feed = new MeterFeed((spectrum, watching) => this.watch(spectrum, watching));
  private metering = false;
  private spectrum: Spectrum | null = null;

  constructor(onEnded: (tabId: number) => void) {
    this.onEnded = onEnded;
  }

  /** Brings the whole output up, protection included, before any tab is touched. If it cannot, none is. */
  async prepare(mix: Mix): Promise<void> {
    this.mix = mix;
    this.starting ??= this.open(mix).catch((error: unknown) => {
      this.starting = null;
      throw error;
    });
    await this.starting;
    this.setMix(mix);
    if (this.context?.state !== 'running') await this.context?.resume();
  }

  private async open(mix: Mix): Promise<void> {
    const context = new AudioContext({ latencyHint: 'interactive' });
    try {
      await context.audioWorklet.addModule(WORKLET);
      this.output = new OutputGraph(context, mix.level, mix.sound, (reading) => this.report(reading));
      this.context = context;
    } catch (error) {
      await context.close().catch(() => undefined);
      throw error;
    }
  }

  async attach(info: ChannelInfo, streamId: string): Promise<void> {
    const { tabId } = info;
    if (this.channels.has(tabId)) throw new AlloyError('already-captured');
    const stream = await openTabStream(streamId);
    try {
      const { context, output, mix } = this;
      if (!context || !output || !mix)
        throw new AlloyError('capture-failed', 'The audio output is not ready');
      const graph = new ChannelGraph(context, context.createMediaStreamSource(stream), info, mix.fade);
      graph.output.connect(output.input);
      graph.meter(this.metering);
      this.channels.set(tabId, { info: { ...info }, stream, graph });
      for (const track of stream.getTracks()) {
        track.onended = () => {
          this.detach(tabId);
          this.onEnded(tabId);
        };
      }
    } catch (error) {
      stopTracks(stream);
      throw error;
    }
  }

  detach(tabId: number): void {
    const channel = this.channels.get(tabId);
    if (!channel) return;
    this.channels.delete(tabId);
    stopTracks(channel.stream);
    if (this.spectrum?.of === tabId) this.analyse(null);
    channel.graph.dispose();
  }

  setVolume(tabId: number, volume: number): void {
    this.apply(tabId, { volume });
  }

  setMuted(tabId: number, muted: boolean): void {
    this.apply(tabId, { muted });
  }

  setDuck(tabId: number, duck: number): void {
    this.apply(tabId, { duck });
  }

  setSound(tabId: number, processing: Processing): void {
    this.apply(tabId, { processing });
  }

  setMix(mix: Mix): void {
    this.mix = mix;
    this.output?.set(mix.level, mix.sound);
  }

  list(): ChannelInfo[] {
    return [...this.channels.values()].map((c) => c.info);
  }

  private apply(tabId: number, change: Partial<ChannelInfo>): void {
    const channel = this.channels.get(tabId);
    if (!channel || !this.mix) throw new AlloyError('not-captured');
    Object.assign(channel.info, change);
    channel.graph.set(channel.info, this.mix.fade, change.processing !== undefined);
  }

  private watch(spectrum: number | null, watching: boolean): void {
    if (watching !== this.metering) {
      this.metering = watching;
      this.output?.meter(watching);
      for (const { graph } of this.channels.values()) graph.meter(watching);
    }
    this.analyse(spectrum);
  }

  private analyse(of: number | null): void {
    if (this.spectrum?.of === (of ?? undefined)) return;
    this.spectrum?.dispose();
    this.spectrum = null;
    const from =
      of === MIX ? this.output?.output : of === null ? undefined : this.channels.get(of)?.graph.output;
    if (this.context && from && of !== null) this.spectrum = new Spectrum(this.context, from, of);
  }

  private report(output: OutputReading): void {
    if (!this.metering) return;
    this.feed.send({
      type: 'levels',
      output,
      channels: [...this.channels].flatMap(([tabId, { graph }]) =>
        graph.reading ? [{ tabId, ...graph.reading }] : [],
      ),
      spectrum: this.spectrum?.read() ?? null,
    });
  }
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}

async function openTabStream(streamId: string): Promise<MediaStream> {
  // Chrome's own constraint format, which the standard type does not describe.
  const audio = {
    mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId },
  } as MediaTrackConstraints;
  const stream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
  if (stream.getAudioTracks().length > 0) return stream;
  stopTracks(stream);
  throw new AlloyError('capture-failed', 'The tab gave no audio');
}
