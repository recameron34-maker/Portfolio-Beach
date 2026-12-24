/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript shared by the checks of the private portal */
// The site's real Worker with the private store, in Cloudflare's own runtime (workerd, through the
// Miniflare that wrangler brings), for checks of the private portal (decision 0041). The owner's
// key is made up for each run, nothing is kept after it, and nothing outside this machine is asked.
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timeCode } from '../../../../ChatGPT/hosting/team/auth.mjs';

const wrangler = createRequire(
  realpathSync(new URL('../../node_modules/wrangler/package.json', import.meta.url)),
);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};
export const ORIGIN = 'https://cameroncastle.com';
export const AREA = `${ORIGIN}/secret/team`;

/**
 * Starts the Worker over the built files of `dist` (apps/site/dist when it is not given). For a
 * browser it also listens on this machine, with a certificate made up for the run (way-in.mjs
 * leads the browser to it).
 */
export async function startPrivateWorker(
  dist = fileURLToPath(new URL('../../dist', import.meta.url)),
  { listen = false } = {},
) {
  const { Miniflare, convertV4MiniflareOptions } = wrangler('miniflare');
  const { build } = wrangler('esbuild');
  const bundled = await build({
    entryPoints: [
      fileURLToPath(new URL('../../../../ChatGPT/hosting/worker.mjs', import.meta.url)),
    ],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    loader: { '.html': 'text', '.txt': 'text' },
    logLevel: 'warning',
  });
  const ownerCode = randomBytes(32).toString('base64url');
  const lab = generateKeyPairSync('ed25519');
  const root = resolve(dist);
  const worker = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundled.outputFiles[0].text,
      compatibilityDate: '2026-10-01',
      ...(listen ? { host: '127.0.0.1', port: 0, https: true } : {}),
      bindings: {
        PE_ADMIN_DIGEST: createHash('sha256').update(ownerCode).digest('hex'),
        PE_OWNER_PUBLIC_KEY: lab.publicKey.export({ format: 'jwk' }).x,
      },
      durableObjects: { PE_TEAM: { className: 'TeamBook', useSQLite: true } },
      serviceBindings: {
        // The files as Cloudflare serves them for wrangler.toml: a folder answers its index.html.
        ASSETS: (request) => {
          const { pathname } = new URL(request.url);
          const path = join(root, decodeURIComponent(pathname));
          const file = path.endsWith('/') ? `${path}index.html` : path;
          return file.startsWith(root) && existsSync(file) && statSync(file).isFile()
            ? new Response(readFileSync(file), {
                headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' },
              })
            : new Response('Not found', { status: 404 });
        },
      },
    }),
  );
  const { port } = await worker.ready;

  /** One request as a browser at the site sends it. */
  const ask = (method, address, { cookie, headers = {}, body } = {}) =>
    worker.dispatchFetch(new URL(address, `${AREA}/`).href, {
      method,
      redirect: 'manual',
      headers: {
        ...(method === 'GET' ? {} : { origin: ORIGIN }),
        ...(cookie === undefined ? {} : { cookie }),
        ...headers,
      },
      ...(body === undefined ? {} : { body }),
    });
  const form = (address, values, cookie) =>
    ask('POST', address, {
      cookie,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(values).toString(),
    });
  const cookieOf = (answer) => answer.headers.get('set-cookie')?.split(';')[0] ?? '';

  /** Signs a person in over the pages, pairing their authenticator; answers the session's cookie. */
  async function signIn(code = ownerCode) {
    const step = cookieOf(await form('app/unlock', { code }));
    const page = await (await ask('GET', 'verify', { cookie: step })).text();
    const key = /id="setup-key"[^>]*>([A-Z2-7]+)</.exec(page)?.[1];
    if (key === undefined) throw new Error('The sign-in did not offer to pair an authenticator.');
    const otp = await timeCode(key, Math.floor(Date.now() / 30000));
    const done = await form('verify', { otp, organization: 'Example Capital' }, step);
    if (done.status !== 303) throw new Error(`The sign-in answered ${String(done.status)}.`);
    return cookieOf(done);
  }
  /** The owner gives themselves a password in the Lab, which is what they come to the portal with. */
  async function passwordOfTheLab(password) {
    const inLab = (address, code, cookie) => form(`${ORIGIN}/secret/${address}`, { code }, cookie);
    const opened = await inLab('unlock', lab.privateKey.export({ format: 'jwk' }).d);
    const kept = await inLab('quick/setup', password, cookieOf(opened));
    if (!kept.ok) throw new Error(`The Lab did not take the password: ${String(kept.status)}.`);
    return password;
  }
  return {
    ownerCode,
    port,
    ask,
    signIn,
    passwordOfTheLab,
    timeCode,
    stop: () => worker.dispose(),
  };
}
