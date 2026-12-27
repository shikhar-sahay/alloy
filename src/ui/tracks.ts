// What a text track is called, from what the page says about it.
import type { TrackInfo } from '../core/timedtext.ts';
import { count } from './copy.ts';

const languages = new Intl.DisplayNames([navigator.language, 'en'], { type: 'language', fallback: 'none' });
export function languageName(tag: string | null): string | null {
  try {
    return tag === null ? null : (languages.of(tag) ?? tag);
  } catch {
    return tag;
  }
}
const KINDS: Record<TrackInfo['kind'], string> = {
  subtitles: 'Subtitles',
  captions: 'Captions',
  descriptions: 'Descriptions',
  chapters: 'Chapters',
  metadata: 'Page data',
};
export const trackName = (t: TrackInfo, index: number) =>
  t.label ?? languageName(t.language) ?? `${KINDS[t.kind]} ${index + 1}`;

export function trackDetail(t: TrackInfo): string {
  const language = languageName(t.language);
  return [
    t.origin === 'file' ? 'Your file' : KINDS[t.kind],
    language !== null && language !== t.label
      ? language
      : language === null && t.origin === 'page' && 'language not given',
    t.cues !== null && t.cues > 0 && count(t.cues, 'segment'),
    t.state === 'loading' && 'loading',
    t.showing && 'on screen',
  ]
    .filter(Boolean)
    .join(', ');
}
