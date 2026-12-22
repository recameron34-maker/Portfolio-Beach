// Build-time variables the app reads from import.meta.env (Vite exposes only the VITE_ prefix).
interface ImportMetaEnv {
  /** 'true' in preview builds: recorded synthetic API responses and hash routing (scripts/build-preview.mjs). */
  readonly VITE_PB_PREVIEW?: string;
  /** 'true' in the private portal's build: the API runs in the page and routing is through the hash (decision 0041). */
  readonly VITE_PB_PRIVATE?: string;
}
