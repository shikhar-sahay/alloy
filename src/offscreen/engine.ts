import { AlloyError } from '../core/errors.ts';
import type { ChannelInfo, Mix } from '../core/messaging.ts';
import type { Processing } from '../core/sound.ts';
import { isTiming, mark, markFirst } from '../core/timing.ts';
import { ChannelGraph, OutputGraph, WORKLET } from './graph.ts';
import { MeterFeed, MIX, Spectrum } from './meters.ts';
import type { Levels } from './worklet.ts';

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
 * Tone is Chrome's own filters. A strip is compressor, loudness, boost, mono, balance, then volume, mute and focus.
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
  private odd = false;

  constructor(onEnded: (tabId: number) => void) {
    this.onEnded = onEnded;
  }

  /**
   * Brings the whole output up, protection included, before any tab is touched. If it cannot, none is. After a
   * failure this builds everything again, so no tab ever joins an output that has stopped working.
   */
  async prepare(mix: Mix): Promise<void> {
    markFirst('prepare');
    this.mix = mix;
    this.starting ??= this.open(mix).catch((error: unknown) => {
      this.starting = null;
      throw error;
    });
    await this.starting;
    if (!this.output) throw new AlloyError('capture-failed', 'The audio output stopped working');
    this.setMix(mix);
    if (this.context?.state !== 'running') await this.context?.resume();
  }

  private async open(mix: Mix): Promise<void> {
    const context = new AudioContext({ latencyHint: 'interactive' });
    try {
      await context.audioWorklet.addModule(WORKLET);
      mark('worklet loaded');
      const output: OutputGraph = new OutputGraph(
        context,
        mix.level,
        mix.sound,
        (levels) => this.report(levels),
        () => this.outputFailed(output),
      );
      if (context.state !== 'running') await context.resume();
      mark('context running');
      await output.ready();
      mark('output proven');
      output.meter(this.metering);
      this.output = output;
      this.context = context;
    } catch (error) {
      await context.close().catch(() => undefined);
      throw error;
    }
  }

  async attach(info: ChannelInfo, streamId: string): Promise<void> {
    const { tabId } = info;
    if (this.channels.has(tabId)) throw new AlloyError('already-captured');
    const { context, output, mix } = this;
    if (!context || !output || !mix) throw new AlloyError('capture-failed', 'The audio output is not ready');
    // The tab falls silent when its stream opens, so its own part of the graph is running by then.
    const graph: ChannelGraph = new ChannelGraph(context, info, mix.fade, () =>
      this.stripFailed(tabId, graph),
    );
    let stream: MediaStream | null = null;
    try {
      graph.output.connect(output.input);
      mark('strip made');
      await graph.ready();
      mark('strip proven');
      stream = await openTabStream(streamId);
      mark('stream open');
      // Either part can fail while the stream is opening. A failed one would swallow the tab's sound.
      if (graph.failed || this.output !== output)
        throw new AlloyError('capture-failed', 'The audio graph stopped working');
      graph.play(context.createMediaStreamSource(stream), isTiming() ? () => mark('heard') : undefined);
      mark('connected');
    } catch (error) {
      if (stream) stopTracks(stream);
      graph.dispose();
      throw error;
    }
    this.channels.set(tabId, { info: { ...info }, stream, graph });
    for (const track of stream.getTracks()) track.onended = () => this.lose(tabId);
  }

  /** Gives one tab back because its sound can no longer pass, and says so. */
  private lose(tabId: number): void {
    if (!this.channels.has(tabId)) return;
    this.detach(tabId);
    this.onEnded(tabId);
  }

  /** The error may arrive after the tab was released, or even managed again, so the graph has to match. */
  private stripFailed(tabId: number, graph: ChannelGraph): void {
    if (this.channels.get(tabId)?.graph === graph) this.lose(tabId);
  }

  /**
   * Every tab goes back to Chrome, which plays it as usual. Nothing is routed around the limiter, and nothing
   * starts again by itself: the next tab the user turns on gets a new output.
   */
  private outputFailed(output: OutputGraph): void {
    if (this.output !== output) return;
    const { context } = this;
    this.output = this.context = this.starting = null;
    this.metering = false;
    this.analyse(null);
    for (const tabId of [...this.channels.keys()]) this.lose(tabId);
    output.dispose();
    void context?.close().catch(() => undefined);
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

  private report({ output, strips }: Levels): void {
    if (!this.metering) return;
    // A strip that was just released may still be in this message. Only tabs that are managed now count.
    const channels = [...this.channels].flatMap(([tabId, { graph }]) =>
      strips
        .filter((s) => s.id === graph.id)
        .map(({ peak, reduction, loudness, cut, added }) => ({
          tabId,
          peak,
          reduction,
          loudness,
          cut,
          added,
        })),
    );
    // Bars need no more than half the rate of the peaks, and each one costs a Fourier transform.
    this.odd = !this.odd;
    const spectrum = this.odd ? (this.spectrum?.read() ?? null) : null;
    this.feed.send({ type: 'levels', output, channels, spectrum });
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
