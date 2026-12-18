import React, { useMemo, useState } from 'react';
import { Image as ImageIcon, FileText, Link2, ExternalLink, Volume2, Video } from 'lucide-react';
import { formatDate, mediaNameOf, mediaTypeOf } from '../../../utils/whatsappMessageFormatters';

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

/**
 * Shows every photo, video, audio clip, PDF/document, and web link shared
 * inside the active conversation so agents never scroll back days of chat.
 */
export default function MediaGalleryTab({ chatMediaFiles = [], messages = [], onViewMedia }) {
  const [filter, setFilter] = useState('media'); // 'media' | 'docs' | 'links'

  const { photosAndVideos, docsAndAudio, sharedLinks } = useMemo(() => {
    const pv = [];
    const da = [];
    const links = [];
    const seenUrls = new Set();

    const activeMedia = (chatMediaFiles || []).filter((m) => !m.deleted_at);
    for (const m of [...activeMedia].reverse()) {
      const mime = mediaTypeOf(m);
      if (m.message_type === 'image' || mime.startsWith('image/') || m.message_type === 'video' || mime.startsWith('video/')) {
        pv.push(m);
      } else {
        da.push(m);
      }
    }

    for (const m of [...(messages || [])].reverse()) {
      if (!m || m.deleted_at || !m.message_text) continue;
      const matches = m.message_text.match(URL_REGEX);
      if (!matches) continue;
      for (const rawUrl of matches) {
        const cleanUrl = rawUrl.replace(/[),.;!?]+$/, '');
        if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
        seenUrls.add(cleanUrl);
        links.push({
          id: `${m.id}_${cleanUrl}`,
          url: cleanUrl,
          text: m.message_text,
          timestamp: m.message_timestamp,
          direction: m.direction,
        });
      }
    }

    return { photosAndVideos: pv, docsAndAudio: da, sharedLinks: links };
  }, [chatMediaFiles, messages]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
        <button
          type="button"
          onClick={() => setFilter('media')}
          className={`py-1.5 px-2 rounded-lg transition cursor-pointer ${
            filter === 'media'
              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Media ({photosAndVideos.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('docs')}
          className={`py-1.5 px-2 rounded-lg transition cursor-pointer ${
            filter === 'docs'
              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Docs ({docsAndAudio.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('links')}
          className={`py-1.5 px-2 rounded-lg transition cursor-pointer ${
            filter === 'links'
              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Links ({sharedLinks.length})
        </button>
      </div>

      {filter === 'media' && (
        photosAndVideos.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400 space-y-1.5">
            <ImageIcon className="w-7 h-7 mx-auto opacity-40" />
            <p>No photos or videos shared in this chat yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {photosAndVideos.map((m) => {
              const isVideo = m.message_type === 'video' || mediaTypeOf(m).startsWith('video/');
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onViewMedia?.(m)}
                  className="relative aspect-square rounded-xl overflow-hidden border border-slate-200/80 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:opacity-90 transition cursor-pointer group"
                  title={mediaNameOf(m)}
                >
                  {isVideo ? (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-white gap-1">
                      <Video className="w-5 h-5" />
                      <span className="text-[9px] font-semibold">Video</span>
                    </div>
                  ) : (
                    <img
                      src={m.media_url}
                      alt={mediaNameOf(m)}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )
      )}

      {filter === 'docs' && (
        docsAndAudio.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400 space-y-1.5">
            <FileText className="w-7 h-7 mx-auto opacity-40" />
            <p>No PDFs, vouchers or voice notes shared yet.</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {docsAndAudio.map((m) => {
              const isAudio = m.message_type === 'audio' || mediaTypeOf(m).startsWith('audio/');
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onViewMedia?.(m)}
                  className="w-full flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 text-emerald-600">
                    {isAudio ? <Volume2 className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {isAudio ? 'Voice Note / Audio' : mediaNameOf(m)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {formatDate(m.message_timestamp)} · {m.direction === 'outbound' ? 'Sent' : 'Received'}
                    </div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              );
            })}
          </div>
        )
      )}

      {filter === 'links' && (
        sharedLinks.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400 space-y-1.5">
            <Link2 className="w-7 h-7 mx-auto opacity-40" />
            <p>No links shared in this conversation yet.</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {sharedLinks.map((item) => (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="block p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-emerald-300 dark:hover:border-emerald-700 transition"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <span className="truncate">{item.url}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                  {item.text}
                </div>
              </a>
            ))}
          </div>
        )
      )}
    </div>
  );
}
