import React, { useState } from 'react';
import { Plus, Trash2, ArrowUp, ArrowDown, List, Highlighter, AlignLeft, FileText } from 'lucide-react';

const PRESETS = [
  { title: 'Cancellation Policy', style: 'list', items: ['30+ days before departure: 100% refund (minus processing fee)', '15–29 days before departure: 50% refund', 'Less than 15 days / No-show: No refund'] },
  { title: 'Important Travel Note', style: 'highlight', text: 'Carry valid original government photo ID during the trip. Weather or roadblocks may alter local sightseeing.' },
  { title: 'Payment Terms', style: 'list', items: ['25% advance to confirm booking & block seats', 'Remaining 75% payable 7 days before departure'] },
  { title: 'Things to Carry', style: 'list', items: ['Comfortable trekking/walking shoes', 'Warm layer / jacket & rain poncho', 'Personal medication & power bank'] },
];

const STYLES = [
  { key: 'list', label: 'Bullet List', icon: List },
  { key: 'highlight', label: 'Highlight Box', icon: Highlighter },
  { key: 'paragraph', label: 'Paragraph Text', icon: AlignLeft },
];

export default function CustomSectionsEditor({ sections = [], onChange }) {
  const [bulletInputs, setBulletInputs] = useState({});

  const addSection = (preset = null) => {
    const id = `sec-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const next = {
      id,
      title: preset?.title || '',
      style: preset?.style || 'list',
      items: preset?.items ? [...preset.items] : [],
      text: preset?.text || '',
    };
    onChange([...sections, next]);
  };

  const updateSection = (idx, patch) => {
    onChange(sections.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const changeStyle = (idx, newStyle) => {
    const sec = sections[idx];
    if (!sec || sec.style === newStyle) return;

    // Keep user's typed content when switching between list <-> text styles
    let nextItems = Array.isArray(sec.items) ? sec.items : [];
    let nextText = sec.text || '';

    if (newStyle === 'list' && nextItems.length === 0 && nextText.trim()) {
      nextItems = nextText.split('\n').map((l) => l.trim()).filter(Boolean);
    } else if (newStyle !== 'list' && !nextText.trim() && nextItems.length > 0) {
      nextText = nextItems.join('\n');
    }

    updateSection(idx, { style: newStyle, items: nextItems, text: nextText });
  };

  const removeSection = (idx) => {
    onChange(sections.filter((_, i) => i !== idx));
  };

  const moveSection = (idx, delta) => {
    const target = idx + delta;
    if (target < 0 || target >= sections.length) return;
    const copy = [...sections];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChange(copy);
  };

  const addBulletItem = (idx) => {
    const sec = sections[idx];
    const raw = String(bulletInputs[sec.id] || '').trim();
    if (!raw) return;
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    updateSection(idx, { items: [...(sec.items || []), ...lines] });
    setBulletInputs((prev) => ({ ...prev, [sec.id]: '' }));
  };

  const removeBulletItem = (secIdx, itemIdx) => {
    const sec = sections[secIdx];
    updateSection(secIdx, { items: (sec.items || []).filter((_, i) => i !== itemIdx) });
  };

  return (
    <div className="space-y-3 pt-2 border-t border-slate-200">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
            <FileText size={15} className="text-brand-600" />
            <span>Custom Sections & Policies (Optional)</span>
          </h4>
          <p className="text-[11px] text-slate-400">
            Add Cancellation Policy, Payment Terms, Notes or Special Highlights in list, highlight, or paragraph format.
          </p>
        </div>
        <button
          type="button"
          onClick={() => addSection(null)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-2xs transition cursor-pointer shrink-0 self-start sm:self-auto"
        >
          <Plus size={14} /> Add Section
        </button>
      </div>

      {/* 1-Click Presets */}
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((preset) => (
          <button
            key={preset.title}
            type="button"
            onClick={() => addSection(preset)}
            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-brand-50 border border-slate-200 hover:border-brand-300 text-[11px] font-semibold text-slate-700 hover:text-brand-700 transition cursor-pointer"
          >
            + {preset.title}
          </button>
        ))}
      </div>

      {sections.length > 0 && (
        <div className="space-y-3">
          {sections.map((sec, idx) => (
            <div
              key={sec.id || idx}
              className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 space-y-3 shadow-2xs"
            >
              {/* Title + Order / Delete Controls */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={sec.title || ''}
                  onChange={(e) => updateSection(idx, { title: e.target.value })}
                  placeholder="Section Title (e.g. Cancellation Policy, Special Note)"
                  className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                />
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveSection(idx, -1)}
                  className="p-2 rounded-lg bg-white border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                  title="Move Up"
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  disabled={idx === sections.length - 1}
                  onClick={() => moveSection(idx, 1)}
                  className="p-2 rounded-lg bg-white border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                  title="Move Down"
                >
                  <ArrowDown size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => removeSection(idx)}
                  className="p-2 rounded-lg bg-white border border-rose-200 text-rose-500 hover:bg-rose-50 cursor-pointer"
                  title="Remove Section"
                >
                  <Trash2 size={13} />
                </button>
              </div>

              {/* Format Selector */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-1">Format:</span>
                {STYLES.map((st) => {
                  const Icon = st.icon;
                  const active = (sec.style || 'list') === st.key;
                  return (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => changeStyle(idx, st.key)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                        active
                          ? st.key === 'highlight'
                            ? 'bg-amber-500 border-amber-500 text-white shadow-2xs'
                            : 'bg-brand-600 border-brand-600 text-white shadow-2xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <Icon size={12} />
                      <span>{st.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Section Content Input */}
              {(sec.style || 'list') === 'list' ? (
                <div className="space-y-2">
                  {(sec.items || []).length > 0 && (
                    <ul className="space-y-1.5">
                      {(sec.items || []).map((item, i) => (
                        <li
                          key={i}
                          className="flex items-start justify-between gap-2 bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5 text-xs text-slate-700"
                        >
                          <span className="flex items-start gap-2">
                            <span className="text-brand-600 font-bold mt-0.5">•</span>
                            <span>{item}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => removeBulletItem(idx, i)}
                            className="text-slate-400 hover:text-rose-500 shrink-0 cursor-pointer"
                            title="Remove line"
                          >
                            <Trash2 size={12} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={bulletInputs[sec.id] || ''}
                      onChange={(e) => setBulletInputs((prev) => ({ ...prev, [sec.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addBulletItem(idx);
                        }
                      }}
                      placeholder="Add a point and press Enter…"
                      className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                    />
                    <button
                      type="button"
                      onClick={() => addBulletItem(idx)}
                      className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </div>
              ) : (
                <textarea
                  rows={3}
                  value={sec.text || ''}
                  onChange={(e) => updateSection(idx, { text: e.target.value })}
                  placeholder={
                    sec.style === 'highlight'
                      ? 'Write important callout message that will stand out in a highlighted box…'
                      : 'Write policy details or normal paragraph description…'
                  }
                  className={`w-full rounded-xl border px-3 py-2 text-xs text-slate-700 focus:outline-none focus:ring-2 ${
                    sec.style === 'highlight'
                      ? 'bg-amber-50/70 border-amber-200 focus:ring-amber-400/30 focus:border-amber-400'
                      : 'bg-white border-slate-200 focus:ring-brand-500/20 focus:border-brand-500'
                  }`}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
