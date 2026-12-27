import { ArrowDown, ArrowUp, SkipBack, SkipForward } from 'lucide-react';
import { memo, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { isPlaying, positionAt, type Player } from '../../core/sources.ts';
import {
  cuesAt,
  firstAfter,
  indexCues,
  MAX_MATCHES,
  plainText,
  searchCues,
  shifted,
  type Cue,
  type Match,
} from '../../core/timedtext.ts';
import { formatTime } from '../copy.ts';
import { useAlloy, useNow } from '../store.ts';
import { IconButton, Switch } from './controls.tsx';

interface Mark {
  from: number;
  to: number;
  match: number;
}

/** Splits the matches by segment, because a phrase can begin in one and end in the next. */
function marksByCue(matches: readonly Match[], texts: readonly string[]): Map<number, Mark[]> {
  const marks = new Map<number, Mark[]>();
  matches.forEach(({ cue, from, lastCue, to }, match) => {
    for (let c = cue; c <= lastCue; c++) {
      const mark = { from: c === cue ? from : 0, to: c === lastCue ? to : (texts[c]?.length ?? 0), match };
      if (mark.to > mark.from) marks.set(c, [...(marks.get(c) ?? []), mark]);
    }
  });
  return marks;
}

function Words({ text, marks, current }: { text: string; marks: readonly Mark[]; current: number }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const { from, to, match } of marks) {
    parts.push(
      text.slice(at, from),
      <mark key={match} className={match === current ? 'current' : undefined}>
        {text.slice(from, to)}
      </mark>,
    );
    at = to;
  }
  return (
    <>
      {parts}
      {text.slice(at)}
    </>
  );
}

const NO_MARKS: readonly Mark[] = [];

interface SegmentProps {
  index: number;
  time: number;
  text: string;
  marks: readonly Mark[];
  /** The match the user is at, if it touches this segment. Otherwise -1, so other rows stay as they are. */
  current: number;
  reachable: boolean;
  tabbable: boolean;
}

/** Draws again only if its own words, time or marks change. Playback marks the present one without React. */
const Segment = memo(function Segment({
  index,
  time,
  text,
  marks,
  current,
  reachable,
  tabbable,
}: SegmentProps) {
  return (
    <li>
      <button
        type="button"
        className="segment"
        data-index={index}
        tabIndex={tabbable ? 0 : -1}
        aria-disabled={!reachable || undefined}
      >
        <span className="number">{formatTime(time)}</span>
        <span dir="auto">
          <Words text={text} marks={marks} current={current} />
        </span>
      </button>
    </li>
  );
});

const BLOCK = 100;
type Marks = ReadonlyMap<number, readonly Mark[]>;
const UNMARKED: Marks = new Map();

/** The marks of each block. Blocks without any share one value, so a search leaves them alone. */
function marksByBlock(marks: Marks): Marks[] {
  const blocks: Map<number, readonly Mark[]>[] = [];
  for (const [i, own] of marks) (blocks[Math.floor(i / BLOCK)] ??= new Map()).set(i, own);
  return blocks;
}

interface BlockProps {
  first: number;
  cues: readonly Cue[];
  texts: readonly string[];
  offset: number;
  marks: Marks;
  /** The match the user is at, and the segments it touches, if they are in this block. */
  current: number;
  from: number;
  to: number;
  reachable: boolean;
  /** The segment the Tab key stops at, or -1 if it is in another block. */
  selected: number;
}

/**
 * A hundred segments. Without blocks, every key press in the search box compares all rows of a transcript. In a
 * very long one that takes longer than the time between two updates from the player, so React never got to the end.
 */
const Block = memo(function Block({
  first,
  cues,
  texts,
  offset,
  marks,
  current,
  from,
  to,
  reachable,
  selected,
}: BlockProps) {
  return cues.slice(first, first + BLOCK).map((cue, n) => {
    const i = first + n;
    return (
      <Segment
        key={i}
        index={i}
        time={shifted(cue.start, offset)}
        text={texts[i] ?? ''}
        marks={marks.get(i) ?? NO_MARKS}
        current={i >= from && i <= to ? current : -1}
        reachable={reachable}
        tabbable={i === selected}
      />
    );
  });
});

const rowOf = (list: HTMLElement | null, index: number) =>
  list?.querySelector<HTMLElement>(`[data-index="${index}"]`) ?? null;

/** Brings a row into the list's own view, and leaves the rest of the panel where it is. */
function reveal(list: HTMLElement | null, index: number): void {
  const row = rowOf(list, index);
  if (!list || !row) return;
  const top = row.offsetTop - list.offsetTop;
  if (top < list.scrollTop + 4 || top + row.offsetHeight > list.scrollTop + list.clientHeight - 4)
    list.scrollTop = top - list.clientHeight / 3;
}

/** Marks what is being said right now. Runs twice a second while something plays, and touches two rows. */
function Playhead({
  player,
  cues,
  offset,
  list,
  follow,
}: {
  player: Player;
  cues: readonly Cue[];
  offset: number;
  list: RefObject<HTMLOListElement | null>;
  follow: boolean;
}) {
  const now = useNow(isPlaying(player.element));
  const active = cuesAt(cues, positionAt(player.element, now) - offset).join();
  useEffect(() => {
    const rows = active === '' ? [] : active.split(',').map((i) => rowOf(list.current, Number(i)));
    for (const row of rows) row?.setAttribute('aria-current', 'true');
    return () => {
      for (const row of rows) row?.removeAttribute('aria-current');
    };
  }, [active, list, cues]);
  useEffect(() => {
    if (follow && active !== '') reveal(list.current, Number(active.split(',')[0]));
  }, [follow, active, list]);
  return null;
}

interface TranscriptProps {
  cues: readonly Cue[];
  offset: number;
  /** The player these cues belong to, while it still holds the media they were read from. */
  player: Player | null;
  name: string;
}

export function Transcript({ cues, offset, player, name }: TranscriptProps) {
  const { send, refresh } = useAlloy();
  const list = useRef<HTMLOListElement>(null);
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(0);
  const [selected, setSelected] = useState(0);
  const [follow, setFollow] = useState(true);
  const [outcome, setOutcome] = useState('');
  const jumps = useRef(0);
  const texts = useMemo(() => cues.map((c) => plainText(c.text)), [cues]);
  const index = useMemo(() => indexCues(texts), [texts]);
  const wanted = useDeferredValue(query);
  const matches = useMemo(() => searchCues(index, wanted), [index, wanted]);
  const marks = useMemo(() => marksByBlock(marksByCue(matches, texts)), [matches, texts]);
  const current = matches.length === 0 ? -1 : Math.min(picked, matches.length - 1);
  const at = matches[current];
  const reachable = player?.can.seek.status === 'supported';

  // A new search starts at its first match.
  useEffect(() => {
    if (wanted.trim() !== '' && matches[0]) reveal(list.current, matches[0].cue);
  }, [matches, wanted]);

  const goToMatch = (step: 1 | -1) => {
    if (matches.length === 0) return;
    const next = (current + step + matches.length) % matches.length;
    setPicked(next);
    setFollow(false);
    const match = matches[next];
    if (match) {
      setSelected(match.cue);
      reveal(list.current, match.cue);
    }
  };

  const seek = (i: number) => {
    const cue = cues[i];
    if (!cue || !player || !reachable) return;
    const time = shifted(cue.start, offset);
    setSelected(i);
    setOutcome(`Going to ${formatTime(time)}`);
    const mine = ++jumps.current;
    // The worker answers only after the player was seen to arrive.
    void send('media.command', { target: player.target, action: 'seek-exact', value: time }).then((ok) => {
      // Another segment was chosen meanwhile, and its outcome is the one to show.
      if (mine !== jumps.current) return;
      setOutcome(ok ? `At ${formatTime(time)}` : '');
      // The player may still get there after Alloy stopped waiting. Show where it really is.
      if (!ok) refresh();
    });
  };

  const focusRow = (i: number) => {
    const next = Math.min(cues.length - 1, Math.max(0, i));
    setSelected(next);
    setFollow(false);
    reveal(list.current, next);
    rowOf(list.current, next)?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[event.key];
    if (step !== undefined) focusRow(selected + step);
    else if (event.key === 'Home') focusRow(0);
    else if (event.key === 'End') focusRow(cues.length - 1);
    else return;
    event.preventDefault();
  };

  /** From where the player is, not from what is selected. */
  const neighbor = (step: 1 | -1): number => {
    if (!player) return -1;
    const time = positionAt(player.element, Date.now()) - offset;
    // Just after a segment began, "previous" means the one before it.
    return step === 1 ? firstAfter(cues, time) : firstAfter(cues, time - 1) - 1;
  };
  const jump = (step: 1 | -1) => {
    const i = neighbor(step);
    if (i >= 0 && i < cues.length) seek(i);
    else setOutcome(step === 1 ? 'This is the last segment.' : 'This is the first segment.');
  };
  const why = player === null ? 'Choose a player first' : player.can.seek.reason;

  return (
    <section className="transcript" aria-label="Transcript">
      <div className="find" role="search">
        <label htmlFor={searchId} className="visually-hidden">
          Search this transcript
        </label>
        <input
          id={searchId}
          type="search"
          placeholder="Search"
          value={query}
          maxLength={200}
          onChange={(e) => {
            setQuery(e.currentTarget.value);
            setPicked(0);
            setFollow(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') goToMatch(e.shiftKey ? -1 : 1);
            if (e.key === 'Escape' && query !== '') {
              e.preventDefault();
              setQuery('');
            }
          }}
        />
        <span role="status" className="small quiet number">
          {wanted.trim() === ''
            ? ''
            : matches.length === 0
              ? 'No matches'
              : `${current + 1} of ${matches.length === MAX_MATCHES ? `${MAX_MATCHES} or more` : matches.length}`}
        </span>
        <IconButton
          icon={ArrowUp}
          label="Previous match"
          tip="end"
          disabledReason={matches.length === 0 ? 'Nothing found' : null}
          onClick={() => goToMatch(-1)}
        />
        <IconButton
          icon={ArrowDown}
          label="Next match"
          tip="end"
          disabledReason={matches.length === 0 ? 'Nothing found' : null}
          onClick={() => goToMatch(1)}
        />
      </div>
      <ol
        ref={list}
        className="segments"
        aria-label={name}
        onKeyDown={onKeyDown}
        onWheel={() => setFollow(false)}
        onTouchMove={() => setFollow(false)}
        onClick={(e) => {
          const row = (e.target as HTMLElement).closest<HTMLElement>('[data-index]');
          if (row) seek(Number(row.dataset.index));
        }}
      >
        {Array.from({ length: Math.ceil(cues.length / BLOCK) }, (_, b) => {
          const first = b * BLOCK;
          const last = first + BLOCK - 1;
          const here = at !== undefined && at.cue <= last && at.lastCue >= first;
          return (
            <Block
              key={first}
              first={first}
              cues={cues}
              texts={texts}
              offset={offset}
              marks={marks[b] ?? UNMARKED}
              current={here ? current : -1}
              from={here ? at.cue : -1}
              to={here ? at.lastCue : -1}
              reachable={reachable}
              selected={selected >= first && selected <= last ? selected : -1}
            />
          );
        })}
      </ol>
      {player && <Playhead player={player} cues={cues} offset={offset} list={list} follow={follow} />}
      <div className="transcript-foot">
        <IconButton
          icon={SkipBack}
          label="Previous segment"
          tip="start up"
          disabledReason={why}
          onClick={() => jump(-1)}
        />
        <IconButton
          icon={SkipForward}
          label="Next segment"
          tip="start up"
          disabledReason={why}
          onClick={() => jump(1)}
        />
        <span role="status" className="small quiet number">
          {outcome}
        </span>
        <label className="small quiet">
          Follow
          <Switch
            label="Follow playback"
            checked={follow && player !== null}
            disabled={player === null}
            onChange={setFollow}
          />
        </label>
      </div>
    </section>
  );
}
