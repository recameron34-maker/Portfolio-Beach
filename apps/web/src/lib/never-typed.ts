/**
 * A mark nobody types, put before the text a search field (Fluent's Combobox) compares with what
 * is typed. Without it the first name that starts with what was typed counts as chosen, and going
 * on to the next field takes it: a new "Example Growth" would become "Example Growth Partners III"
 * by itself. With it a suggestion is taken only when the person moves to it or presses it.
 */
export const NEVER_TYPED = '\u200b';
