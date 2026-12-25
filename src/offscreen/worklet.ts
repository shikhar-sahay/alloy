// Runs on the browser's audio thread. Thin wrappers: the work is in dsp.ts.
import { Output, Strip, type OutputReading, type StripReading, type StripSettings } from './dsp.ts';

/** The part of the worklet scope that is used here. TypeScript has no types for it. */
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: never }) => AudioWorkletProcessor,
): void;

/** null ends the processor. metering starts and stops the readings. listen asks for one word at the first sound. */
export type ToWorklet<S> = { set: S } | { metering: boolean } | { listen: true } | null;
/** Sent once, after the first block came out. Only then is the processor known to work. */
export const READY = 'ready';
/** Sent once, when sound first arrives, and only while someone measures how long a start takes. */
export const HEARD = 'heard';

export interface StripOptions {
  id: number;
  settings: StripSettings;
}
export interface Levels {
  output: OutputReading;
  strips: (StripReading & { id: number })[];
}

/** Fifteen readings a second, and none unless someone is looking. */
const READING_FRAMES = Math.round(sampleRate / 15);

/** Every processor of the page shares this scope, so the output can read all strips and send one message. */
const strips = new Map<number, Strip>();
let metering = false;

abstract class Processor<S> extends AudioWorkletProcessor {
  private alive = true;
  private ready = false;
  private listening = false;
  protected abstract readonly unit: {
    set(settings: S): void;
    process(
      inL?: Float32Array,
      inR?: Float32Array,
      outL?: Float32Array,
      outR?: Float32Array,
      metering?: boolean,
    ): void;
  };
  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<ToWorklet<S>>) => {
      if (data === null) {
        this.alive = false;
        this.ended();
      } else if ('set' in data) this.unit.set(data.set);
      else if ('listen' in data) this.listening = true;
      else this.meter(data.metering);
    };
  }

  protected ended(): void {
    // Nothing to clean up, unless a kind of processor says otherwise.
  }
  protected meter(on: boolean): void {
    metering = on;
  }

  process([input]: Float32Array[][], [output]: Float32Array[][]): boolean {
    this.unit.process(input?.[0], input?.[1], output?.[0], output?.[1], metering);
    if (!this.ready) {
      this.ready = true;
      this.port.postMessage(READY);
    }
    if (this.listening && input?.[0]?.some((x) => x !== 0)) {
      this.listening = false;
      this.port.postMessage(HEARD);
    }
    return this.alive;
  }
}

registerProcessor(
  'alloy-strip',
  class extends Processor<StripSettings> {
    protected readonly unit: Strip;
    private readonly id: number;
    constructor({ processorOptions: { id, settings } }: { processorOptions: StripOptions }) {
      super();
      this.id = id;
      this.unit = new Strip(sampleRate, settings);
      strips.set(id, this.unit);
    }
    protected override ended(): void {
      strips.delete(this.id);
    }
  },
);

registerProcessor(
  'alloy-output',
  class extends Processor<number> {
    protected readonly unit: Output;
    private frames = 0;
    constructor({ processorOptions }: { processorOptions: { level: number } }) {
      super();
      this.unit = new Output(sampleRate, processorOptions.level);
    }
    private read(): Levels {
      return { output: this.unit.read(), strips: [...strips].map(([id, s]) => ({ id, ...s.read() })) };
    }
    protected override meter(on: boolean): void {
      super.meter(on);
      // Peaks from before belong to nobody.
      this.read();
      this.frames = 0;
    }
    override process(input: Float32Array[][], output: Float32Array[][]): boolean {
      const alive = super.process(input, output);
      this.frames += output[0]?.[0]?.length ?? 0;
      if (metering && this.frames >= READING_FRAMES) {
        this.port.postMessage(this.read());
        this.frames = 0;
      }
      return alive;
    }
  },
);
