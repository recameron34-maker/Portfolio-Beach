import { eq, sql } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { systemStep } from '../common/system-step.js';

/**
 * Keeps one part of what is known of a file with its reading (stg.intake_file.reading), as a step
 * of the person's command: an approver writes no file.
 */
export async function keepWithFile(
  tx: Tx,
  principal: Principal,
  fileId: string,
  part: 'expected' | 'figures',
  value: object,
): Promise<void> {
  const { reading } = schema.intakeFile;
  await systemStep(tx, principal, async () => {
    await tx
      .update(schema.intakeFile)
      .set({
        reading: sql`jsonb_set(coalesce(${reading}, '{}'::jsonb), array[${part}], ${JSON.stringify(value)}::jsonb)`,
      })
      .where(eq(schema.intakeFile.id, fileId));
  });
}
