import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { loadReportTemplates } from '../composition.js';

/*
 * config/report_templates.json at start (decision 0031, D6; rule 9): buildRuntime loads it with
 * this function, so a file that is missing, misshapen or fails the lint stops the process
 * before anything is served. The message names the place of a problem and never the text there.
 */

const CONFIG_DIR = new URL('../../../../config/', import.meta.url).pathname;

interface Shipped {
  templates: { title: string; sheets: { blocks: Record<string, unknown>[] }[] }[];
}

/** An empty config folder in scratch space, removed when the test that made it finishes. */
function emptyConfigDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pb-templates-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A config folder in scratch space holding the shipped file, changed. */
function configDirWith(change: (file: Shipped) => void): string {
  const file = JSON.parse(
    readFileSync(join(CONFIG_DIR, 'report_templates.json'), 'utf8'),
  ) as Shipped;
  change(file);
  const dir = emptyConfigDir();
  writeFileSync(join(dir, 'report_templates.json'), JSON.stringify(file));
  return dir;
}

function refusal(dir: string): string {
  try {
    loadReportTemplates(dir);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
}

describe('the report templates file at start', () => {
  it('loads the shipped file', () => {
    const file = loadReportTemplates(CONFIG_DIR);
    expect(file.templates.map((t) => [t.code, t.version, t.format])).toEqual([
      ['client_quarterly_workbook', 1, 'xlsx'],
      ['weekly_workbook', 1, 'xlsx'],
      ['weekly_pdf', 1, 'pdf'],
      ['vehicle_quarterly_document', 1, 'docx'],
      ['client_summary_deck', 1, 'pptx'],
      ['weekly_workbook', 2, 'xlsx'],
      ['weekly_pdf', 2, 'pdf'],
      ['client_summary_deck', 2, 'pptx'],
      ['vehicle_quarterly_document', 2, 'docx'],
      ['weekly_workbook', 3, 'xlsx'],
      ['weekly_pdf', 3, 'pdf'],
      ['weekly_workbook', 4, 'xlsx'],
      ['weekly_pdf', 4, 'pdf'],
    ]);
  });

  it('refuses to start without the file, or with one off its contract', () => {
    expect(refusal(emptyConfigDir())).toContain('config file is missing: report_templates.json');
    const typed = configDirWith((file) => {
      file.templates[0]!.sheets[0]!.blocks.push({ kind: 'paragraph', text: 'Typed in.' });
    });
    const message = refusal(typed);
    expect(message).toContain('not valid (report_templates.json)');
    expect(message).toContain('templates.0.sheets.0.blocks');
    expect(message).not.toContain('Typed in.');
  });

  it('refuses to start on a template that fails the lint, naming the place and not the text', () => {
    const marker = 'Past performance is no guide to the future.';
    const titled = refusal(configDirWith((file) => (file.templates[0]!.title = marker)));
    expect(titled).toContain('not valid (report_templates.json)');
    expect(titled).toContain('client_quarterly_workbook v1: the title');
    expect(titled).not.toContain(marker);

    const token = refusal(
      configDirWith((file) => {
        file.templates[0]!.sheets[0]!.blocks[2]!.token = 'package.changeLog';
      }),
    );
    expect(token).toContain('sheet Cover, block 3: "package.changeLog" is not a token');

    const note = refusal(
      configDirWith((file) => {
        file.templates[0]!.sheets[0]!.blocks.push({ kind: 'note', code: marker });
      }),
    );
    expect(note).toContain('the note is not a note code');
    expect(note).not.toContain(marker);
  });
});
