import { WORKBOOK_MEDIA_TYPE, everything } from '@pb/contracts';
import type { EverythingCommand } from '@pb/contracts';
import { post } from '../app/mutations.js';
import { downloadBytes, downloadStartedWords } from './download.js';
import { plural } from './format.js';

/** The name stays from one file to the next, as the names in it do: a link to it is a link to its name. */
const FILES = {
  workbook: { fileName: 'portfolio-beach-data.xlsx', mediaType: WORKBOOK_MEDIA_TYPE },
  csv: { fileName: 'portfolio-beach-data-csv.zip', mediaType: 'application/zip' },
} as const;

/** Everything there is for this person, handed to the browser as one file (decision 0041, D31). */
export async function takeEverything(
  asOf: string,
  format: NonNullable<EverythingCommand['format']>,
  reason: string | undefined,
): Promise<string> {
  const command: EverythingCommand = {
    format,
    ...(asOf === '' ? {} : { asOf }),
    ...(reason === undefined ? {} : { reason }),
  };
  const answer = await post('/api/v1/exports/everything', everything, command);
  const { everythingFile } = await import('./everything-file.js');
  const { fileName, mediaType } = FILES[format];
  downloadBytes(fileName, everythingFile(answer, format, reason), mediaType);
  const rows = answer.sheets.reduce((sum, { lines }) => sum + lines.length, 0);
  return `${downloadStartedWords(fileName)}, ${plural(rows, 'row')} on ${plural(answer.sheets.length, 'sheet')}.`;
}
