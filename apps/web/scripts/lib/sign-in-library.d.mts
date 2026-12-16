/** The types of sign-in-library.mjs, for the test that checks the bundle checks. */
export const SIGN_IN_LIBRARY_MARKERS: readonly string[];
export function holdsSignInLibrary(text: string): boolean;
/** A chunk of Vite's build manifest, as much of it as the checks read. */
export interface ManifestChunk {
  file: string;
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
}
export function firstChunkFiles(manifest: Record<string, ManifestChunk>): string[];
