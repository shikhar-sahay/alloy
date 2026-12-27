import { useId, useRef, useState, type CSSProperties } from 'react';
import { MIX, SPECTRUM, SPECTRUM_BANDS } from '../../core/meters.ts';
import {
  BANDS,
  FLAT,
  headroomDb,
  isFlat,
  logSpace,
  MAX_DB,
  MAX_NAME,
  PRESETS,
  responseDb,
  type Tone,
} from '../../core/sound.ts';
import { formatDb } from '../copy.ts';
import { useMeters } from '../meters.ts';
import { nameTone } from '../sound.ts';
import { useAlloy, useDraft } from '../store.ts';
import { Button, CenterFader } from './controls.tsx';

const WIDTH = 300;
const HEIGHT = 84;
const REACH = 15;
const RANGE = { from: 20, to: 20_000 };
const x = (hz: number) => (Math.log(hz / RANGE.from) / Math.log(RANGE.to / RANGE.from)) * WIDTH;
const y = (db: number) => HEIGHT / 2 - (Math.max(-REACH, Math.min(REACH, db)) / REACH) * (HEIGHT / 2 - 2);
const POINTS = logSpace(RANGE.from, RANGE.to, 121);
const EDGES = logSpace(SPECTRUM.from, SPECTRUM.to, SPECTRUM_BANDS + 1);
const hertz = (hz: number) => (hz < 1000 ? `${hz}` : `${hz / 1000}k`);

/** The curve comes from the same formulas as the filters, and the bars behind it are the sound itself. */
function ToneGraph({ tone, bypass, of }: { tone: Tone; bypass: boolean; of: number }) {
  const bars = useRef<SVGGElement>(null);
  useMeters((frame) => {
    // The bars come at half the rate of the levels.
    if (frame && !frame.spectrum) return;
    const live = frame?.spectrum?.of === of ? frame.spectrum.bands : [];
    bars.current?.childNodes.forEach((bar, i) => {
      const height = Math.max(0, Math.min(1, ((live[i] ?? -120) + 80) / 80)) * HEIGHT;
      (bar as SVGRectElement).setAttribute('height', height.toFixed(1));
      (bar as SVGRectElement).setAttribute('y', (HEIGHT - height).toFixed(1));
    });
  }, of);
  const line = POINTS.map((hz) => `${x(hz).toFixed(1)},${y(responseDb(tone, hz)).toFixed(1)}`).join(' ');
  return (
    <svg
      className={bypass ? 'tone-graph off' : 'tone-graph'}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Tone curve${bypass ? ', bypassed' : ''}: ${[100, 1000, 10_000]
        .map((hz) => `${formatDb(Math.round(responseDb(tone, hz)))} at ${hertz(hz)} hertz`)
        .join(', ')}. The bars behind it show the sound by frequency.`}
    >
      <g ref={bars} className="tone-bars">
        {EDGES.slice(0, -1).map((hz, i) => (
          <rect key={hz} x={x(hz) + 0.5} width={x(EDGES[i + 1] ?? hz) - x(hz) - 1} y={HEIGHT} height={0} />
        ))}
      </g>
      <line x1={0} x2={WIDTH} y1={HEIGHT / 2} y2={HEIGHT / 2} className="tone-zero" />
      <polyline points={line} className="tone-line" />
    </svg>
  );
}

function Band({ hz, value, onChange }: { hz: number; value: number; onChange: (value: number) => void }) {
  return (
    <div className="band">
      <span className="band-value number" aria-hidden>
        {value > 0 ? '+' : value < 0 ? '−' : ''}
        {Math.abs(value)}
      </span>
      <div className="band-track" style={{ '--at': (value + MAX_DB) / (2 * MAX_DB) } as CSSProperties}>
        <div className="band-fill" />
        <div className="band-mark" />
        <input
          type="range"
          min={-MAX_DB}
          max={MAX_DB}
          step={1}
          value={value}
          aria-orientation="vertical"
          aria-label={`${hertz(hz).replace('k', ' kilo')}${hz < 1000 ? ' ' : ''}hertz`}
          aria-valuetext={formatDb(value)}
          onChange={(e) => onChange(e.target.valueAsNumber)}
        />
      </div>
      <span className="band-hz number" aria-hidden>
        {hertz(hz)}
      </span>
    </div>
  );
}

export interface ToneChange {
  tone: Tone;
  profile: string | null;
}

interface ToneEditorProps {
  tone: Tone;
  profile: string | null;
  bypass: boolean;
  /** The tab whose sound this is, or MIX. */
  of: number;
  onChange: (change: ToneChange) => void;
}

/** Curve, simple controls, bands and the profile they belong to. The same for a tab and for the whole mix. */
export function ToneEditor({ tone, profile, bypass, of, onChange }: ToneEditorProps) {
  const { library } = useAlloy();
  const [draft, setDraft] = useDraft<ToneChange>({ tone, profile }, onChange);
  const selectId = useId();
  const { name, changed, profile: chosen } = nameTone(draft.tone, draft.profile, library.profiles);
  // The curve of a sound preset has a name, but it is not a profile that can be picked here.
  const listed = [...PRESETS, ...library.profiles].find((p) => p.id === chosen?.id);
  const edit = (change: Partial<Tone>) =>
    setDraft({ profile: draft.profile, tone: { ...draft.tone, ...change } });
  const choose = (id: string) => {
    const next = [...PRESETS, ...library.profiles].find((p) => p.id === id);
    if (next) setDraft({ tone: next.tone, profile: id });
  };
  const room = Math.round(headroomDb(draft.tone));
  return (
    <div className="tone">
      <div className="tone-head">
        <label htmlFor={selectId}>Profile</label>
        <select
          id={selectId}
          className="select wide"
          value={listed && !changed ? listed.id : ''}
          onChange={(e) => choose(e.currentTarget.value)}
        >
          {(!listed || changed) && (
            <option value="" disabled>
              {name}
            </option>
          )}
          <optgroup label="Built in">
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
          {library.profiles.length > 0 && (
            <optgroup label="Yours">
              {library.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <Button
          label="Reset tone"
          disabledReason={isFlat(draft.tone) ? 'The tone is already flat' : null}
          onClick={() => setDraft({ tone: FLAT, profile: 'flat' })}
        >
          Reset
        </Button>
      </div>
      <ToneGraph tone={draft.tone} bypass={bypass} of={of} />
      <div className="center-group">
        <CenterFader
          label="Bass"
          value={draft.tone.bass}
          reach={MAX_DB}
          step={1}
          describe={formatDb}
          onChange={(bass) => edit({ bass })}
        />
        <CenterFader
          label="Treble"
          value={draft.tone.treble}
          reach={MAX_DB}
          step={1}
          describe={formatDb}
          onChange={(treble) => edit({ treble })}
        />
      </div>
      <div className="bands" role="group" aria-label="Equalizer">
        {BANDS.map((hz, i) => (
          <Band
            key={hz}
            hz={hz}
            value={draft.tone.bands[i] ?? 0}
            onChange={(v) => edit({ bands: draft.tone.bands.map((b, k) => (k === i ? v : b)) })}
          />
        ))}
      </div>
      <p className="small quiet">
        {room < 0
          ? `Everything is turned down ${formatDb(-room).replace('+', '')} to make room for the boost.`
          : 'Bass and treble add to the bands.'}
      </p>
      <ProfileActions draft={draft} onChange={setDraft} />
    </div>
  );
}

/** Saving, changing, renaming and deleting. Built-in profiles can only be the start of a new one. */
function ProfileActions({ draft, onChange }: { draft: ToneChange; onChange: (change: ToneChange) => void }) {
  const { library, ask, send } = useAlloy();
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null);
  const [name, setName] = useState('');
  const [done, setDone] = useState('');
  const own = library.profiles.find((p) => p.id === draft.profile);
  const changed = nameTone(draft.tone, draft.profile, library.profiles).changed;
  const nameId = useId();
  const start = (mode: 'new' | 'rename') => {
    setNaming(mode);
    setName(mode === 'rename' ? (own?.name ?? '') : '');
    setDone('');
  };
  const save = async () => {
    const rename = naming === 'rename' && own;
    const reply = await ask('profile.save', {
      id: rename ? own.id : null,
      name,
      tone: rename ? own.tone : draft.tone,
    });
    if (typeof reply?.value !== 'string') return;
    if (!rename) onChange({ tone: draft.tone, profile: reply.value });
    setNaming(null);
    setDone(rename ? 'Renamed.' : 'Saved.');
  };
  if (naming) {
    return (
      <form
        className="name-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label htmlFor={nameId} className="visually-hidden">
          Profile name
        </label>
        <input
          id={nameId}
          type="text"
          autoFocus
          maxLength={MAX_NAME}
          placeholder="Profile name"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <button type="submit" className="button primary">
          {naming === 'rename' ? 'Rename' : 'Save'}
        </button>
        <Button onClick={() => setNaming(null)}>Cancel</Button>
      </form>
    );
  }
  return (
    <div className="group">
      <Button onClick={() => start('new')}>Save as new</Button>
      {own && changed && (
        <Button
          label={`Update ${own.name}`}
          onClick={() =>
            void send('profile.save', { id: own.id, name: own.name, tone: draft.tone }).then(
              (ok) => ok && setDone('Updated.'),
            )
          }
        >
          Update
        </Button>
      )}
      {own && (
        <>
          <Button label={`Rename ${own.name}`} onClick={() => start('rename')}>
            Rename
          </Button>
          <Button
            label={`Delete ${own.name}`}
            onClick={() =>
              void send('profile.delete', { id: own.id }).then(
                (ok) => ok && setDone('Deleted. The tone stays.'),
              )
            }
          >
            Delete
          </Button>
        </>
      )}
      <span role="status" className="small quiet">
        {done}
      </span>
    </div>
  );
}

export { MIX };
