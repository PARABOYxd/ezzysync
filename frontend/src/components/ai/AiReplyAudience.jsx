import React, { useId, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import AiSwitch from './AiSwitch.jsx';
import { useToast } from '../../hooks/useToast.jsx';
import { useConfirm } from '../../hooks/useConfirm.jsx';
import { whatsappWebService } from '../../services/whatsappWebService';

const count = (n) => Number(n || 0).toLocaleString('en-IN');
const chatWord = (n) => `${count(n)} ${Number(n) === 1 ? 'chat' : 'chats'}`;

/**
 * Who "Autopilot replies" answers: new customers, and the chats that
 * already exist. Both only matter while that switch is on, so they sit inside
 * its card and are greyed out when it is off.
 */
export default function AiReplyAudience({ active, overview, onChanged, onConnectWhatsApp }) {
  const toast = useToast();
  const confirm = useConfirm();
  const newId = useId();
  const [saving, setSaving] = useState(null);

  const { ai, qr, routing } = overview;
  const locked = !active || Boolean(saving);
  const notConnected = !routing.newChatsUse && !['connected', 'connecting'].includes(qr.status);
  const answersNobody = !ai.autopilotForNewChats && ai.chatsWithAiOn === 0;

  const run = async (key, request, done) => {
    setSaving(key);
    try {
      toast.success(done(await request()));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not change this. Please try again.');
    }
    // Read back either way, so the screen shows what is really saved.
    await onChanged();
    setSaving(null);
  };

  const changeNew = (on) => run(
    'new',
    () => whatsappWebService.toggleAiAutopilot(on),
    () => (on ? 'AI will answer new customers.' : 'New customers will wait for you.')
  );

  const changeOld = async (on) => {
    const ok = await confirm({
      title: on ? 'Give all old chats to AI?' : 'Take all chats back from AI?',
      message: on
        ? `AI will answer all ${chatWord(ai.totalChats)}, 1 credit for each customer message. Customers who are waiting now may get a reply straight away.`
        : `AI will stop answering ${chatWord(ai.chatsWithAiOn)}. You will reply yourself.`,
      danger: !on,
      confirmText: on ? 'Give all to AI' : 'Take all back',
    });
    if (!ok) return;
    await run('old', () => whatsappWebService.setAiForAllChats(on), ({ updated }) => `${chatWord(updated)} ${on ? 'given to AI' : 'taken back'}.`);
  };

  return (
    <div className="mt-3 space-y-2">
      <div className={`rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-slate-100 dark:divide-zinc-800 ${active ? '' : 'opacity-60'}`}>
        <div className="flex items-center justify-between gap-3 px-3 py-2.5">
          <div className="min-w-0">
            <p id={newId} className="text-xs font-semibold text-slate-900 dark:text-zinc-100">New customers</p>
            <p className="text-[11px] text-slate-600 dark:text-zinc-400">AI answers people who message you for the first time.</p>
          </div>
          <AiSwitch labelledBy={newId} on={active && ai.autopilotForNewChats} busy={saving === 'new'} disabled={locked} onChange={changeNew} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100">Old chats</p>
            <p className="text-[11px] text-slate-600 dark:text-zinc-400">
              {ai.totalChats === 0 ? 'You have no chats yet.' : `${count(ai.chatsWithAiOn)} of ${chatWord(ai.totalChats)} with AI.`}
              {ai.chatsNeedingHuman > 0 && ` ${count(ai.chatsNeedingHuman)} waiting for you.`}
            </p>
          </div>
          {ai.totalChats > 0 && (
            <div className="flex gap-2">
              {ai.chatsWithAiOn < ai.totalChats && (
                <button type="button" disabled={locked} onClick={() => changeOld(true)} className="btn-secondary px-3 py-2 text-xs disabled:opacity-60 disabled:cursor-not-allowed">
                  {saving === 'old' ? 'Saving…' : 'Give all to AI'}
                </button>
              )}
              {ai.chatsWithAiOn > 0 && (
                <button type="button" disabled={locked} onClick={() => changeOld(false)} className="btn-secondary px-3 py-2 text-xs disabled:opacity-60 disabled:cursor-not-allowed">
                  Take all back
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {active && (notConnected || answersNobody) && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-700 dark:text-zinc-300">
          <AlertTriangle size={14} className="text-amber-500 shrink-0" />
          {notConnected ? 'WhatsApp is not connected, so AI cannot reply yet.' : 'AI is not replying to anyone yet. Turn on New customers, or give old chats to AI.'}
          {notConnected && (
            <button type="button" onClick={onConnectWhatsApp} className="font-semibold text-brand-700 dark:text-brand-400 hover:underline cursor-pointer">
              Connect WhatsApp
            </button>
          )}
        </p>
      )}
      <p className="text-[11px] text-slate-500 dark:text-zinc-400">To change one chat only, open it and use the AI button at the top.</p>
    </div>
  );
}
