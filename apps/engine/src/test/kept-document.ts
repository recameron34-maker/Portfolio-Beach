import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { schema } from '@pb/db';
import type { DbHandle } from '@pb/db';

/** A PDF of one page whose text is compressed, as ordinary programs write it. */
function compressedPdf(lines: readonly string[]): Uint8Array {
  const text = `BT /F1 12 Tf 16 TL 72 720 Td ${lines.map((line) => `(${line}) Tj T*`).join(' ')} ET`;
  const content = deflateSync(Buffer.from(text, 'latin1'));
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Filter /FlateDecode /Length ${content.length} >>\nstream\n${content.toString('latin1')}\nendstream`,
  ];
  let file = '%PDF-1.7\n';
  const starts = objects.map((body, i) => {
    const start = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return `${String(start).padStart(10, '0')} 00000 n \n`;
  });
  const table = `xref\n0 ${starts.length + 1}\n0000000000 65535 f \n${starts.join('')}`;
  const trailer = `trailer\n<< /Size ${starts.length + 1} /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`;
  return Buffer.from(file + table + trailer, 'latin1');
}

/** Puts a document on record whose file is among the kept ones, and gives that file and its hash. */
export async function addKeptDocument(
  db: DbHandle,
  lines: readonly string[],
): Promise<{ id: string; sha256: string; bytes: Uint8Array; lines: readonly string[] }> {
  const bytes = compressedPdf(lines);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const [row] = await db.db
    .insert(schema.document)
    .values({
      sourceSystem: 'kept_files',
      sourceItemId: sha256,
      fileName: 'Trial Cedar Holdings, statement.pdf',
      folder: '',
      title: 'Trial Cedar Holdings, statement',
      contentHash: sha256,
      sizeBytes: bytes.length,
      pageCount: 1,
      receivedAt: new Date('2026-01-15T00:00:00Z'),
    })
    .returning();
  if (row === undefined) throw new Error('The document was not put on record.');
  return { id: row.id, sha256, bytes, lines };
}
