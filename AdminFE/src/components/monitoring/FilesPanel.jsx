import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Download, Eye, File, FileText, Folder, Image, Lock, Music, Video, X } from 'lucide-react';
import api from '../../api';
import { buttonClass, Card, ErrorNote, formatBytes, formatDateTime, inputClass, Loading, RefreshButton, saveFile, tableHeadClass, Unavailable, useMonitor } from './shared';

/** Bigger files are only downloaded, so a preview never freezes the browser. */
const MAX_PREVIEW_BYTES = 50 * 1000 * 1000;

function fileIcon(type) {
  if (type?.startsWith('image/')) return Image;
  if (type?.startsWith('video/')) return Video;
  if (type?.startsWith('audio/')) return Music;
  return type === 'application/pdf' ? FileText : File;
}

async function fetchFile(bucket, key, signal) {
  try {
    const res = await api.get('/monitor/files/open', { params: { bucket, key }, responseType: 'blob', signal });
    return res.data;
  } catch (err) {
    if (signal?.aborted) return null;
    // With a blob request, the server's message arrives as a blob too.
    const text = await err.response?.data?.text?.().catch(() => '');
    let message = '';
    try { message = JSON.parse(text).error; } catch { /* not JSON */ }
    throw new Error(message || 'Could not open this file. Try again.');
  }
}

function Preview({ bucket, file, onClose }) {
  const [url, setUrl] = useState('');
  const [blob, setBlob] = useState(null);
  const [error, setError] = useState('');
  const closeButton = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = '';
    fetchFile(bucket, file.key, controller.signal)
      .then((data) => {
        if (!data || controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(data);
        setBlob(data);
        setUrl(objectUrl);
      })
      .catch((err) => setError(err.message));
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [bucket, file.key]);

  useEffect(() => {
    const before = document.activeElement;
    closeButton.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, [onClose]);

  const fail = () => setError('This file cannot be shown here. Download it instead.');
  return (
    <div className="!m-0 fixed inset-0 z-50 bg-slate-950/70 p-3 sm:p-6 flex items-center justify-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={file.name}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl h-full max-h-[90vh] flex flex-col bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 p-3 border-b border-slate-200 dark:border-zinc-800">
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 dark:text-zinc-100 truncate">{file.name}</div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">{formatBytes(file.bytes)} · {formatDateTime(file.modifiedAt)}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" disabled={!blob} onClick={() => saveFile(blob, file.name)} className={buttonClass}><Download size={13} /> Download</button>
            <button type="button" ref={closeButton} onClick={onClose} aria-label="Close" className={`${buttonClass} !px-2`}><X size={15} /></button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-auto bg-slate-100 dark:bg-zinc-950 flex items-center justify-center p-2">
          {error && <ErrorNote message={error} />}
          {!error && !url && <Loading label="Opening file…" />}
          {!error && url && file.type.startsWith('image/') && <img src={url} alt={file.name} onError={fail} className="max-w-full max-h-full object-contain" />}
          {!error && url && file.type === 'application/pdf' && <iframe src={url} title={file.name} className="w-full h-full bg-white rounded-lg" />}
          {!error && url && file.type.startsWith('video/') && <video src={url} controls onError={fail} className="max-w-full max-h-full" />}
          {!error && url && file.type.startsWith('audio/') && <audio src={url} controls onError={fail} />}
        </div>
      </div>
    </div>
  );
}

function FolderPath({ data, onOpen }) {
  const parts = [{ name: data.bucket, prefix: '' }, ...data.path];
  return (
    <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1 text-xs min-w-0">
      {parts.map((part, i) => (
        <React.Fragment key={part.prefix}>
          {i > 0 && <ChevronRight size={12} className="text-slate-400 shrink-0" />}
          {i === parts.length - 1
            ? <span aria-current="page" className="font-bold text-slate-900 dark:text-zinc-100 break-all">{part.agency || part.name}</span>
            : <button type="button" onClick={() => onOpen(part.prefix)} className="font-semibold text-amber-700 dark:text-amber-400 hover:underline break-all text-left cursor-pointer">{part.agency || part.name}</button>}
        </React.Fragment>
      ))}
    </nav>
  );
}

/** Look inside the Cloudflare R2 buckets. View and download only. */
export default function FilesPanel() {
  const [place, setPlace] = useState({ bucket: '', prefix: '' });
  // Cursors of the pages passed so far, so "Previous" can go back.
  const [cursors, setCursors] = useState([]);
  const [preview, setPreview] = useState(null);
  const [downloading, setDownloading] = useState('');
  const [fileError, setFileError] = useState('');

  const cursor = cursors[cursors.length - 1];
  const { data, loading, error, reload } = useMonitor('files', { bucket: place.bucket || undefined, prefix: place.prefix || undefined, cursor });
  const go = (bucket, prefix) => {
    setPlace({ bucket, prefix });
    setCursors([]);
    setFileError('');
  };
  const closePreview = React.useCallback(() => setPreview(null), []);

  const download = async (file) => {
    setDownloading(file.key);
    setFileError('');
    try {
      saveFile(await fetchFile(data.bucket, file.key), file.name);
    } catch (err) {
      setFileError(err.message);
    } finally {
      setDownloading('');
    }
  };

  if (!data) return loading ? <Loading label="Opening the bucket…" /> : <ErrorNote message={error} />;
  if (data.configured === false) return <Unavailable info={data} />;
  const empty = data.ok && !data.folders.length && !data.files.length;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            {data.buckets.length > 1 && (
              <select aria-label="Bucket" value={data.bucket} onChange={(e) => go(e.target.value, '')} className={`${inputClass} font-semibold`}>
                {data.buckets.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            )}
            {data.ok && <FolderPath data={data} onOpen={(prefix) => go(data.bucket, prefix)} />}
          </div>
          <RefreshButton onClick={reload} loading={loading} />
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
          <Lock size={12} className="shrink-0 mt-px" /> View and download only. Files can hold customers' passports and tickets, so each one opened is noted in the server log.
        </p>
      </Card>
      <ErrorNote message={error || fileError} />
      {!data.ok && <Unavailable info={data} />}
      {data.ok && (
        <Card className={`!p-0 overflow-hidden ${loading ? 'opacity-60' : ''}`}>
          <div className="relative overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className={tableHeadClass}>
                  <th className="py-3 px-4">Name</th>
                  <th className="py-3 px-3 text-right">Size</th>
                  <th className="py-3 px-3">Saved on</th>
                  <th className="py-3 px-4"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {data.folders.map((f) => (
                  <tr key={f.prefix} className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/40">
                    <td colSpan={4} className="p-0">
                      <button type="button" onClick={() => go(data.bucket, f.prefix)} className="w-full flex items-center gap-2 py-2.5 px-4 text-left cursor-pointer">
                        <Folder size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
                        <span className="font-bold text-slate-900 dark:text-zinc-100 break-all">{f.agency || f.name || '(no name)'}</span>
                        {f.agency && <span className="text-[11px] text-slate-500 dark:text-zinc-400 break-all">{f.name}</span>}
                      </button>
                    </td>
                  </tr>
                ))}
                {data.files.map((f) => {
                  const Icon = fileIcon(f.type);
                  const canView = f.type && f.bytes <= MAX_PREVIEW_BYTES;
                  return (
                    <tr key={f.key} className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/40">
                      <td className="py-2.5 px-4 min-w-[180px]">
                        <span className="flex items-center gap-2">
                          <Icon size={15} className="text-slate-400 shrink-0" />
                          <span className="font-semibold text-slate-700 dark:text-zinc-300 break-all">{f.name}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums text-slate-600 dark:text-zinc-400">{formatBytes(f.bytes)}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-zinc-400">{formatDateTime(f.modifiedAt)}</td>
                      <td className="py-2 px-4">
                        <div className="flex justify-end gap-1.5">
                          {canView && (
                            <button type="button" onClick={() => setPreview(f)} aria-label={`View ${f.name}`} className={`${buttonClass} !px-2 !py-1`}><Eye size={13} /> View</button>
                          )}
                          <button type="button" disabled={Boolean(downloading)} onClick={() => download(f)} aria-label={`Download ${f.name}`} className={`${buttonClass} !px-2 !py-1`}>
                            <Download size={13} className={downloading === f.key ? 'animate-pulse' : ''} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {empty && <tr><td colSpan={4} className="py-12 text-center text-slate-500 dark:text-zinc-400 font-semibold">This folder is empty.</td></tr>}
              </tbody>
            </table>
          </div>
          {(cursors.length > 0 || data.nextCursor) && (
            <div className="flex items-center justify-between gap-2 p-3 border-t border-slate-100 dark:border-zinc-800">
              <button type="button" disabled={!cursors.length || loading} onClick={() => setCursors((c) => c.slice(0, -1))} className={buttonClass}>Previous</button>
              <span className="text-[11px] text-slate-500 dark:text-zinc-400">Page {cursors.length + 1}</span>
              <button type="button" disabled={!data.nextCursor || loading} onClick={() => setCursors((c) => [...c, data.nextCursor])} className={buttonClass}>Next</button>
            </div>
          )}
        </Card>
      )}
      {preview && <Preview bucket={data.bucket} file={preview} onClose={closePreview} />}
    </div>
  );
}
