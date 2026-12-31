/*
 * Serves the built signing page and nothing else. No dependencies.
 *
 * Every other path is a plain 404. That matters for one of them:
 * /.well-known/webauthn is where an address may let other sites use its
 * passkeys, and this one must never answer there.
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const read = (name) => readFileSync(new URL(`./dist/${name}`, import.meta.url), 'utf8');
const page = read('index.html');
const headers = JSON.parse(read('headers.json'));
const port = Number(process.env.PORT ?? 8080);

createServer((request, response) => {
  const path = (request.url ?? '/').split('?')[0];
  const reads = request.method === 'GET' || request.method === 'HEAD';
  if (path === '/' && reads) return response.writeHead(200, headers).end(request.method === 'HEAD' ? undefined : page);
  return response.writeHead(path === '/' ? 405 : 404, { 'Content-Type': 'text/plain', 'X-Content-Type-Options': 'nosniff' }).end(path === '/' ? 'Not allowed' : 'Not found');
}).listen(port, process.env.HOST ?? '0.0.0.0', () => console.log(`signing page on ${port}`));
