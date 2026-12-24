import {
  findProfile,
  isActiveSound,
  isFlat,
  sameTone,
  type Processing,
  type Profile,
  type Tone,
} from '../core/sound.ts';

/** The name of a curve as the user knows it, and whether it has been changed since. */
export function nameTone(tone: Tone, id: string | null, profiles: readonly Profile[]) {
  const chosen = findProfile(profiles, id);
  if (!chosen) return { profile: null, changed: false, name: isFlat(tone) ? 'Flat' : 'Your own' };
  const changed = !sameTone(chosen.tone, tone);
  return { profile: chosen, changed, name: changed ? `${chosen.name}, changed` : chosen.name };
}

/** Everything that shapes a tab's sound, in a few words. Empty when nothing does. */
export function describeSound(p: Processing, profiles: readonly Profile[]): string {
  if (p.bypass) return 'Bypassed';
  if (!isActiveSound(p)) return '';
  return [
    !isFlat(p.tone) && nameTone(p.tone, p.profile, profiles).name,
    p.compressor.on && 'compressed',
    p.normalize && 'evened out',
    p.mono && 'mono',
    p.balance !== 0 && 'off center',
  ]
    .filter(Boolean)
    .join(', ');
}
