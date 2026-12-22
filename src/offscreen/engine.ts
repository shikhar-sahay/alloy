import { AlloyError } from '../core/errors.ts';

export interface ChannelInfo {
  tabId: number;
  origin: string;
  volume: number;
  muted: boolean;
}

interface Channel {
  info: ChannelInfo;
  stream: MediaStream;
  nodes: AudioNode[];
  level: GainNode;
}

/** Time constant for level changes. Long enough to avoid clicks, short enough to feel immediate. */
const RAMP_SECONDS = 0.015;

/**
 * Owns every captured stream. One context serves all tabs:
 *
 *   tab stream -> [inserts] -> level --+
 *   tab stream -> [inserts] -> level --+-> master -> output
 *
 * Inserts is where equalization, compression, metering and the like go. A limiter belongs between master
 * and output, and has to exist before any level is allowed above 1.
 *
 * Capture silences the tab until its audio is routed here, and stopping the tracks hands it back. So every
 * failure path stops the tracks first.
 */
export class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly channels = new Map<number, Channel>();
  private readonly onEnded: (tabId: number) => void;

  constructor(onEnded: (tabId: number) => void) {
    this.onEnded = onEnded;
  }

  /** Brings the output up before any tab is touched. */
  async prepare(master: number): Promise<void> {
    if (!this.context || !this.master) {
      this.context = new AudioContext({ latencyHint: 'interactive' });
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);
    }
    this.master.gain.value = master;
    if (this.context.state !== 'running') await this.context.resume();
  }

  async attach(info: ChannelInfo, streamId: string): Promise<void> {
    const { tabId } = info;
    if (this.channels.has(tabId)) throw new AlloyError('already-captured');
    const stream = await openTabStream(streamId);
    try {
      const { context, master } = this;
      if (!context || !master) throw new AlloyError('capture-failed', 'The audio output is not ready');
      const level = context.createGain();
      level.gain.value = info.muted ? 0 : info.volume;
      const inserts: AudioNode[] = [];
      const nodes = [context.createMediaStreamSource(stream), ...inserts, level];
      nodes.forEach((node, i) => node.connect(nodes[i + 1] ?? master));
      this.channels.set(tabId, { info: { ...info }, stream, nodes, level });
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
    for (const node of channel.nodes) node.disconnect();
  }

  setVolume(tabId: number, volume: number): void {
    this.apply(tabId, { volume });
  }

  setMuted(tabId: number, muted: boolean): void {
    this.apply(tabId, { muted });
  }

  setMaster(master: number): void {
    this.ramp(this.master, master);
  }

  list(): ChannelInfo[] {
    return [...this.channels.values()].map((c) => c.info);
  }

  private apply(tabId: number, change: Partial<Pick<ChannelInfo, 'volume' | 'muted'>>): void {
    const channel = this.channels.get(tabId);
    if (!channel) throw new AlloyError('not-captured');
    Object.assign(channel.info, change);
    this.ramp(channel.level, channel.info.muted ? 0 : channel.info.volume);
  }

  private ramp(node: GainNode | null, value: number): void {
    if (node && this.context) node.gain.setTargetAtTime(value, this.context.currentTime, RAMP_SECONDS);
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
