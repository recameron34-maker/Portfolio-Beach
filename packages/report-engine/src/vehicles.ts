import type { FileContent } from './bind.js';

/*
 * The vehicles of a package's content (decision 0031, "As built: S21"). A content names a
 * vehicle by its name alone, on each line (`names.lines`), and a vehicle's name is unique on
 * record. A file made for one vehicle is still a pure function of the content: which vehicle
 * it is for is that vehicle's place among the content's vehicles, never an id read from a live
 * record. The place, not the name, is what a file's row, its route and its file name carry: a
 * vehicle held for one client alone may be named after that client.
 */

export interface ContentVehicle {
  /** The vehicle's place among the content's vehicles, from 1, as digits. */
  ref: string;
  /** Its name as the content holds it. */
  name: string;
}

/** The vehicle a line of a content is in, or null when the content does not name the line. */
function vehicleOf(content: Pick<FileContent, 'names'>, ref: string): string | null {
  const lines = content.names.lines;
  return Object.hasOwn(lines, ref) ? (lines[ref]?.vehicle ?? null) : null;
}

/** The vehicles of a content, in the order its lines first name them, numbered from 1. */
export function contentVehicles(content: {
  lines: readonly { ref: string }[];
  names: FileContent['names'];
}): ContentVehicle[] {
  const names: string[] = [];
  for (const line of content.lines) {
    const name = vehicleOf(content, line.ref);
    if (name !== null && !names.includes(name)) names.push(name);
  }
  return names.map((name, index) => ({ ref: String(index + 1), name }));
}

/**
 * The content of one vehicle: its lines and, for those lines alone, the footnotes, the client's
 * shares, the movers, the commentary keys and the names. The period, the basis, the status and
 * the notes' sentences are the package's.
 */
export function vehicleContent(content: FileContent, vehicle: string): FileContent {
  const lines = content.lines.filter((line) => vehicleOf(content, line.ref) === vehicle);
  const refs = new Set(lines.map((line) => line.ref));
  const own = <T extends { ref: string }>(rows: readonly T[]): T[] =>
    rows.filter((row) => refs.has(row.ref));
  return {
    ...content,
    lines,
    movers: content.movers.filter((ref) => refs.has(ref)),
    commentary: own(content.commentary),
    footnotes: own(content.footnotes),
    clientLines: own(content.clientLines),
    names: {
      client: content.names.client,
      lines: Object.fromEntries(
        Object.entries(content.names.lines).filter(([ref]) => refs.has(ref)),
      ),
    },
  };
}

/** The one vehicle every line of a content is in, or null when its lines name none or several. */
export function soleVehicle(content: FileContent): string | null {
  const vehicles = contentVehicles(content);
  return vehicles.length === 1 ? (vehicles[0]?.name ?? null) : null;
}
