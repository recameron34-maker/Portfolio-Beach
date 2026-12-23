import { sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';

/** How the database compares two names: its unique keys over the other names of records are made of this. */
export const keyOfName = (name: SQLWrapper): SQL =>
  sql`lower(regexp_replace(${name}, '[[:space:][:punct:]]+', '', 'g'))`;
