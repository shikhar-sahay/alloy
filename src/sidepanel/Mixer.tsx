import { Crosshair, SlidersVertical } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import type { AlloyState } from '../core/model.ts';
import { LOUDNESS, MAX_FILE_CHARS, readProfileFile, writeProfileFile } from '../core/sound.ts';
import { listSources, type Source } from '../core/sources.ts';
import { count, formatPercent } from '../ui/copy.ts';
import { useReading } from '../ui/meters.ts';
import { nameTone, describeSound } from '../ui/sound.ts';
import { Button, Fader, Switch } from '../ui/components/controls.tsx';
import { Empty } from '../ui/components/feedback.tsx';
import { GroupBar } from '../ui/components/group.tsx';
import { Meter } from '../ui/components/meter.tsx';
import { VolumeRow } from '../ui/components/source.tsx';
import { ChannelStrip, Disclosure } from '../ui/components/strip.tsx';
import { MIX, ToneEditor, type ToneChange } from '../ui/components/tone.tsx';
import { useAlloy } from '../ui/store.ts';

export function Mixer() {
  const { state } = useAlloy();
  const sources = state ? listSources(state) : [];
  // Tabs keep their place while they are managed, so a strip never moves away from under the pointer.
  const managed = (state?.sessions ?? []).flatMap((session) => {
    const source = sources.find((s) => s.tabId === session.tabId);
    return source ? [{ session, source }] : [];
  });
  const available = sources.filter((s) => !s.session);
  if (!state || sources.length === 0) {
    return (
      <>
        <Empty icon={SlidersVertical} title="Nothing to mix yet">
          Tabs that make sound appear here. Turn on volume control for the ones you want to balance.
        </Empty>
        <Kept />
      </>
    );
  }
  return (
    <>
      {managed.length > 0 && (
        <section className="section" aria-label="Managed audio">
          <div className="section-head">
            <h2>Managed audio</h2>
            <span className="small number">{count(managed.length, 'tab')}</span>
          </div>
          <ul className="rows">
            <Master />
          </ul>
          <FocusPanel state={state} sources={sources} />
          <ul className="rows">
            {managed.map(({ session, source }) => (
              <ChannelStrip key={source.tabId} source={source} session={session} />
            ))}
          </ul>
        </section>
      )}
      <GroupBar muteOnly choose />
      {available.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>{managed.length > 0 ? 'Available sources' : 'Tab audio'}</h2>
          </div>
          <ul className="rows">
            {available.map((s) => (
              <VolumeRow key={s.tabId} source={s} reachable />
            ))}
          </ul>
          <p className="small quiet">
            Volume control passes a tab’s sound through Alloy, which delays it slightly. Nothing is recorded.
          </p>
        </section>
      )}
      <Kept />
    </>
  );
}

function Master() {
  const { settings, library, send } = useAlloy();
  const { masterSound } = settings;
  const setMaster = useCallback(
    (masterVolume: number) => void send('settings.update', { masterVolume }),
    [send],
  );
  const setTone = useCallback(
    (change: ToneChange) => void send('settings.update', { masterSound: { ...masterSound, ...change } }),
    [send, masterSound],
  );
  return (
    <li className="row">
      <div className="master-head">
        <div>
          <h3>Master</h3>
          <p className="small quiet">Adjusts the tabs under volume control.</p>
        </div>
        <Protection />
      </div>
      <div className="level-stack">
        <div className="level">
          <Fader label="Master volume" value={settings.masterVolume} onChange={setMaster} />
        </div>
        <Meter of={MIX} label="Output level" />
      </div>
      <Disclosure
        title="Sound of the mix"
        summary={
          masterSound.bypass
            ? 'Bypassed'
            : nameTone(masterSound.tone, masterSound.profile, library.profiles).name
        }
      >
        <div className="editor">
          <div className="option option-head">
            <div>
              <h4>Bypass</h4>
              <p className="small quiet">
                Hear the mix without this tone. Each tab keeps its own. Peak protection always stays on.
              </p>
            </div>
            <Switch
              label="Bypass the tone of the mix"
              checked={masterSound.bypass}
              onChange={(bypass) => void send('settings.update', { masterSound: { ...masterSound, bypass } })}
            />
          </div>
          <ToneEditor
            tone={masterSound.tone}
            profile={masterSound.profile}
            bypass={masterSound.bypass}
            of={MIX}
            onChange={setTone}
          />
          <p className="small quiet">Comes after the tone of each tab, and adds to it.</p>
        </div>
      </Disclosure>
    </li>
  );
}

/** Appears only while the limiter is really holding something back. */
function Protection() {
  const reduction = useReading((f) => f.output.reduction);
  const active = reduction !== null && reduction >= 0.1;
  return (
    <span className={active ? 'state busy small' : 'state quiet small'}>
      {active ? `Limiting peaks by ${Math.max(1, Math.round(reduction))} dB` : 'Peaks clear'}
    </span>
  );
}

/** Says who is in front, who is held back, who is silent for another reason, and how it ends. */
function FocusPanel({ state, sources }: { state: AlloyState; sources: readonly Source[] }) {
  const { settings, send } = useAlloy();
  const setLevel = useCallback((duckLevel: number) => void send('settings.update', { duckLevel }), [send]);
  const focus = sources.find((s) => s.tabId === state.focus);
  if (!focus) return null;
  // In the order of the strips below.
  const others = state.sessions.flatMap((c) => sources.filter((s) => s !== focus && s.tabId === c.tabId));
  const held = others.filter((s) => !s.muted && (s.session?.duck ?? 1) < 1);
  const muted = others.filter((s) => s.muted);
  const outside = sources.filter((s) => !s.session && s.audible);
  const waiting = focus.muted ? 'muted' : focus.session?.volume === 0 ? 'at 0% volume' : 'silent';
  const names = (list: readonly Source[]) =>
    list
      .map(({ title: t }) => (t.length > 34 ? `${t.slice(0, 32).trimEnd()}…` : t))
      .join(', ')
      .replace(/[^…]$/, '$&.');
  return (
    <div className="focus-panel" role="group" aria-label="Focus">
      <div className="identity">
        <Crosshair size={16} strokeWidth={2} aria-hidden />
        <div className="identity-text">
          <h3 className="clip" title={focus.title}>{`In focus: ${focus.title}`}</h3>
        </div>
        <Button onClick={() => void send('focus.set', { tabId: null })}>End focus</Button>
      </div>
      <p className="small quiet" role="status">
        {others.length === 0
          ? 'No other tab is under volume control yet.'
          : held.length > 0
            ? `Turned down: ${names(held)}`
            : muted.length === others.length
              ? ''
              : settings.duckLevel === 1
                ? 'The others are not turned down.'
                : `It is ${waiting}, so the others play as usual until it sounds again.`}
        {muted.length > 0 && ` Muted separately, and stays so: ${names(muted)}`}
        {outside.length > 0 && ` Without volume control, so not affected: ${names(outside)}`}
      </p>
      <div className="level">
        <span className="small">Others at</span>
        <Fader label="Level of the other tabs during focus" value={settings.duckLevel} onChange={setLevel} />
      </div>
      <p className="small quiet">
        Ends by itself when this tab closes, leaves its site or stops volume control.
      </p>
    </div>
  );
}

/** Everything the Mixer stores beyond the session, in one place, with the way to remove it. */
function Kept() {
  const { library, send, ask } = useAlloy();
  const [result, setResult] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const { profiles, sites } = library;
  const exportAll = () => {
    const url = URL.createObjectURL(new Blob([writeProfileFile(profiles)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'alloy-sound-profiles.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setResult(`${count(profiles.length, 'profile')} exported.`);
  };
  const importFile = async (file: File) => {
    // The size is checked before a byte is read.
    const read = file.size <= MAX_FILE_CHARS ? readProfileFile(await file.text()) : null;
    if (!read) {
      setResult('This is not an Alloy profile file. Nothing was changed.');
      return;
    }
    if (read.profiles.length === 0) {
      setResult('Nothing in this file could be used.');
      return;
    }
    const reply = await ask('profile.import', { profiles: read.profiles });
    if (!reply) {
      setResult('');
      return;
    }
    const added = (reply.value as { added: number }).added;
    const left = read.rejected + read.profiles.length - added;
    setResult(`${count(added, 'profile')} added.${left > 0 ? ` ${left} left out.` : ''}`);
  };
  return (
    <details className="kept">
      <summary>{`Profiles and sites, ${profiles.length + sites.length} kept`}</summary>
      <div className="kept-body">
        <div className="group">
          <Button
            disabledReason={profiles.length === 0 ? 'You have no profiles of your own yet' : null}
            onClick={exportAll}
          >
            Export profiles
          </Button>
          <Button onClick={() => picker.current?.click()}>Import profiles</Button>
          <input
            ref={picker}
            type="file"
            accept="application/json,.json"
            aria-label="Profile file"
            hidden
            onChange={(e) => {
              const [file] = e.currentTarget.files ?? [];
              e.currentTarget.value = '';
              if (file) void importFile(file);
            }}
          />
        </div>
        <p role="status" className={result ? 'small' : 'visually-hidden'}>
          {result}
        </p>
        {sites.length > 0 ? (
          <ul className="rows">
            {sites.map((s) => {
              const host = new URL(s.origin).host;
              return (
                <li className="row" key={s.origin}>
                  <div className="identity">
                    <div className="identity-text">
                      <h3 className="clip">{host}</h3>
                      <p className="small quiet clip">
                        {[`Volume ${formatPercent(s.volume)}`, describeSound(s.processing, profiles)]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                    </div>
                    <Button
                      label={`Forget ${host}`}
                      onClick={() => void send('site.forget', { origin: s.origin })}
                    >
                      Forget
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="small quiet">No sites remembered. You can add one under Sound in a managed tab.</p>
        )}
        <p className="small quiet">
          {`“Even out loudness” aims for ${LOUDNESS.target} LUFS, the level broadcasters use.`.replace(
            '-',
            '−',
          )}
        </p>
      </div>
    </details>
  );
}
