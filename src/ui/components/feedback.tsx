import { CircleAlert, Info, RotateCw, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { ALL_SITES, hasAllSites } from '../../core/model.ts';
import { ERROR_COPY } from '../copy.ts';
import { useAlloy } from '../store.ts';
import { Button } from './controls.tsx';

const NOTICE_ICONS = { info: Info, warn: TriangleAlert, error: CircleAlert };

export function Notice({ tone, children }: { tone: keyof typeof NOTICE_ICONS; children: ReactNode }) {
  const Icon = NOTICE_ICONS[tone];
  return (
    <div className={`notice ${tone}`}>
      <Icon size={15} aria-hidden />
      <div className="notice-body">{children}</div>
    </div>
  );
}

interface EmptyProps {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}

export function Empty({ icon: Icon, title, children, action }: EmptyProps) {
  return (
    <div className="empty">
      <Icon size={22} strokeWidth={1.75} aria-hidden />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

export function Loading() {
  return (
    <div className="stack" role="status">
      <span className="visually-hidden">Looking for media</span>
      <div className="skeleton" />
      <div className="skeleton" />
    </div>
  );
}

/** Announced when it appears. Always mounted, because screen readers ignore regions that arrive with text. */
export function ErrorBanner() {
  const { error } = useAlloy();
  return (
    <div role="alert">
      {error && (
        <Notice tone="error">
          <p>{ERROR_COPY[error]}</p>
        </Notice>
      )}
    </div>
  );
}

export function Broken() {
  return (
    <Empty
      icon={RotateCw}
      title="Alloy is not responding"
      action={
        <Button primary onClick={() => chrome.runtime.reload()}>
          Restart Alloy
        </Button>
      }
    >
      Restarting returns every tab to its normal sound. You can then turn volume control on again.
    </Empty>
  );
}

export function useAllSites(): { granted: boolean; request: () => void } {
  const { state } = useAlloy();
  return {
    granted: hasAllSites(state?.siteAccess ?? []),
    // Chrome shows its own prompt, and the worker reacts to the outcome. Declining changes nothing.
    request: () => void chrome.permissions.request({ origins: ALL_SITES }).catch(() => false),
  };
}

/** Says what the access is for before Chrome asks. */
export function SiteAccessNotice() {
  const { granted, request } = useAllSites();
  if (granted) return null;
  return (
    <Notice tone="info">
      <p>
        Alloy can see players only in tabs where you open it. Allow site access to find and control media in
        your other tabs. Media state stays in Alloy on this device.
      </p>
      <Button onClick={request}>Allow on all sites</Button>
    </Notice>
  );
}
