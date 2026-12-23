import { useCallback, useId } from 'react';
import type { ReactNode } from 'react';
import { Input, Label } from '@fluentui/react-components';
import { Search16Regular } from '@fluentui/react-icons';
import { useTypedWords } from '../lib/list-address.js';

/**
 * The search box of a list. The words go into the address once typing stops, so the list, a link
 * to it and a file of its rows are narrowed by the same ones.
 */
export function ListSearch({
  words,
  narrowBy,
  placeholder,
  label,
  className,
}: {
  /** The words in the address. */
  words: string | undefined;
  narrowBy: (change: { q: string }) => void;
  placeholder?: string;
  /** Shown over the box; without one it is called "Search" to a screen reader alone. */
  label?: string;
  className?: string;
}): ReactNode {
  const id = useId();
  const handOn = useCallback((q: string) => narrowBy({ q }), [narrowBy]);
  const [typed, type] = useTypedWords(words ?? '', handOn);
  return (
    <div className={label === undefined ? 'pb-list-search' : 'pb-field'}>
      <Label htmlFor={id} className={label === undefined ? 'pb-visually-hidden' : undefined}>
        {label ?? 'Search'}
      </Label>
      <Input
        id={id}
        className={className}
        type="search"
        autoComplete="off"
        contentBefore={<Search16Regular />}
        {...(placeholder === undefined ? {} : { placeholder })}
        value={typed}
        onChange={(_e, data) => type(data.value)}
      />
    </div>
  );
}
