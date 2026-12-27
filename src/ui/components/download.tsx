import { AudioLines, Clapperboard, FileText, FolderOpen, RotateCcw, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import {
  factsOf,
  hasSoundPart,
  isActive,
  isFileFacts,
  placeInQueue,
  safeName,
  sourceOf,
  type DownloadRecord,
  type DownloadStatus,
  type FileFacts,
  type FileOption,
  type Part,
} from '../../core/downloads.ts';
import type { Resource } from '../../core/resources.ts';
import { EXPORT_FORMATS, isCueSet, isExport, type ExportFormat } from '../../core/timedtext.ts';
import { ERROR_COPY, formatBytes, formatTime } from '../copy.ts';
import { saveFile } from '../files.ts';
import { useAlloy } from '../store.ts';
import { trackDetail, trackName } from '../tracks.ts';
import { Button, IconButton } from './controls.tsx';

const sizeOf = ({ width, height }: FileOption) => (width && height ? `${width} × ${height}` : null);
/** What is known about a file, and nothing about what is not. */
const describeFile = (file: FileOption) =>
  [
    factsOf(file.format).name,
    sizeOf(file) ??
      (file.label
        ? `listed as ${file.label}`
        : factsOf(file.format).kind === 'video' && 'resolution not known'),
  ]
    .filter(Boolean)
    .join(', ');

/** A still from the player if the browser allows one, and a symbol otherwise. */
function Still({ resource, round }: { resource: Resource; round: number }) {
  const { ask } = useAlloy();
  const [picture, setPicture] = useState<string | null>(null);
  const { target, element } = resource.player;
  const { tabId, documentId, mediaId } = target;
  const wanted =
    resource.category !== 'text' && element.kind === 'video' && element.saving.block !== 'protected';
  useEffect(() => {
    if (!wanted) return;
    let mounted = true;
    void ask('media.picture', { target: { tabId, documentId, mediaId } }).then((reply) => {
      if (mounted && typeof reply?.value === 'string') setPicture(reply.value);
    });
    return () => {
      mounted = false;
    };
    // A new round asks again, for a film that has moved on from its black beginning.
  }, [ask, tabId, documentId, mediaId, wanted, round]);
  const Icon = resource.category === 'text' ? FileText : element.kind === 'video' ? Clapperboard : AudioLines;
  return (
    <div className="still">
      <Icon size={16} strokeWidth={1.75} aria-hidden />
      {picture && <img src={picture} alt="" />}
    </div>
  );
}

function Fact({ name, value }: { name: string; value: string | null }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd className={value === null ? 'quiet' : undefined}>{value ?? 'Not known'}</dd>
    </div>
  );
}

/** One player that holds something: what it is, which version, and the button that saves it. */
export function MediaRow({ resource, round }: { resource: Resource; round: number }) {
  const { state, send, ask } = useAlloy();
  const { source, player, title, can } = resource;
  const { target, element } = player;
  const { files } = element.saving;
  const [name, setName] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [facts, setFacts] = useState<{ fileId: string; found: FileFacts | null } | null>(null);
  const [looking, setLooking] = useState(false);
  const nameId = useId();
  const file = files.find((f) => f.fileId === chosen) ?? files[0];
  const length = element.duration === null ? null : formatTime(element.duration);
  const ready = can.status === 'supported' && file;
  const known = file && facts?.fileId === file.fileId ? facts.found : null;
  const last = (part: Part) =>
    file && state?.downloads.find((d) => d.source === sourceOf(target, file.fileId, part));
  const record = last('whole');
  const start = (part: Part) =>
    file && void send('download.start', { target, fileId: file.fileId, name: name ?? title, part });
  const refusal = (part: Part) => {
    const running = last(part);
    if (!state?.canDownload) return 'Allow downloads first';
    return running && isActive(running) ? 'This file is already being saved' : null;
  };
  const look = async () => {
    if (!file) return;
    setLooking(true);
    const reply = await ask('download.facts', { target, fileId: file.fileId });
    setLooking(false);
    setFacts({ fileId: file.fileId, found: isFileFacts(reply?.value) ? reply.value : null });
  };
  return (
    <li className="row resource">
      <div className="identity">
        <Still resource={resource} round={round} />
        <div className="identity-text">
          <h3 className="clip" title={title}>
            {title}
          </h3>
          {ready ? (
            <p className="small quiet clip number">
              {describeFile(file)}
              {length !== null && `, ${length}`}
            </p>
          ) : (
            <p className="small quiet">{`${can.reason ?? 'Not available'}.`}</p>
          )}
        </div>
        {ready && (
          <Button
            primary
            label={`Save ${title}`}
            disabledReason={refusal('whole')}
            onClick={() => start('whole')}
          >
            Save
          </Button>
        )}
      </div>
      {ready && files.length > 1 && (
        <select
          className="select wide"
          aria-label={`Version of ${title}`}
          value={file.fileId}
          onChange={(e) => setChosen(e.currentTarget.value)}
        >
          {files.map((f) => (
            <option key={f.fileId} value={f.fileId}>
              {`${describeFile(f)}${f.current ? ', playing now' : ''}`}
            </option>
          ))}
        </select>
      )}
      {record && <Outcome record={record} />}
      {ready && (
        <details className="file-options">
          <summary>Details</summary>
          <div className="more">
            <dl className="facts small">
              <Fact name="Site" value={source.site} />
              <Fact name="Format" value={factsOf(file.format).name} />
              {factsOf(file.format).kind === 'video' && <Fact name="Resolution" value={sizeOf(file)} />}
              {file.label && <Fact name="The page calls it" value={file.label} />}
              <Fact name="Length" value={length} />
              {known && factsOf(file.format).kind === 'video' && (
                <Fact
                  name="Frame rate"
                  value={known.frameRate === null ? null : `${known.frameRate} a second`}
                />
              )}
              {known && <Fact name="Size" value={known.size === null ? null : formatBytes(known.size)} />}
            </dl>
            {!known && (
              <Button
                label={`Look up the size of ${title}`}
                disabledReason={looking ? 'Asking the site' : null}
                onClick={() => void look()}
              >
                {looking ? 'Asking the site' : 'Look up size and frame rate'}
              </Button>
            )}
            {known?.frameRate === null && factsOf(file.format).kind === 'video' && (
              <p className="small quiet">The frame rate can be measured while the video plays at 1×.</p>
            )}
            <label htmlFor={nameId} className="small quiet">
              File name
            </label>
            <input
              id={nameId}
              type="text"
              maxLength={300}
              value={name ?? title}
              onChange={(e) => setName(e.currentTarget.value)}
            />
            <p className="small quiet">
              Saves as <span className="file-name">{safeName(name ?? title, file.format)}</span>
            </p>
            {hasSoundPart(file.format) && element.kind === 'video' && (
              <>
                <Button
                  label={`Save only the sound of ${title}`}
                  disabledReason={refusal('sound')}
                  onClick={() => start('sound')}
                >
                  Save only the sound
                </Button>
                <p className="small quiet">The original sound in an M4A file. Nothing is converted.</p>
              </>
            )}
          </div>
        </details>
      )}
    </li>
  );
}

/** How the last wish for this file is doing, next to the button that made it. */
function Outcome({ record }: { record: DownloadRecord }) {
  const extra = detail(record);
  return (
    <p className="small quiet number meta wrap">
      <span className={`state ${TONE[record.status] ?? 'quiet'}`}>{STATUS[record.status]}</span>
      {extra && <span className="row-site">{extra}</span>}
    </p>
  );
}

const EXPORT_NAMES: Record<ExportFormat, string> = { vtt: 'WebVTT', srt: 'SubRip', txt: 'plain text' };
const MIME: Record<ExportFormat, string> = { vtt: 'text/vtt', srt: 'text/plain', txt: 'text/plain' };

/** One text track, saved as a file without opening its transcript first. */
export function TextRow({ resource }: { resource: Resource & { category: 'text' } }) {
  const { ask } = useAlloy();
  const { track, index, title, can, player } = resource;
  const [format, setFormat] = useState<ExportFormat>('srt');
  const [saved, setSaved] = useState('');
  const { target } = player;
  const name = trackName(track, index);
  const save = async () => {
    const opened = await ask('text.open', { target, trackId: track.trackId });
    if (!isCueSet(opened?.value)) return;
    const { trackId } = track;
    const reply = await ask('text.export', {
      target,
      trackId,
      revision: opened.value.revision,
      format,
      offset: 0,
    });
    if (!isExport(reply?.value)) return;
    saveFile(reply.value.name, reply.value.text, MIME[format]);
    setSaved(`Saved ${reply.value.name}`);
  };
  return (
    <li className="row resource">
      <div className="identity">
        <Still resource={resource} round={0} />
        <div className="identity-text">
          <h3 className="clip" title={name}>
            {name}
          </h3>
          <p className="small quiet clip">{`${trackDetail(track)}. ${title}`}</p>
          {can.status !== 'supported' && <p className="small quiet">{`${can.reason ?? 'Not available'}.`}</p>}
        </div>
        {can.status === 'supported' && (
          <>
            <select
              className="select"
              aria-label={`Format for ${name} of ${title}`}
              value={format}
              onChange={(e) => setFormat(EXPORT_FORMATS.find((f) => f === e.currentTarget.value) ?? 'srt')}
            >
              {EXPORT_FORMATS.map((f) => (
                <option key={f} value={f}>
                  {f.toUpperCase()}
                </option>
              ))}
            </select>
            <Button label={`Save ${name} of ${title} as ${EXPORT_NAMES[format]}`} onClick={() => void save()}>
              Save
            </Button>
          </>
        )}
      </div>
      <p role="status" className={saved ? 'small quiet' : 'visually-hidden'}>
        {saved}
      </p>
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
  if (d.status === 'preparing' && d.received === 0) return null;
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
              onClick={() => void send('download.clear', { keys: [key] })}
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
