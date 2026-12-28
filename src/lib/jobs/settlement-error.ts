import { failureText } from '@/lib/altana/failures';
import { walletActionError } from '@/lib/wallet/errors';

/**
 * Turns an escrow failure into something a buyer can act on, by the
 * router's error selectors where the chain gave one.
 */
export function settlementError(error: unknown, expired: boolean): string {
  const message = walletActionError(error, 'Escrow action');
  const said = `${message}\n${failureText(error)}`;
  if (/0x17be5b7b/i.test(said)) {
    return 'The review window is still open, so the policy has not decided. Settle after it closes; refresh and try again then.';
  }
  if (/0x32d53d69/i.test(said)) {
    return 'This job was never registered with a dispute policy, so it can never be settled. After its deadline the escrow can be reclaimed. Nothing moved.';
  }
  if (/0x8e78f0cb/i.test(said)) {
    return 'The job is no longer awaiting settlement: it was already settled, refunded or reclaimed. Refresh to see its status. Nothing moved.';
  }
  if (/error occurred while executing calls|execution reverted|relay gave no reason/i.test(message)) {
    return expired
      ? 'The contract refused this call. Disputes are only accepted inside the review window, which has closed. Nothing moved.'
      : 'The contract refused this call and reported no reason. Nothing moved. Refresh the status and try again.';
  }
  return message;
}
