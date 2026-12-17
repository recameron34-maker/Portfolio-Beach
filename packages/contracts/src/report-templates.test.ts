import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { reportTemplates } from './report-templates.js';

/*
 * config/report_templates.json against its contract (decision 0031, D6). The contract holds the
 * shape; the closed lists of tokens, styles and note codes are the lint's (lintTemplates of
 * @pb/report-engine), which the API runs on the parsed file at start.
 */

const shipped = (): unknown =>
  JSON.parse(
    readFileSync(new URL('../../../config/report_templates.json', import.meta.url), 'utf8'),
  );

/** The shipped file with its first template changed. */
function withTemplate(change: (template: Record<string, unknown>) => void): unknown {
  const file = shipped() as { templates: Record<string, unknown>[] };
  change(file.templates[0]!);
  return file;
}

describe('the report templates contract', () => {
  it('reads the shipped file', () => {
    const parsed = reportTemplates.parse(shipped());
    expect(parsed.templates.map((t) => `${t.code} v${t.version} ${t.format}`)).toEqual([
      'client_quarterly_workbook v1 xlsx',
      'weekly_workbook v1 xlsx',
      'weekly_pdf v1 pdf',
      'vehicle_quarterly_document v1 docx',
      'client_summary_deck v1 pptx',
      'weekly_workbook v2 xlsx',
      'weekly_pdf v2 pdf',
      'client_summary_deck v2 pptx',
      'vehicle_quarterly_document v2 docx',
      'weekly_workbook v3 xlsx',
      'weekly_pdf v3 pdf',
      'weekly_workbook v4 xlsx',
      'weekly_pdf v4 pdf',
    ]);
    expect(parsed.templates[0]?.sheets.map((s) => s.name)).toEqual([
      'Cover',
      'Positions',
      'Client share',
      'Notes',
    ]);
    // A template is bound to a package's content unless it names a weekly issue's (D29).
    expect(parsed.templates.map((t) => t.content)).toEqual([
      undefined,
      'weekly_issue',
      'weekly_issue',
      undefined,
      undefined,
      'weekly_issue',
      'weekly_issue',
      undefined,
      undefined,
      'weekly_issue',
      'weekly_issue',
      'weekly_issue',
      'weekly_issue',
    ]);
    // A document names its page and its font, and says it is made for each vehicle.
    expect(parsed.templates[3]).toMatchObject({ per: 'vehicle', font: 'Calibri' });
    expect(parsed.templates[3]?.page).toEqual({
      width: 15840,
      height: 12240,
      margins: { top: 1080, right: 1080, bottom: 1080, left: 1080 },
    });
  });

  it('refuses a template bound to a kind of content it does not know', () => {
    const file = shipped() as { templates: Record<string, unknown>[] };
    file.templates[1] = { ...file.templates[1], content: 'client_letter' };
    expect(reportTemplates.safeParse(file).success).toBe(false);
  });

  it('refuses a key it does not know, at any level', () => {
    expect(reportTemplates.safeParse({ ...(shipped() as object), font: 'Any' }).success).toBe(
      false,
    );
    expect(reportTemplates.safeParse(withTemplate((t) => (t.wording = 'Free text'))).success).toBe(
      false,
    );
    const block = withTemplate((t) => {
      const sheets = t.sheets as { blocks: Record<string, unknown>[] }[];
      sheets[0]!.blocks[2]!.text = 'A sentence typed into a field.';
    });
    expect(reportTemplates.safeParse(block).success).toBe(false);
  });

  it('refuses a block of a kind that is not one of the five, and a format no writer makes', () => {
    const paragraph = withTemplate((t) => {
      const sheets = t.sheets as { blocks: unknown[] }[];
      sheets[0]!.blocks.push({ kind: 'paragraph', text: 'Free text.' });
    });
    expect(reportTemplates.safeParse(paragraph).success).toBe(false);
    expect(reportTemplates.safeParse(withTemplate((t) => (t.format = 'odt'))).success).toBe(false);
    expect(reportTemplates.safeParse(withTemplate((t) => (t.format = 'pdf'))).success).toBe(true);
  });

  it('takes the kinds a template lets be overridden, each with outlooks given once (decision 0031 D23)', () => {
    const marks = (overrides: unknown): boolean =>
      reportTemplates.safeParse(withTemplate((t) => (t.overrides = overrides))).success;
    expect(marks({ realization: ['none', 'partial', 'full'] })).toBe(true);
    for (const overrides of [
      { realization: [] },
      { realization: ['full', 'full'] },
      { realization: ['sold'] },
      { commentary: ['none'] },
    ])
      expect(marks(overrides), JSON.stringify(overrides)).toBe(false);
  });

  it('refuses a version that is not a whole number from 1, and a basis that is none', () => {
    expect(reportTemplates.safeParse(withTemplate((t) => (t.version = 0))).success).toBe(false);
    expect(reportTemplates.safeParse(withTemplate((t) => (t.version = 1.5))).success).toBe(false);
    expect(reportTemplates.safeParse(withTemplate((t) => (t.bases = ['blended']))).success).toBe(
      false,
    );
  });
});
