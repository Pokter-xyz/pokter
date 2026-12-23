/** A request to one of Pokter's own routes, carrying the caller's headers so it is rate-limited and logged as them. */
export type InnerRequest = (path: string, payload: unknown) => Request;

export function innerRequestFor(request: Request): InnerRequest {
  const passed: Record<string, string> = Object.fromEntries(
    ['fly-client-ip', 'x-forwarded-for', 'user-agent', 'x-forwarded-host', 'x-forwarded-proto'].flatMap((header) =>
      request.headers.get(header) ? [[header, request.headers.get(header) as string]] : [],
    ),
  );
  const origin = new URL(request.url).origin;
  return (path, payload) =>
    new Request(new URL(path, origin).href, { method: 'POST', headers: { ...passed, 'content-type': 'application/json' }, body: JSON.stringify(payload) });
}
