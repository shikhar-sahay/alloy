import {
  isWatch,
  METER_CHANNEL,
  MIX,
  SPECTRUM,
  SPECTRUM_BANDS,
  WATCH_TIMEOUT,
  type isMeterFrame,
} from '../core/meters.ts';
import { logSpace } from '../core/sound.ts';
import type { Checked } from '../core/validate.ts';

type Frame = Checked<typeof isMeterFrame>;

interface Viewer {
  spectrum: number | null;
  timer: ReturnType<typeof setTimeout>;
}

/** Tells the engine when someone is looking, and passes on what it measures. Keeps nothing. */
export class MeterFeed {
  private readonly channel = new BroadcastChannel(METER_CHANNEL);
  /** Open views, the one that last asked for other frequencies at the end. Its wish counts. */
  private readonly viewers = new Map<string, Viewer>();
  private readonly onWatch: (spectrum: number | null, watching: boolean) => void;
  constructor(onWatch: (spectrum: number | null, watching: boolean) => void) {
    this.onWatch = onWatch;
    this.channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (!isWatch(data)) return;
      const { view, watching, spectrum } = data;
      const known = this.viewers.get(view);
      clearTimeout(known?.timer);
      if (!watching) {
        this.forget(view);
        return;
      }
      // Repeating a wish keeps its place, or two views would take the analyser from each other every second.
      if (known?.spectrum !== spectrum) this.viewers.delete(view);
      this.viewers.set(view, { spectrum, timer: setTimeout(() => this.forget(view), WATCH_TIMEOUT) });
      this.tell();
    };
  }

  private forget(view: string): void {
    this.viewers.delete(view);
    this.tell();
  }

  private tell(): void {
    const wishes = [...this.viewers.values()].flatMap((v) => v.spectrum ?? []);
    this.onWatch(wishes.at(-1) ?? null, this.viewers.size > 0);
  }

  send(frame: Frame): void {
    this.channel.postMessage(frame);
  }
}

/** The analyser's window and its split into two halves make a tone read this much too low, in dB. */
const WINDOW_LOSS = 13.56;

/** Frequencies of one signal. Connected only while a view shows them. */
export class Spectrum {
  readonly of: number;
  private readonly node: AnalyserNode;
  private readonly from: AudioNode;
  private readonly bins: Float32Array<ArrayBuffer>;
  private readonly edges: number[];
  constructor(context: BaseAudioContext, from: AudioNode, of: number) {
    this.of = of;
    this.from = from;
    this.node = new AnalyserNode(context, { fftSize: 4096, smoothingTimeConstant: 0.36 });
    this.bins = new Float32Array(this.node.frequencyBinCount);
    const perBin = context.sampleRate / this.node.fftSize;
    this.edges = logSpace(SPECTRUM.from, SPECTRUM.to, SPECTRUM_BANDS + 1).map((hz) => hz / perBin);
    from.connect(this.node);
  }

  read(): { of: number; bands: number[] } {
    this.node.getFloatFrequencyData(this.bins);
    const bands = Array.from({ length: SPECTRUM_BANDS }, (_, i) => {
      const first = Math.round(this.edges[i] ?? 0);
      const last = Math.max(first + 1, Math.round(this.edges[i + 1] ?? 0));
      return Math.max(-120, Math.max(...this.bins.subarray(first, last)) + WINDOW_LOSS);
    });
    return { of: this.of, bands };
  }

  dispose(): void {
    this.from.disconnect(this.node);
  }
}
export { MIX };
