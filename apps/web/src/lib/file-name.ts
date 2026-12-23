/** The longest name of a file the API takes. */
const LONGEST_NAME = 200;

/** What nobody sees in a name, and half of a letter that a cut left behind: the API takes neither. */
const UNSEEN = /[\p{Cc}\p{Cs}]/gu;

/** A longer name cut in its middle: its start and its ending say what the file is. */
const cut = (name: string): string =>
  name.length <= LONGEST_NAME ? name : `${name.slice(0, 150)}...${name.slice(153 - LONGEST_NAME)}`;

/** The name a file is sent under: its own, as far as the API takes it. No file is refused for it. */
export const nameToSend = (name: string): string => cut(name).replace(UNSEEN, '');
