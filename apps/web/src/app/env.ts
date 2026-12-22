/** Preview builds replay recorded synthetic responses and simulate writes in the browser (scripts/build-preview.mjs). */
export const previewMode: boolean = import.meta.env.VITE_PB_PREVIEW === 'true';

/**
 * The private portal's build (decision 0041): the real API runs in the page over the team's own
 * book, and sign-in, saving and the people are the private area's. Nothing is replayed or
 * simulated. False in the demo and in an installation.
 */
export const privateMode: boolean = import.meta.env.VITE_PB_PRIVATE === 'true';
