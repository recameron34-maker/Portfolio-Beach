import { loadSyntheticDataset } from '@pb/db';
import type { DbHandle } from '@pb/db';
import { NothingSealed } from './off-here.js';

/** The made-up register has bank details too. They are left out, and what stands there says so. */
class LeftOut extends NothingSealed {
  override encrypt(): string {
    return 'Bank details are not kept here.';
  }
}

/** Fills an empty book with made-up records. For the tests and the browser check only. */
export async function loadMadeUp(db: DbHandle, dataset: unknown): Promise<void> {
  await loadSyntheticDataset(db, dataset, { cipher: new LeftOut() });
}
