import { useState } from 'react';
import {
  CORNERS,
  DEFAULT_SPEED_OVERLAY,
  keyName,
  isKeyName,
  SPEED_ACTIONS,
  SPEED_STEPS,
  type Corner,
  type SpeedAction,
  type SpeedOverlay,
} from '../core/speed.ts';
import { formatPercent } from '../ui/copy.ts';
import { Button, Segmented, Switch } from '../ui/components/controls.tsx';
import { Setting } from '../ui/components/setting.tsx';
import { useAlloy, useDraft } from '../ui/store.ts';

const PLACES: Record<Corner, string> = {
  'top-left': 'Top left',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-right': 'Bottom right',
};
const ACTIONS: Record<SpeedAction, string> = {
  slower: 'Slower',
  faster: 'Faster',
  reset: 'Back to 1×',
  toggle: 'Show or hide the control',
};

/** Shows the key and waits for another one after a press. Backspace leaves the action without a key. */
function KeyPicker({
  action,
  value,
  taken,
  onChange,
}: {
  action: SpeedAction;
  value: string | null;
  taken: (key: string) => SpeedAction | undefined;
  onChange: (key: string | null) => void;
}) {
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState('');
  const name = ACTIONS[action];
  return (
    <li className="key-pick">
      <span>{name}</span>
      <button
        type="button"
        className="key-button"
        aria-label={`Key for ${name.toLowerCase()}: ${waiting ? 'press a key' : (value?.toUpperCase() ?? 'none')}`}
        aria-pressed={waiting}
        onClick={() => {
          setWaiting(!waiting);
          setProblem('');
        }}
        onBlur={() => setWaiting(false)}
        onKeyDown={(event) => {
          if (!waiting || event.key === 'Tab') return;
          // Whatever this is, it is an answer and not a command.
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Escape') {
            setWaiting(false);
            return;
          }
          if (event.key === 'Backspace' || event.key === 'Delete') {
            setWaiting(false);
            onChange(null);
            return;
          }
          const key = keyName({ key: event.key, code: event.nativeEvent.code });
          const other = isKeyName(key) ? taken(key) : undefined;
          if (!isKeyName(key) || event.ctrlKey || event.metaKey || event.altKey)
            setProblem('Choose a letter, a digit or a sign, without another key.');
          else if (other && other !== action)
            setProblem(`${key.toUpperCase()} is already used for “${ACTIONS[other].toLowerCase()}”.`);
          else {
            setWaiting(false);
            setProblem('');
            onChange(key);
          }
        }}
      >
        {waiting ? 'Press a key' : (value?.toUpperCase() ?? 'None')}
      </button>
      <p role="status" className={problem ? 'small file-problem' : 'visually-hidden'}>
        {problem}
      </p>
    </li>
  );
}

/** The speed control on videos, and the keys that go with it. */
export function SpeedSettings() {
  const { settings, send } = useAlloy();
  const { speedOverlay } = settings;
  const update = (patch: Partial<SpeedOverlay>) =>
    void send('settings.update', { speedOverlay: { ...speedOverlay, ...patch } });
  const [opacity, setOpacity] = useDraft(speedOverlay.opacity, (next) => update({ opacity: next }));
  const { on, corner, hides, step, keysOn, keys } = speedOverlay;
  const changed = JSON.stringify(speedOverlay) !== JSON.stringify(DEFAULT_SPEED_OVERLAY);
  return (
    <section className="section" aria-label="Speed on videos">
      <div className="section-head">
        <h2>Speed on videos</h2>
        {changed && (
          <Button
            label="Reset speed on videos"
            onClick={() => void send('settings.update', { speedOverlay: DEFAULT_SPEED_OVERLAY })}
          >
            Reset
          </Button>
        )}
      </div>
      <ul className="rows">
        <Setting
          title="Show on videos"
          detail="A small number over each video. Press it to change the speed, drag it to another corner. Sites you have not allowed show it after you open Alloy there."
        >
          <Switch label="Show on videos" checked={on} onChange={(next) => update({ on: next })} />
        </Setting>
        {on && (
          <>
            <Setting title="While you do not use it">
              <Segmented
                label="While you do not use it"
                value={hides ? 'hide' : 'dim'}
                options={[
                  { value: 'dim', label: 'Dim' },
                  { value: 'hide', label: 'Hide' },
                ]}
                onChange={(next) => update({ hides: next === 'hide' })}
              />
            </Setting>
            {!hides && (
              <li className="setting">
                <label className="plain-slider">
                  <span>Opacity</span>
                  <input
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={opacity}
                    aria-valuetext={formatPercent(opacity)}
                    onChange={(e) => setOpacity(e.target.valueAsNumber)}
                  />
                  <span className="number quiet">{formatPercent(opacity)}</span>
                </label>
              </li>
            )}
            <Setting title="Place">
              <select
                className="select place"
                aria-label="Place"
                value={corner}
                onChange={(e) => {
                  const next = CORNERS.find((c) => c === e.currentTarget.value);
                  if (next) update({ corner: next });
                }}
              >
                {CORNERS.map((c) => (
                  <option key={c} value={c}>
                    {PLACES[c]}
                  </option>
                ))}
              </select>
            </Setting>
          </>
        )}
        <Setting title="Step" detail="How much one press or key changes.">
          <Segmented
            label="Step"
            value={step}
            options={SPEED_STEPS.map((value) => ({ value, label: `${value}×` }))}
            onChange={(next) => update({ step: next })}
          />
        </Setting>
        <Setting
          title="Keys on pages"
          detail="Work while a page with a video has the keyboard. Never while you type, and only when they change something. A site that uses the same key does not get it then."
        >
          <Switch label="Keys on pages" checked={keysOn} onChange={(next) => update({ keysOn: next })} />
        </Setting>
        {keysOn && (
          <li className="setting">
            <ul className="keys small" aria-label="Keys on pages">
              {SPEED_ACTIONS.filter((a) => a !== 'toggle' || on).map((action) => (
                <KeyPicker
                  key={action}
                  action={action}
                  value={keys[action]}
                  taken={(key) => SPEED_ACTIONS.find((a) => keys[a] === key)}
                  onChange={(key) => update({ keys: { ...keys, [action]: key } })}
                />
              ))}
            </ul>
          </li>
        )}
      </ul>
    </section>
  );
}
