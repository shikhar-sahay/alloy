import { FolderOpen, RotateCcw, X } from 'lucide-react';
import { useId, useState } from 'react';
import {
  isActive,
  placeInQueue,
  safeName,
  type DownloadRecord,
  type DownloadStatus,
} from '../../core/downloads.ts';
import type { Player, Source } from '../../core/sources.ts';
import { ERROR_COPY, formatBytes, formatTime } from '../copy.ts';
import { useAlloy } from '../store.ts';
import { Button, IconButton } from './controls.tsx';

const FORMAT_NAMES = { mp4: 'MP4', webm: 'WebM' };

type File = Player['element']['saving']['files'][number];

const describeFile = ({ format, width, height }: File) =>
  `${FORMAT_NAMES[format]}, ${width && height ? `${width} × ${height}` : 'resolution not known'}`;

/** One player that holds a file: what it is, what it will be called, and the button that saves it. */
export function FileRow({ source, player, index }: { source: Source; player: Player; index: number }) {
  const { state, send } = useAlloy();
  const { target, element } = player;
  const { files } = element.saving;
  const [name, setName] = useState<string | null>(null);
  const nameId = useId();
  const file = files[0];
  if (!file) return null;
  const title = index > 0 ? `${source.title} ${index + 1}` : source.title;
  const fileName = safeName(name ?? title, file.format);
  const key = `${target.tabId}:${target.documentId}:${target.mediaId}:${file.fileId}`;
  const saving = state?.downloads.some((d) => d.source === key && isActive(d)) ?? false;
  return (
    <li className="row">
      <div className="identity">
        <div className="identity-text">
          <h3 className="clip" title={title}>
            {title}
          </h3>
          <p className="small quiet clip number">
            {describeFile(file)}
            {element.duration !== null && `, ${formatTime(element.duration)}`}
          </p>
        </div>
        <Button
          primary
          label={`Save ${title}`}
          disabledReason={
            !state?.canDownload ? 'Allow downloads first' : saving ? 'This file is already being saved' : null
          }
          onClick={() => void send('download.start', { target, fileId: file.fileId, name: name ?? title })}
        >
          Save
        </Button>
      </div>
      <details className="file-options">
        <summary>File name</summary>
        <label htmlFor={nameId} className="small quiet">
          Name
        </label>
        <input
          id={nameId}
          type="text"
          maxLength={300}
          value={name ?? title}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <p className="small quiet">
          Saves as <span className="file-name">{fileName}</span>
        </p>
      </details>
    </li>
  );
}

const STATUS: Record<DownloadStatus, string> = {
  queued: 'Waiting',
  preparing: 'Preparing',
  starting: 'Starting',
  'in-progress': 'Saving',
  paused: 'Paused in Chrome',
  attention: 'Chrome needs your decision. Open its downloads list.',
  completed: 'Saved',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted',
  failed: 'Not saved',
  unknown: 'Chrome has no record of how this ended',
};

const TONE: Partial<Record<DownloadStatus, string>> = {
  completed: 'on',
  paused: 'busy',
  attention: 'busy',
  interrupted: 'bad',
  failed: 'bad',
  unknown: 'busy',
};

function detail(d: DownloadRecord): string | null {
  if (d.status === 'completed') return formatBytes(d.total ?? d.received);
  if (d.status === 'preparing' || d.status === 'in-progress' || d.status === 'paused') {
    return d.total === null
      ? `${formatBytes(d.received)}, total size not known`
      : `${formatBytes(d.received)} of ${formatBytes(d.total)}`;
  }
  return null;
}

/** One file saved through Alloy. Numbers are Chrome's own. */
export function DownloadRow({ download, canRetry }: { download: DownloadRecord; canRetry: boolean }) {
  const { state, send } = useAlloy();
  const place = placeInQueue(state?.downloads ?? [], download.key);
  const { key, name, status, received, total, error } = download;
  const active = isActive(download);
  const extra = place === null ? detail(download) : place === 1 ? 'Next' : `Number ${place} in line`;
  return (
    <li className="row">
      <div className="identity">
        <div className="identity-text">
          <h3 className="clip" title={name}>
            {name}
          </h3>
          <p className="small quiet number meta wrap">
            <span className={`state ${TONE[status] ?? 'quiet'}`}>{STATUS[status]}</span>
            {extra && <span className="row-site">{extra}</span>}
          </p>
        </div>
        <div className="row-actions">
          {active && (
            <Button label={`Cancel ${name}`} onClick={() => void send('download.cancel', { key })}>
              Cancel
            </Button>
          )}
          {status === 'completed' && (
            <IconButton
              icon={FolderOpen}
              label={`Show ${name} in its folder`}
              tip="end up"
              onClick={() => void send('download.show', { key })}
            />
          )}
          {canRetry && (
            <IconButton
              icon={RotateCcw}
              label={`Try ${name} again`}
              tip="end up"
              onClick={() => void send('download.retry', { key })}
            />
          )}
          {!active && (
            <IconButton
              icon={X}
              label={`Remove ${name} from this list`}
              tip="end up"
              onClick={() => void send('download.clear', { key })}
            />
          )}
        </div>
      </div>
      {active && place === null && (
        // Without a value the browser shows a moving bar, which claims nothing about how far it is.
        <progress
          className="bar"
          aria-label={`Progress of ${name}`}
          max={total ?? undefined}
          value={total === null ? undefined : received}
        />
      )}
      {error && <p className="small file-problem">{ERROR_COPY[error]}</p>}
    </li>
  );
}
