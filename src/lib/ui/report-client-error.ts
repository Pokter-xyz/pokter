/** Writes a fault in this browser to the server's log (`/api/client-errors`), which otherwise never hears of it. */
export function reportClientError(error: { message: string; digest?: string; stack?: string }): void {
  void fetch('/api/client-errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: error.message, digest: error.digest ?? null, path: window.location.pathname, stack: error.stack ?? null }),
    keepalive: true,
  }).catch(() => {});
}
