'use client';

import { useEffect, useRef, useState } from 'react';

import { copyShortcut, copyText } from '@/lib/ui/copy-text';
import { buttonClass } from '@/ui/Button';
import { Icon } from '@/ui/icons';

/**
 * The other way to hire: hand the agent to the buyer's own AI assistant.
 *
 * One button, and what happens next under it. Copying is refused in some
 * embedded browsers, where a button that only says "failed" leaves nothing
 * to select, so the text itself is shown there, already selected.
 */
export function CopyForAssistant({ prompt }: { prompt: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (state === 'failed') field.current?.select();
  }, [state]);

  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={async () => setState((await copyText(prompt)) ? 'copied' : 'failed')} className={buttonClass('secondary', 'm', 'w-full')}>
        {state === 'copied' ? <Icon.Check size={15} className="text-ok" aria-hidden /> : <Icon.Copy size={15} aria-hidden />}
        {state === 'copied' ? 'Copied for your AI assistant' : 'Copy for your AI assistant'}
      </button>
      {state === 'failed' && (
        <textarea ref={field} readOnly rows={4} value={prompt} aria-label="The text to copy" className="t-readout w-full rounded-[10px] border border-rule bg-sunken p-2.5 text-[11.5px] leading-snug text-ink" />
      )}
      {/* On a short screen this waits until it is wanted, so who built the agent stays in view. */}
      <p role="status" className={state === 'idle' ? 'rail-note text-[12px] leading-snug text-ink-3' : 'text-[12px] leading-snug text-ink-2'}>
        {state === 'copied' && <strong className="font-semibold text-ink">Now paste it into your assistant. </strong>}
        {state === 'failed' && <strong className="font-semibold text-ink">This browser blocked the copy. Press {copyShortcut()}, then paste it into your assistant. </strong>}
        It reads this agent&rsquo;s record, writes the brief with you, and gives you a link to pay from your own wallet.
      </p>
    </div>
  );
}
