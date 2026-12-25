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

/** null ends the processor. metering starts and stops the readings. */
export type ToWorklet<S> = { set: S } | { metering: boolean } | null;

/** Sent once, after the first block came out. Only then is the processor known to work. */
export const READY = 'ready';

/** Twenty readings a second, and none unless someone is looking. */
const READING_FRAMES = Math.round(sampleRate / 20);

interface Unit<S, R> {
  set(settings: S): void;
  process(inL?: Float32Array, inR?: Float32Array, outL?: Float32Array, outR?: Float32Array): void;
  read(): R;
}

abstract class Processor<S, R extends StripReading | OutputReading> extends AudioWorkletProcessor {
  private alive = true;
  private ready = false;
  private metering = false;
  private frames = 0;
  protected abstract readonly unit: Unit<S, R>;
  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<ToWorklet<S>>) => {
      if (data === null) this.alive = false;
      else if ('set' in data) this.unit.set(data.set);
      else {
        this.metering = data.metering;
        this.unit.read();
      }
    };
  }

  process([input]: Float32Array[][], [output]: Float32Array[][]): boolean {
    this.unit.process(input?.[0], input?.[1], output?.[0], output?.[1]);
    if (!this.ready) {
      this.ready = true;
      this.port.postMessage(READY);
    }
    this.frames += output?.[0]?.length ?? 0;
    if (this.metering && this.frames >= READING_FRAMES) {
      this.port.postMessage(this.unit.read());
      this.frames = 0;
    }
    return this.alive;
  }
}

registerProcessor(
  'alloy-strip',
  class extends Processor<StripSettings, StripReading> {
    protected readonly unit: Strip;
    constructor({ processorOptions }: { processorOptions: StripSettings }) {
      super();
      this.unit = new Strip(sampleRate, processorOptions);
    }
  },
);

registerProcessor(
  'alloy-output',
  class extends Processor<number, OutputReading> {
    protected readonly unit: Output;
    constructor({ processorOptions }: { processorOptions: { level: number } }) {
      super();
      this.unit = new Output(sampleRate, processorOptions.level);
    }
  },
);
