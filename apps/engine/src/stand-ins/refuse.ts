/** Stands for what a browser has no counterpart for and nothing here needs, should it ever be called. */
export const refuse = (what: string) => (): never => {
  throw new Error(`${what} is not available inside the page.`);
};
