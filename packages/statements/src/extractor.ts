import { AiError, parseMetadata } from '@pb/ai';
import type { ExtractFn, ExtractedField } from '@pb/ai';
import { PAPER_KINDS } from './figures.js';
import type { SchemaId } from './figures.js';
import type { PaperReading, ReadFigure } from './reading.js';

/*
 * The reader in the place of the recorded answers (decision 0041, D10). The input of a call names
 * the document by its content hash, and what was read from that file is answered in the form the
 * two extraction prompts ask for, so the rules that check an answer and the page where a person
 * reviews it stay as they are. The text of the input is not read here: the place of each figure
 * on its page, which the reader goes by, is lost in it.
 */

/** Either side of `extraction.confidenceFlagBelow`: a person looks first at what is not sure. */
const SURE = '0.95';
const NOT_SURE = '0.5';

/**
 * An extract function over what was read, by content hash. Name the schema the prompt asks for,
 * and a paper of another kind is answered with gaps for a person to fill. Without it a paper is
 * answered by the schema of its own kind. A document that was not read, and one of a kind no
 * schema asks for, are an AiError 'no_fixture', as they are for the recorded answers.
 */
export function labelExtractor(
  papers: (contentHash: string) => PaperReading | null,
  schema?: SchemaId,
): ExtractFn {
  return (input) => {
    const hash = parseMetadata(input).content_hash;
    const reading = hash === undefined || hash === '' ? null : papers(hash);
    if (reading === null) throw new AiError('this document has not been read', 'no_fixture');
    const own = reading.kind === null ? null : PAPER_KINDS[reading.kind].schema;
    const asked = schema === undefined ? own : schemaOf(schema);
    if (asked === null)
      throw new AiError('no schema asks for the figures of this kind of paper', 'no_fixture');
    const figures = asked.id === own?.id ? reading.figures : {};
    return {
      fields: Object.fromEntries(asked.keys.map((key) => [key, answer(figures[key])])),
      highlights: [],
      commentary: null,
    };
  };
}

const schemaOf = (id: SchemaId): NonNullable<(typeof PAPER_KINDS)['capital_account']['schema']> => {
  const found = Object.values(PAPER_KINDS).find(({ schema }) => schema?.id === id)?.schema;
  if (!found) throw new AiError(`no paper is read for the schema ${id}`, 'invalid_config');
  return found;
};

/**
 * One figure as a prompt answers it. Money that is not in dollars has no unit there, so it is a
 * gap, as both prompts say. A gap keeps its page and its words where the paper has something: that
 * is where a person looks.
 */
function answer(figure: ReadFigure | undefined): ExtractedField {
  const { value = null, unit = null, page = null, quote = null, sure = false } = figure ?? {};
  const answered = unit === null ? null : value;
  return {
    value: answered,
    unit: answered === null ? null : unit,
    page,
    quote,
    confidence: answered === null ? '0' : sure ? SURE : NOT_SURE,
  };
}
