import { SlidersVertical } from 'lucide-react';
import { useCallback } from 'react';
import { listSources } from '../core/sources.ts';
import { Fader } from '../ui/components/controls.tsx';
import { Empty } from '../ui/components/feedback.tsx';
import { VolumeRow } from '../ui/components/source.tsx';
import { useAlloy } from '../ui/store.ts';

export function Mixer() {
  const { state, settings, send } = useAlloy();
  const sources = state ? listSources(state) : [];
  const managed = sources.filter((s) => s.session);
  const available = sources.filter((s) => !s.session);
  const setMaster = useCallback(
    (masterVolume: number) => void send('settings.update', { masterVolume }),
    [send],
  );
  if (sources.length === 0) {
    return (
      <Empty icon={SlidersVertical} title="Nothing to mix yet">
        Tabs that make sound appear here. Turn on volume control for the ones you want to balance.
      </Empty>
    );
  }
  return (
    <>
      {managed.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Managed audio</h2>
            <span className="small number">
              {managed.length} {managed.length === 1 ? 'tab' : 'tabs'}
            </span>
          </div>
          <ul className="rows">
            <li className="row">
              <div>
                <h3>Master</h3>
                <p className="small quiet">Adjusts the tabs under volume control.</p>
              </div>
              <div className="level">
                <Fader label="Master volume" value={settings.masterVolume} onChange={setMaster} />
              </div>
            </li>
            {managed.map((s) => (
              <VolumeRow key={s.tabId} source={s} reachable />
            ))}
          </ul>
        </section>
      )}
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
    </>
  );
}
