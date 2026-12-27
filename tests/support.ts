import {
  EMPTY_STATE,
  type AlloyState,
  type CaptureSession,
  type ElementState,
  type FrameState,
  type TabState,
} from '../src/core/model.ts';
import { NEUTRAL } from '../src/core/sound.ts';

export const element = (change: Partial<ElementState> = {}): ElementState => ({
  mediaId: 'm1',
  kind: 'audio',
  hasSource: true,
  errorCode: null,
  ready: true,
  paused: true,
  ended: false,
  muted: false,
  rate: 1,
  pitch: true,
  loop: false,
  range: null,
  look: null,
  step: null,
  visible: false,
  activeAt: 0,
  advancing: true,
  time: 0,
  at: 0,
  duration: 100,
  seekable: [{ start: 0, end: 100 }],
  pip: 'none',
  textTracks: [],
  textBlock: null,
  layer: null,
  saving: { block: 'stream', stream: 'pieces', files: [] },
  ...change,
});

export const frame = (elements: ElementState[], change: Partial<FrameState> = {}): FrameState => ({
  frameId: 0,
  documentId: 'D1',
  observedAt: 0,
  title: null,
  artist: null,
  artwork: null,
  elements,
  tracks: { previous: false, next: false },
  ...change,
});

export const tab = (tabId: number, change: Partial<TabState> = {}): TabState => ({
  tabId,
  windowId: 1,
  origin: 'https://a.test',
  title: `Tab ${tabId}`,
  incognito: false,
  audible: false,
  muted: false,
  activeAt: 0,
  frames: [],
  notice: null,
  ...change,
});

export const session = (tabId: number, change: Partial<CaptureSession> = {}): CaptureSession => ({
  tabId,
  origin: 'https://a.test',
  status: 'active',
  volume: 1,
  muted: false,
  duck: 1,
  processing: NEUTRAL,
  ...change,
});

export const state = (change: Partial<AlloyState> = {}): AlloyState => ({ ...EMPTY_STATE, ...change });
