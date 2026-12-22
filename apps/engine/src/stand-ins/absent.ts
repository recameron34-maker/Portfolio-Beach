/*
 * A package or a part that is not in this build. Nest looks for some that an app may have or
 * not, and takes a failed import as "not there"; the made-up connections are never in it
 * (rule 13).
 */
throw new Error('This part is not in the build for a page.');
export {};
