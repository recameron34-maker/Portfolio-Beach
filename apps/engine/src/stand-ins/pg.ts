/** The driver of a database server. A page has its database in it (packages/db, PGlite). */
import { refuse } from './refuse.js';

class Pool {
  constructor() {
    refuse('A database server')();
  }
}

export default { Pool, types: {} };
