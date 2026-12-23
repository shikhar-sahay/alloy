import { Brand } from '../ui/components/brand.tsx';
import { Broken, ErrorBanner, Loading } from '../ui/components/feedback.tsx';
import { usePanelView, VIEWS, type View } from '../ui/navigation.ts';
import { useAlloy } from '../ui/store.ts';
import { Downloads } from './Downloads.tsx';
import { Mixer } from './Mixer.tsx';
import { Overview } from './Overview.tsx';
import { Settings } from './Settings.tsx';

// A module that ships a view adds it to VIEWS and here. Nothing is listed before it works.
const PAGES: Record<View, { label: string; render: (go: (view: View) => void) => React.ReactNode }> = {
  overview: { label: 'Overview', render: (go) => <Overview onSave={() => go('downloads')} /> },
  mixer: { label: 'Mixer', render: () => <Mixer /> },
  downloads: { label: 'Downloads', render: () => <Downloads /> },
  settings: { label: 'Settings', render: () => <Settings /> },
};

export function SidePanel() {
  const { state, ready, broken } = useAlloy();
  const [view, setView] = usePanelView();
  return (
    <>
      <header className="header">
        <Brand />
      </header>
      <nav className="tabs" aria-label="Alloy">
        {VIEWS.map((v) => (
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
