// Puts the production audio graph on a page, so a test can render it offline with Chrome's own filters.
import { MAX_DB, FLAT, NEUTRAL, NEUTRAL_MASTER, responseDb } from '../../src/core/sound.ts';
import { ChannelGraph, OutputGraph } from '../../src/offscreen/graph.ts';

const api = { ChannelGraph, OutputGraph, FLAT, MAX_DB, NEUTRAL, NEUTRAL_MASTER, responseDb };
export type GraphApi = typeof api;
(globalThis as { alloyGraph?: GraphApi }).alloyGraph = api;
