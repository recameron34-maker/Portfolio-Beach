import { reportDistributionBody } from '@pb/contracts';
import type {
  ReportDistributionBody,
  ReportPackageDetail,
  ReportPackageDistribution,
  ReportPackageFile,
} from '@pb/contracts';
import { formatDate } from '../../../lib/format.js';
import { FILE_FORMAT_WORDS, fileVehicleName } from './packages.js';

/*
 * The distribution log on a package's page (docs/18 section 18, decision 0031 D27 and "As built:
 * Group E, S29 and S30", decisions 5 and 6): what the card says, the file a record names in the
 * words of the Files card, and the form that records one. The product sends nothing: a record is
 * a person's word that a kept file was sent. The server judges every record again, on its clock.
 */

/** What the card says of itself, to every reader of the package. */
export const DISTRIBUTION_NOTE =
  'Portfolio Beach sends no file. Operations, or investor relations for this client, record here each file sent outside it: to whom, and on which day. A record is kept as written.';

/** The card before anything is recorded. */
export const NO_DISTRIBUTION = 'No file recorded as sent yet';

/** The card of a Released package with no kept file (a net package, say): nothing to record. */
export const NO_FILE_TO_RECORD = 'This package has no file, so there is nothing to record as sent';

type FileOfPackage = Pick<ReportPackageFile, 'code' | 'vehicleRef'>;

/** A file's key in the form: its template's code, and for a file of one vehicle the vehicle's place. */
export const distributionFileKey = (file: FileOfPackage): string =>
  file.vehicleRef === null ? file.code : `${file.code}/${file.vehicleRef}`;

/** A file by its title and, for a file of one vehicle, the vehicle the package's content names. */
function titleWords(
  file: Pick<ReportPackageFile, 'title' | 'vehicleRef'>,
  content: ReportPackageDetail['content'],
): string {
  const about = fileVehicleName(content, file.vehicleRef);
  return about === null ? file.title : `${file.title}: ${about}`;
}

/** A file as the form offers it: "Quarterly report: Beach Co-Invest Fund I (Word document)". */
export function fileChoiceWords(
  file: ReportPackageFile,
  content: ReportPackageDetail['content'],
): string {
  return `${titleWords(file, content)} (${FILE_FORMAT_WORDS[file.format]})`;
}

/**
 * The file a record names, in the words of the package's Files card; the file's name when the
 * package no longer lists it.
 */
export function distributionFileWords(
  record: ReportPackageDistribution,
  detail: Pick<ReportPackageDetail, 'files' | 'content'>,
): string {
  const file = detail.files.find(
    (f) => f.code === record.code && f.vehicleRef === record.vehicleRef,
  );
  return file === undefined ? record.fileName : titleWords(file, detail.content);
}

/** The line that says a record stands: the file, its format and version, and the day; never who it went to. */
export function recordedWords(
  record: ReportPackageDistribution,
  detail: Pick<ReportPackageDetail, 'files' | 'content'>,
): string {
  return `${distributionFileWords(record, detail)} (${FILE_FORMAT_WORDS[record.format]}, version ${record.version}) was recorded as sent on ${formatDate(record.sentOn)}.`;
}

/** The form as the person fills it in. */
export interface DistributionForm {
  /** The file chosen, by distributionFileKey; empty until one is chosen. */
  file: string;
  recipient: string;
  /** The day sent, YYYY-MM-DD as the date field gives it. */
  sentOn: string;
  note: string;
}

export type DistributionField = keyof DistributionForm;

/** The form as it opens: the package's one file if it has one, and the release day as the day sent. */
export function distributionFormFor(
  files: readonly ReportPackageFile[],
  releasedOn: string,
): DistributionForm {
  const only = files.length === 1 ? files[0] : undefined;
  return {
    file: only === undefined ? '' : distributionFileKey(only),
    recipient: '',
    sentOn: releasedOn,
    note: '',
  };
}

const RECIPIENT_MOST = 120;
const NOTE_MOST = 500;

/**
 * What each field still needs, in the form's words; none when the record can be sent. A day
 * before the release is refused here as the server refuses it; a day after today is the server's
 * to judge, on its own clock.
 */
export function distributionProblems(
  form: DistributionForm,
  releasedOn: string,
): Partial<Record<DistributionField, string>> {
  const problems: Partial<Record<DistributionField, string>> = {};
  if (form.file === '') problems.file = 'Choose the file that was sent.';
  const recipient = form.recipient.trim();
  if (recipient === '') problems.recipient = 'Say who the file was sent to.';
  else if (recipient.length > RECIPIENT_MOST)
    problems.recipient = `Keep it to ${RECIPIENT_MOST} characters.`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.sentOn)) problems.sentOn = 'Give the day the file was sent.';
  else if (form.sentOn < releasedOn)
    problems.sentOn = `The package was released on ${formatDate(releasedOn)}: a file is not sent before that.`;
  if (form.note.trim().length > NOTE_MOST)
    problems.note = `Keep the note to ${NOTE_MOST} characters.`;
  return problems;
}

/** The body the form sends, checked against the contract; null while a field needs something. */
export function distributionBody(
  form: DistributionForm,
  files: readonly ReportPackageFile[],
  releasedOn: string,
): ReportDistributionBody | null {
  if (Object.keys(distributionProblems(form, releasedOn)).length > 0) return null;
  const file = files.find((f) => distributionFileKey(f) === form.file);
  if (file === undefined) return null;
  const note = form.note.trim();
  const parsed = reportDistributionBody.safeParse({
    code: file.code,
    ...(file.vehicleRef === null ? {} : { vehicle: file.vehicleRef }),
    recipient: form.recipient.trim(),
    sentOn: form.sentOn,
    ...(note === '' ? {} : { note }),
  });
  return parsed.success ? parsed.data : null;
}
