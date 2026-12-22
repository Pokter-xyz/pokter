'use client';

import { useEffect, useRef, useState } from 'react';

import { copyShortcut, copyText } from '@/lib/ui/copy-text';
import { buttonClass } from '@/ui/Button';
import { cn } from '@/lib/ui/cn';
import { Icon } from '@/ui/icons';

/**
 * The other way to hire: hand the agent to the buyer's own AI assistant.
 *
 * One button that says what to do next once it has copied, so nothing under
 * it moves; a tall window has room to explain it as well. Copying is refused
 * in some embedded browsers, where a button that only says "failed" leaves nothing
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
        {state === 'copied' ? 'Copied. Paste it into your assistant' : 'Copy for your AI assistant'}
      </button>
      {state === 'failed' && (
        <textarea ref={field} readOnly rows={4} value={prompt} aria-label="The text to copy" className="t-readout w-full rounded-[10px] border border-rule bg-sunken p-2.5 text-[11.5px] leading-snug text-ink" />
      )}
      {/* A changed button is not read out on its own. */}
      <span role="status" className="sr-only">
        {state === 'copied' ? 'Copied. Now paste it into your assistant.' : state === 'failed' ? `Not copied. Press ${copyShortcut()} to copy the selected text.` : ''}
      </span>
      <div className={cn('flex items-start gap-2.5 rounded-[10px] border border-rule bg-sunken/60 px-3 py-2.5', state !== 'failed' && 'panel-extra')}>
        <Icon.Info size={15} className="mt-px shrink-0 text-ink-2" aria-hidden />
        <p className="text-[12px] leading-snug text-ink-2">
          <strong className="block font-semibold text-ink">{state === 'failed' ? `Press ${copyShortcut()} to copy it, then paste it` : state === 'copied' ? 'Now paste it into your assistant' : 'Paste it into your assistant'}</strong>
          It reads this agent&rsquo;s record, writes the brief with you, and gives you a link to pay from your own wallet.
        </p>
      </div>
    </div>
  );
}
