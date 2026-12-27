import { Settings2 } from 'lucide-react';
import { Brand } from '../ui/components/brand.tsx';
import { Broken, ErrorBanner, Loading } from '../ui/components/feedback.tsx';
import { IconButton } from '../ui/components/controls.tsx';
import { usePanelView, VIEWS, type View } from '../ui/navigation.ts';
import { useAlloy } from '../ui/store.ts';
import { Downloads } from './Downloads.tsx';
import { Mixer } from './Mixer.tsx';
import { Overview } from './Overview.tsx';
import { Settings } from './Settings.tsx';
import { Subtitles } from './Subtitles.tsx';

// A module that ships a view adds it to VIEWS and here. Nothing is listed before it works.
const PAGES: Record<View, { label: string; render: (go: (view: View) => void) => React.ReactNode }> = {
  overview: {
    label: 'Overview',
    render: (go) => (
      <Overview onSave={() => go('downloads')} onText={() => go('subtitles')} onMix={() => go('mixer')} />
    ),
  },
  mixer: { label: 'Mixer', render: () => <Mixer /> },
  downloads: { label: 'Downloads', render: () => <Downloads /> },
  subtitles: { label: 'Subtitles', render: () => <Subtitles /> },
  settings: { label: 'Settings', render: () => <Settings /> },
};

export function SidePanel() {
  const { state, ready, broken } = useAlloy();
  const [view, setView] = usePanelView();
  return (
    <>
      <header className="header">
        <Brand />
        <IconButton
          icon={Settings2}
          label="Settings"
          tip="end"
          current={view === 'settings'}
          onClick={() => setView('settings')}
        />
      </header>
      <nav className="tabs" aria-label="Alloy">
        {VIEWS.filter((v) => v !== 'settings').map((v) => (
          <button
            key={v}
            type="button"
            aria-current={v === view ? 'page' : undefined}
            onClick={() => setView(v)}
          >
            {PAGES[v].label}
          </button>
        ))}
      </nav>
      <main>
        <ErrorBanner />
        {broken ? (
          <Broken />
        ) : ready && state ? (
          <div className="stack">{PAGES[view].render(setView)}</div>
        ) : (
          <Loading />
        )}
      </main>
    </>
  );
}
