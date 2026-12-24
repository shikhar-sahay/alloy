import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { isOutcomes, type MediaTarget, type Outcome } from '../../core/model.ts';
import { groupScope, listSources, type Source } from '../../core/sources.ts';
import { count, ERROR_COPY } from '../copy.ts';
import { useAlloy } from '../store.ts';
import { Button } from './controls.tsx';

interface Report {
  text: string;
  problems: string[];
}

/** Says what happened to every player that did not follow, by name. */
function describe(
  done: string,
  what: string,
  outcomes: readonly Outcome[],
  sources: readonly Source[],
): Report {
  const changed = outcomes.filter((o) => o.ok && o.changed).length;
  const already = outcomes.filter((o) => o.ok && !o.changed).length;
  const failed = outcomes.filter((o) => !o.ok);
  const title = (o: Outcome) => sources.find((s) => s.tabId === o.tabId)?.title ?? 'A closed tab';
  return {
    text:
      failed.length === 0
        ? `${done} ${count(changed, what)}.`
        : `${done} ${changed} of ${count(outcomes.length, what)}.`,
    problems: [
      ...(already ? [`${count(already, what)} already in the requested state.`] : []),
      ...new Set(failed.map((o) => `${title(o)}: ${ERROR_COPY[o.code ?? 'internal']}`)),
    ],
  };
}

interface GroupBarProps {
  /** The side panel lets the user leave tabs out. The popup acts on all of them. */
  choose?: boolean;
  /** The Mixer is about sound, so it leaves playback to Overview. */
  muteOnly?: boolean;
}

/** One place to act on several tabs. Every button says how many it will reach. */
export function GroupBar({ choose = false, muteOnly = false }: GroupBarProps) {
  const { state, ask } = useAlloy();
  const [left, setLeft] = useState<readonly number[]>([]);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const all = state ? listSources(state) : [];
  if (!state || all.length < 2) return null;
  const sources = all.filter((s) => !left.includes(s.tabId));
  const scope = groupScope(state, sources);

  const act = async (run: () => Promise<Report | null>) => {
    if (busy) return;
    setBusy(true);
    setReport(null);
    setReport(await run());
    setBusy(false);
  };
  const playback = (action: 'play' | 'pause', targets: MediaTarget[]) =>
    act(async () => {
      const reply = await ask('group.playback', { action, targets });
      if (!reply || !isOutcomes(reply.value)) return null;
      const result = describe(action === 'play' ? 'Started' : 'Paused', 'player', reply.value, sources);
      const beyond = action === 'pause' ? scope.unreachable : [];
      return {
        ...result,
        problems: [
          ...result.problems,
          ...beyond.map(
            (s) => `${s.title}: Alloy cannot see a player in this tab, so it may still make sound.`,
          ),
        ],
      };
    });
  const mute = (tabIds: number[], muted: boolean) =>
    act(async () => {
      const reply = await ask('group.mute', { tabIds, muted });
      if (!reply || !isOutcomes(reply.value)) return null;
      return describe(muted ? 'Muted' : 'Unmuted', 'tab', reply.value, sources);
    });

  const start = scope.resume.length > 0 ? scope.resume : scope.play;
  return (
    <section className="section" aria-label="All media">
      <div className="group">
        {!muteOnly && (scope.pause.length > 0 || start.length === 0) && (
          <Button
            icon={Pause}
            disabledReason={scope.pause.length === 0 ? 'Nothing Alloy can reach is playing' : null}
            onClick={() => void playback('pause', scope.pause)}
          >
            {scope.pause.length > 1 ? `Pause all ${scope.pause.length}` : 'Pause all'}
          </Button>
        )}
        {!muteOnly && start.length > 0 && (choose || scope.pause.length === 0 || scope.resume.length > 0) && (
          <Button icon={Play} onClick={() => void playback('play', start)}>
            {scope.resume.length > 0 ? `Resume ${start.length}` : `Play ${start.length} paused`}
          </Button>
        )}
        {scope.mute.length > 0 && (
          <Button icon={VolumeX} onClick={() => void mute(scope.mute, true)}>
            {`Mute ${count(scope.mute.length, 'tab')}`}
          </Button>
        )}
        {scope.unmute.length > 0 && (
          <Button icon={Volume2} onClick={() => void mute(scope.unmute, false)}>
            {`Unmute ${count(scope.unmute.length, 'tab')}`}
          </Button>
        )}
      </div>
      {choose && (
        <details className="group-scope">
          <summary>{`Applies to ${sources.length === all.length ? `all ${count(all.length, 'tab')}` : `${sources.length} of ${count(all.length, 'tab')}`}`}</summary>
          <ul>
            {all.map((s) => (
              <li key={s.tabId}>
                <label>
                  <input
                    type="checkbox"
                    checked={!left.includes(s.tabId)}
                    onChange={(e) =>
                      setLeft(
                        e.currentTarget.checked ? left.filter((id) => id !== s.tabId) : [...left, s.tabId],
                      )
                    }
                  />
                  <span className="clip">{s.title}</span>
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div role="status" className={report ? 'group-report small' : 'visually-hidden'}>
        {report && (
          <>
            <p>{report.text}</p>
            {report.problems.length > 0 && (
              <ul>
                {report.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
