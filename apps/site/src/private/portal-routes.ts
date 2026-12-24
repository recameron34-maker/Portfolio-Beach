/*
 * The Worker's side of the full portal in the private area (decision 0041, D3 and D4): the app's
 * files, the saved book and the uploaded files, each only for someone whose sign-in the store just
 * confirmed. The Worker keeps nothing and reads no body: it passes them through.
 *
 * Imports nothing at run time, like book-shelf.ts beside it, so Node's test runner can load it.
 */

/** Where the site's build puts the app's files. Nothing outside the private area may name it. */
export const PRIVATE_FOLDER = 'pb-private';
/** The addresses under /secret/team that belong to the full portal. */
const APP = '/app/';
const STORE_ROUTES: Record<string, string> = {
  '/book': '/book',
  '/book/state': '/state',
  '/book/versions': '/versions',
  '/book/restore': '/restore',
  '/logo': '/logo',
  '/logo/remove': '/logo/remove',
  '/logos': '/logos',
  '/logos/pieces': '/logos/pieces',
  '/logos/picks': '/logos/picks',
  '/logos/library': '/logos/library',
};
const FILE_ROUTE = /^\/files\/[0-9a-f]{64}$/;
/** What a save may say about itself; nothing else of the browser's headers goes on. */
const PASSED = ['x-pb-base', 'x-pb-note', 'x-pb-seat', 'content-length'];

/**
 * True for an address that leads into the private folder however it is written: the site's files
 * are found by their decoded name, so the name is looked for after decoding, more than once. An
 * address that does not decode names no page of the site either, and is answered the same way.
 */
export function namesPrivateFolder(pathname: string): boolean {
  let path = pathname;
  for (let round = 0; round < 4; round += 1) {
    if (path.toLowerCase().includes(PRIVATE_FOLDER)) return true;
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      return true;
    }
    if (decoded === path) return false;
    path = decoded;
  }
  return true;
}

/**
 * The page's own rules: its scripts, its worker, its data and what a phone needs to keep it on the
 * home screen come from this site only; the database is WebAssembly; a PDF of the team's is shown
 * from the page's own memory (blob:). What comes from there takes these rules over, and Safari
 * holds the frame of the paper to them: it may stand in a page of this site, and it is an object.
 * No other site can put the portal in a frame.
 */
export const APP_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "manifest-src 'self'",
  'frame-src blob:',
  'object-src blob:',
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

/**
 * The files the browser may keep: the build names those in assets/ by their content, and puts the
 * engine in a folder named by its content. They hold the app, never anything of the team's.
 */
const NAMED_BY_CONTENT = /^(?:assets|engine\/[0-9a-f]{16})\//;
const PLAIN_NAME = /^[\w-]+(?:[./][\w-]+)*$/;

export interface PortalRequest {
  request: Request;
  /** The path after /secret/team. */
  route: string;
  session: string | undefined;
  adminDigest: string;
  store: { fetch(url: string, init: RequestInit): Promise<Response> };
  files: { fetch(request: Request): Promise<Response> };
  /** Answers with the private area's headers; `extra` replaces the ones it names. */
  reply: (
    body: BodyInit | null,
    status?: number,
    type?: string,
    extra?: Record<string, string>,
  ) => Response;
  /** The sign-in page, for someone who opens the app without one. */
  signIn: () => Response;
}

/** The internal address the store answers these on; the sign-in it checks goes with each request. */
const STORE = 'https://book.internal';

async function askStore(input: PortalRequest, path: string): Promise<Response> {
  const { request } = input;
  const headers = new Headers({
    // Called a token so that the host blanks it wherever it logs the headers of a request.
    'x-pb-session-token': input.session ?? '',
    'x-pb-admin': input.adminDigest,
  });
  for (const name of PASSED) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const init: RequestInit & { duplex?: 'half' } = { method: request.method, headers };
  if (request.body !== null) {
    init.body = request.body;
    init.duplex = 'half';
  }
  return input.store.fetch(STORE + path, init);
}

/** What the store says of the person's sign-in: 200, 401, or 503 when it does not answer. */
async function signedIn(input: PortalRequest): Promise<number> {
  try {
    const state = await askStore({ ...input, request: new Request(STORE) }, '/state');
    await state.body?.cancel();
    return state.status;
  } catch {
    return 503;
  }
}

/** The app's files, for a person signed in. */
async function appFile(input: PortalRequest, name: string): Promise<Response> {
  const page = name === '';
  if (!page && !PLAIN_NAME.test(name)) return input.reply('Not found.', 404, 'text/plain');
  const status = await signedIn(input);
  if (status === 401)
    return page
      ? input.signIn()
      : input.reply(
          JSON.stringify({ error: 'Sign in to open the portal.' }),
          401,
          'application/json',
        );
  if (status !== 200)
    return input.reply(
      'The private area does not answer just now. Try again in a minute.',
      503,
      'text/plain',
    );
  const address = new URL(`/${PRIVATE_FOLDER}/${name}`, input.request.url);
  const file = await input.files.fetch(new Request(address));
  if (file.status !== 200) {
    await file.body?.cancel();
    return page
      ? input.reply('The portal is not part of this version of the site.', 503, 'text/plain')
      : input.reply('Not found.', 404, 'text/plain');
  }
  return input.reply(
    file.body,
    200,
    file.headers.get('content-type') ?? 'application/octet-stream',
    {
      'content-security-policy': APP_POLICY,
      ...(NAMED_BY_CONTENT.test(name)
        ? { 'cache-control': 'private, max-age=31536000, immutable' }
        : {}),
    },
  );
}

/** Answers what belongs to the full portal; null leaves the request to the routes that were there. */
export async function servePortal(input: PortalRequest): Promise<Response | null> {
  const { request, route } = input;
  const reading = request.method === 'GET' || request.method === 'HEAD';
  if (reading && route === '/app')
    return input.reply(null, 308, 'text/plain', { location: '/secret/team/app/' });
  if (reading && route.startsWith(APP)) return appFile(input, route.slice(APP.length));
  const path = Object.hasOwn(STORE_ROUTES, route)
    ? STORE_ROUTES[route]
    : FILE_ROUTE.test(route)
      ? route
      : undefined;
  if (path === undefined) return null;
  const answer = await askStore(input, path + new URL(request.url).search);
  const book = answer.headers.get('x-pb-book');
  return input.reply(
    answer.body,
    answer.status,
    answer.headers.get('content-type') ?? 'application/octet-stream',
    book === null ? {} : { 'x-pb-book': book },
  );
}
