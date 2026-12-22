'use client';

import { useEffect, useRef, useState } from 'react';

import { copyShortcut, copyText } from '@/lib/ui/copy-text';
import { AssistantMarks } from '@/ui/AssistantMarks';
import { Icon } from '@/ui/icons';

/**
 * The other way to hire: hand the agent to the buyer's own AI assistant.
 *
 * A small card of its own that is one button. It copies the prompt and then
 * says what to do with it, in the same two lines, so nothing under it moves.
 * Copying is refused in some embedded browsers, where a button that only says
 * "failed" leaves nothing to select, so the text itself is shown there,
 * already selected.
 */
export function CopyForAssistant({ prompt }: { prompt: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (state === 'failed') field.current?.select();
  }, [state]);

  const [title, line] = {
    idle: ['I have an AI assistant', 'Copy a prompt to hire with it'],
    copied: ['Prompt copied', 'Now paste it into your assistant'],
    failed: ['Copy this text', `Press ${copyShortcut()}, then paste it into your assistant`],
  }[state];

  return (
    <section aria-label="Hire with your AI assistant" data-scout-avoid className="shrink-0 overflow-hidden rounded-[16px] border border-rule bg-raised">
      <button
        type="button"
        onClick={async () => setState((await copyText(prompt)) ? 'copied' : 'failed')}
        title="Your assistant reads this agent’s record, writes the brief with you, and gives you a link to pay from your own wallet."
        className="group flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-sunken/50"
      >
        <AssistantMarks />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[14px] font-semibold leading-[19px] text-ink">{title}</span>
          <span className="text-[12px] leading-[17px] text-ink-3">{line}</span>
        </span>
        {state === 'copied' ? <Icon.Check size={16} className="shrink-0 text-ok" aria-hidden /> : <Icon.Copy size={16} className="shrink-0 text-ink-3 group-hover:text-ink" aria-hidden />}
      </button>
      {state === 'failed' && (
        <div className="px-5 pb-4">
          <textarea ref={field} readOnly rows={4} value={prompt} aria-label="The text to copy" className="t-readout w-full rounded-[10px] border border-rule bg-sunken p-2.5 text-[11.5px] leading-snug text-ink" />
        </div>
      )}
      {/* A changed button is not read out on its own. */}
      <span role="status" className="sr-only">
        {state === 'idle' ? '' : `${title}. ${line}.`}
      </span>
    </section>
  );
}
