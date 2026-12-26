import React from 'react';
import AiCostTag from '../ai/AiCostTag.jsx';

/** Asked before a brochure is uploaded: should AI read it, or is it only stored? */
export default function PdfReadChoice({ readWithAi, onChange, aiLocked, disabled }) {
  const options = [
    {
      value: true,
      title: <>Read with AI <AiCostTag feature="itinerary_pdf" className="font-semibold text-violet-700" /></>,
      text: 'AI fills the form from your PDF. Check it, then save. AI can then answer customers about price, dates and the day plan.',
      locked: aiLocked,
    },
    {
      value: false,
      title: <>Only keep the PDF <span className="font-semibold text-slate-500">(0 credits)</span></>,
      text: 'AI can send this PDF to customers but cannot answer questions from it. Fill price, departure days, pickup cities and day plan yourself.',
    },
  ];

  return (
    <fieldset className="space-y-1.5" disabled={disabled}>
      <legend className="text-[11px] font-bold text-slate-700 mb-1.5">When you upload a PDF:</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {options.map((opt) => {
          const active = readWithAi === opt.value;
          return (
            <label
              key={String(opt.value)}
              className={`flex items-start gap-2 p-2.5 rounded-xl border transition ${
                opt.locked ? 'opacity-50 cursor-not-allowed bg-slate-50 border-slate-200' : `cursor-pointer bg-white ${active ? 'border-teal-500 ring-1 ring-teal-500' : 'border-slate-200 hover:border-teal-300'}`
              }`}
            >
              <input
                type="radio"
                name="pdf-read-choice"
                className="mt-0.5 accent-teal-600"
                checked={active}
                disabled={opt.locked}
                onChange={() => onChange(opt.value)}
              />
              <span className="min-w-0">
                <span className="block text-xs font-bold text-slate-800">{opt.title}</span>
                <span className="block text-[11px] text-slate-600 leading-relaxed mt-0.5">
                  {opt.locked ? 'AI is not available on your plan right now.' : opt.text}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
