/**
 * A mark nobody types, put before the text Fluent compares with what is typed into a list that
 * suggests. Without it the first entry that starts with what was typed counts as chosen, and going
 * on to the next field takes it: a new "Example Growth" would become "Example Growth Partners III"
 * by itself. With it an entry is taken only when the person moves to it or presses it.
 */
export const NEVER_TYPED = '\u200b';
