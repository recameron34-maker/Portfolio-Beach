import { useId } from 'react';
import type { ReactNode } from 'react';
import { Input, Label } from '@fluentui/react-components';
import { Search16Regular } from '@fluentui/react-icons';
import { useTypedWords } from '../lib/typed-words.js';
import { Field } from './ui.js';

/** The search over a list: what is typed is handed on once it stands still (lib/typed-words.ts). */
export function SearchField({
  words,
  placeholder,
  onWords,
}: {
  words: string;
  /** What is looked through. */
  placeholder: string;
  onWords: (words: string) => void;
}): ReactNode {
  const id = useId();
  const [typed, type] = useTypedWords(words, onWords);
  return (
    <Field>
      <Label htmlFor={id}>Search</Label>
      <Input
        id={id}
        className="pb-w-l"
        type="search"
        autoComplete="off"
        placeholder={placeholder}
        contentBefore={<Search16Regular />}
        value={typed}
        onChange={(_e, data) => type(data.value)}
      />
    </Field>
  );
}
