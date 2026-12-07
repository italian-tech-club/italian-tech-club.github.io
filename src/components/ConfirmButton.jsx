import { useState } from 'react';

const TONES = {
  danger: 'bg-itc-red text-white hover:bg-red-700',
  primary: 'bg-itc-green text-white hover:bg-emerald-700',
};

/**
 * A button that asks its question in the page instead of a window.confirm()
 * popup. Native popups freeze the tab and cannot be clicked by browser agents,
 * which made admin actions impossible to automate. The first click shows the
 * question with a "yes" button and Cancel; the action runs on the second.
 * There is deliberately no auto-cancel timer: an agent may take a while
 * between reading the question and answering it.
 */
export default function ConfirmButton({
  question,
  confirmLabel = 'Yes',
  tone = 'danger',
  onConfirm,
  disabled,
  className,
  title,
  children,
}) {
  const [armed, setArmed] = useState(false);

  if (!armed) {
    return (
      <button type="button" onClick={() => setArmed(true)} disabled={disabled} title={title} className={className}>
        {children}
      </button>
    );
  }

  return (
    // Bounded and wrapping: rows keep their action column at its natural
    // width, so one long line (an event title in the question) would push the
    // buttons off the card.
    <span
      role="group"
      aria-label={question}
      className="inline-flex flex-wrap items-center justify-end gap-2 max-w-[min(18rem,60vw)]"
      onKeyDown={(event) => { if (event.key === 'Escape') setArmed(false); }}
    >
      <span className="basis-full text-right text-xs font-semibold text-slate-700 dark:text-slate-200 break-words">{question}</span>
      <button
        type="button"
        autoFocus
        disabled={disabled}
        onClick={() => { setArmed(false); onConfirm(); }}
        className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors disabled:opacity-50 ${TONES[tone] || TONES.danger}`}
      >
        {confirmLabel}
      </button>
      <button
        type="button"
        onClick={() => setArmed(false)}
        className="px-3 py-1.5 rounded-full text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
      >
        Cancel
      </button>
    </span>
  );
}
