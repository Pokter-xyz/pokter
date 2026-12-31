import type { SigningStep } from '@/lib/wallet/device/signer/client';
import { SIGNER_NAME } from '@/lib/wallet/device/signer/origin';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/icons';
import { Status } from './parts';

const WHAT: Record<SigningStep['ask']['kind'], string> = {
  create: 'make your wallet',
  open: 'open your wallet',
  key: 'see your key',
  sign: 'check it and approve with your passkey',
};

/** Where the person should be looking while the signing page is up, or the tap a browser wants before it opens one. */
export function SigningStatus({ step, titleId }: { step: SigningStep; titleId?: string }) {
  const waiting = step.stage === 'open';
  return (
    <Status
      busy={waiting}
      picture={<Icon.Key size={24} />}
      title={waiting ? `Continue on ${SIGNER_NAME}` : 'One more tap'}
      titleId={titleId}
      actions={
        <>
          <Button size="l" onClick={step.show}>
            {waiting ? 'Show the window' : 'Continue'}
          </Button>
          <Button intent="ghost" onClick={step.cancel}>
            Cancel
          </Button>
        </>
      }
    >
      <p>
        {waiting ? 'A new window opened.' : `Pokter’s signing page, ${SIGNER_NAME}, opens in its own window.`} Use it to {WHAT[step.ask.kind]}. It closes by itself.
      </p>
      <p className="text-[13px] text-ink-3">Check that its address says {SIGNER_NAME}. Your passkey works nowhere else.</p>
    </Status>
  );
}
