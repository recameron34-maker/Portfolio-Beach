import { useId } from 'react';
import type { ReactNode } from 'react';

export interface ChoiceOption<K extends string> {
  key: K;
  name: string;
  /** What choosing it does, under its name. */
  about?: string;
  /** What it looks like, over its name. */
  picture?: ReactNode;
}

/**
 * One question with a few answers, all in sight: the browser's own radio buttons, so that arrow
 * keys go from one to the next and a screen reader says which of how many it is.
 */
export function Choice<K extends string>({
  title,
  options,
  chosen,
  onChoose,
}: {
  title: string;
  options: readonly ChoiceOption<K>[];
  chosen: K;
  onChoose: (key: K) => void;
}): ReactNode {
  const id = useId();
  const pictured = options.some(({ picture }) => picture !== undefined);
  return (
    <fieldset className={`pb-pref-choice${pictured ? ' has-pictures' : ''}`}>
      <legend>{title}</legend>
      <div className="pb-pref-options">
        {options.map(({ key, name, about, picture }) => {
          const says = `${id}-${key}`;
          return (
            <label
              key={key}
              className={`pb-pref-option${key === chosen ? ' is-chosen' : ''}`}
              data-choice={key}
            >
              {picture}
              <input
                type="radio"
                name={id}
                value={key}
                checked={key === chosen}
                aria-labelledby={says}
                {...(about === undefined ? {} : { 'aria-describedby': `${says}-about` })}
                onChange={() => onChoose(key)}
              />
              <span className="pb-pref-name" id={says}>
                {name}
              </span>
              {about === undefined ? null : (
                <span className="pb-pref-about" id={`${says}-about`}>
                  {about}
                </span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
