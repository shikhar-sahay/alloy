import { ChevronDown, ChevronRight, Crosshair, Power } from 'lucide-react';
import { useCallback, useId, useState, type ReactNode } from 'react';
import { COMPRESSOR, isActiveSound, LOUDNESS, type Processing } from '../../core/sound.ts';
import type { Source } from '../../core/sources.ts';
import type { CaptureSession } from '../../core/model.ts';
import { ERROR_COPY, formatBalance, formatDb } from '../copy.ts';
import { useReading } from '../meters.ts';
import { describeSound } from '../sound.ts';
import { useAlloy, useDraft } from '../store.ts';
import { Button, CenterFader, IconButton, LevelFader, Switch } from './controls.tsx';
import { Notice } from './feedback.tsx';
import { Meter } from './meter.tsx';
import { Artwork, CaptureState, MuteButton } from './source.tsx';
import { BoostNote, PresetPicker } from './level.tsx';
import { ToneEditor, type ToneChange } from './tone.tsx';

/** One line that opens what is behind it. Says what is set, so it need not be opened to find out. */
export function Disclosure({
  title,
  summary,
  children,
}: {
  title: string;
  summary: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <>
      <button
        type="button"
        className="disclosure"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <Icon size={14} strokeWidth={2} aria-hidden />
        <span>{title}</span>
        <span className="disclosure-summary clip quiet">{summary}</span>
      </button>
      <div id={id} hidden={!open} className="disclosure-body">
        {open && children}
      </div>
    </>
  );
}

/** A managed tab as a full mixer channel. */
export function ChannelStrip({ source, session }: { source: Source; session: CaptureSession }) {
  const { state, library, send } = useAlloy();
  const { tabId, title } = source;
  const focused = state?.focus === tabId;
  const ready = session.status === 'active';
  const setVolume = useCallback(
    (volume: number) => void send('tab.volume', { tabId, volume }),
    [send, tabId],
  );
  const change = (patch: Partial<Processing>) => void send('tab.sound', { tabId, change: patch });
  return (
    <li className={focused ? 'row strip focused' : 'row strip'}>
      <div className="identity">
        <MuteButton source={source} />
        <Artwork source={source} />
        <div className="identity-text">
          <h3 className="clip" title={title}>
            {title}
          </h3>
          <p className="small quiet">
            <CaptureState source={source} brief />
          </p>
        </div>
        <div className="row-actions">
          <IconButton
            icon={Crosshair}
            label={`Focus on ${title}`}
            tip="end up"
            chosen
            pressed={focused}
            disabledReason={ready ? null : 'Volume control is starting'}
            onClick={() => void send('focus.set', { tabId: focused ? null : tabId })}
          />
          <IconButton
            icon={Power}
            label={`Stop volume control for ${title}`}
            tip="end up"
            onClick={() => void send('capture.stop', { tabId })}
          />
        </div>
      </div>
      <div className="level-stack">
        <div className="level">
          <LevelFader
            label={`Volume of ${title}`}
            value={session.volume}
            muted={session.muted}
            disabled={!ready}
            onChange={setVolume}
          />
        </div>
        <Meter of={tabId} label={`Level of ${title}`} />
      </div>
      {ready && <BoostNote source={source} session={session} />}
      {ready && (
        <Disclosure
          title="Sound"
          summary={describeSound(session.processing, library.profiles) || 'Unchanged'}
        >
          <SoundEditor source={source} session={session} change={change} />
        </Disclosure>
      )}
      <div role="status" className={source.notice ? undefined : 'visually-hidden'}>
        {source.notice && (
          <Notice tone="warn">
            <p className="small">{ERROR_COPY[source.notice]}</p>
          </Notice>
        )}
      </div>
    </li>
  );
}

function Option({
  title,
  detail,
  children,
  below,
}: {
  title: string;
  detail: ReactNode;
  children: ReactNode;
  below?: ReactNode;
}) {
  return (
    <div className="option">
      <div className="option-head">
        <div>
          <h4>{title}</h4>
          <p className="small quiet">{detail}</p>
        </div>
        {children}
      </div>
      {below}
    </div>
  );
}

interface SoundEditorProps {
  source: Source;
  session: CaptureSession;
  change: (patch: Partial<Processing>) => void;
}

function SoundEditor({ source, session, change }: SoundEditorProps) {
  const p = session.processing;
  const { tabId } = source;
  const setTone = useCallback(({ tone, profile }: ToneChange) => change({ tone, profile }), [change]);
  const setBalance = useCallback((balance: number) => change({ balance }), [change]);
  const [balance, draftBalance] = useDraft(p.balance, setBalance);
  return (
    <div className="editor">
      <Option title="Bypass" detail="Hear this tab as it is. Your settings are kept.">
        <Switch
          label={`Bypass sound changes for ${source.title}`}
          checked={p.bypass}
          onChange={(bypass) => change({ bypass })}
        />
      </Option>
      <PresetPicker source={source} />
      <ToneEditor tone={p.tone} profile={p.profile} bypass={p.bypass} of={tabId} onChange={setTone} />
      <Compression value={p.compressor} tabId={tabId} onChange={(compressor) => change({ compressor })} />
      <Option title="Even out loudness" detail={<Loudness on={p.normalize && !p.bypass} tabId={tabId} />}>
        <Switch
          label="Even out loudness"
          checked={p.normalize}
          onChange={(normalize) => change({ normalize })}
        />
      </Option>
      <Option title="Mono" detail="Puts both sides on both speakers.">
        <Switch label="Mono" checked={p.mono} onChange={(mono) => change({ mono })} />
      </Option>
      <CenterFader
        label="Balance"
        value={balance}
        reach={1}
        step={0.05}
        describe={formatBalance}
        onChange={draftBalance}
      />
      <SiteMemory source={source} session={session} />
    </div>
  );
}

function Compression({
  value,
  tabId,
  onChange,
}: {
  value: Processing['compressor'];
  tabId: number;
  onChange: (value: Processing['compressor']) => void;
}) {
  const [draft, setDraft] = useDraft(value, onChange);
  const reduction = useReading((f) => f.channels.find((c) => c.tabId === tabId)?.reduction ?? null);
  const slider = (label: string, key: 'threshold' | 'ratio', step: number, text: string) => (
    <label className="plain-slider">
      <span>{label}</span>
      <input
        type="range"
        min={COMPRESSOR[key].min}
        max={COMPRESSOR[key].max}
        step={step}
        value={draft[key]}
        aria-valuetext={text}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.valueAsNumber })}
      />
      <span className="number quiet">{text}</span>
    </label>
  );
  return (
    <Option
      title="Compress"
      detail={
        draft.on && reduction !== null && reduction >= 0.5
          ? `Turning loud parts down by ${formatDb(Math.round(reduction)).replace('+', '')} right now.`
          : 'Turns loud parts down, closer to the quiet ones.'
      }
      below={
        draft.on && (
          <div className="sliders">
            {slider('Above', 'threshold', 1, formatDb(draft.threshold))}
            {slider('Ratio', 'ratio', 0.5, `${draft.ratio}:1`)}
          </div>
        )
      }
    >
      <Switch label="Compress" checked={draft.on} onChange={(on) => setDraft({ ...draft, on })} />
    </Option>
  );
}

function Loudness({ on, tabId }: { on: boolean; tabId: number }) {
  const reading = useReading((f) => f.channels.find((c) => c.tabId === tabId) ?? null);
  if (!on) return 'Turns a loud tab down to a common level. Quiet tabs stay as they are.';
  if (reading?.loudness == null) return 'Listening. It needs a second or two of sound.';
  const measured = `Measured ${Math.round(reading.loudness)} LUFS`.replace('-', '−');
  return reading.cut >= 0.5
    ? `${measured}, turned down by ${Math.round(reading.cut)} dB.`
    : `${measured}. ${reading.loudness < LOUDNESS.target ? 'Quieter than the common level, so left alone.' : 'At the common level.'}`;
}

/** The only place where a site gets remembered, one press at a time. */
function SiteMemory({ source, session }: { source: Source; session: CaptureSession }) {
  const { library, send } = useAlloy();
  const kept = library.sites.find((s) => s.origin === session.origin);
  const same =
    kept?.volume === session.volume && JSON.stringify(kept.processing) === JSON.stringify(session.processing);
  const nothing = session.volume === 1 && !isActiveSound(session.processing);
  return (
    <Option
      title={`Remember for ${source.site ?? 'this site'}`}
      detail={
        kept
          ? same
            ? 'Remembered. It applies when you turn on volume control there.'
            : 'You have changed the sound since you saved it.'
          : 'Keeps this volume and sound for the next time you turn on volume control there.'
      }
    >
      <div className="row-actions">
        {kept && <Button onClick={() => void send('site.forget', { origin: kept.origin })}>Forget</Button>}
        {!(kept && same) && (
          <Button
            disabledReason={
              source.incognito
                ? 'Sites in Incognito are not remembered'
                : nothing && !kept
                  ? 'There is nothing to remember yet'
                  : null
            }
            onClick={() => void send('site.save', { tabId: source.tabId })}
          >
            {kept ? 'Update' : 'Remember'}
          </Button>
        )}
      </div>
    </Option>
  );
}
