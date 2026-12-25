import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { ArrowDown16Regular, ArrowUp16Regular } from '@fluentui/react-icons';
import { meQuery } from '../../app/queries.js';
import { EmptyLine, RowsSkeleton } from '../../components/ui.js';
import { HOME_CARDS, homeChoice, moveCard, withCard } from '../../lib/home-cards.js';
import type { HomeCard, HomeSection } from '../../lib/home-cards.js';
import { DEFAULT_HOME, focusOf } from '../../lib/role-focus.js';

const ON_HOME = 'On your Home page, in this order';
const OFF_HOME = 'Not on it now';

/** The control of a card, by which the keyboard finds it again after the list has changed. */
const controlId = (does: 'up' | 'down' | 'hide' | 'show', key: HomeSection): string =>
  `home-card-${does}-${key}`;

function CardName({ card }: { card: HomeCard }): ReactNode {
  return (
    <div className="pb-pref-card-words">
      <span className="pb-pref-name">{card.name}</span>
      <span className="pb-pref-about">{card.about}</span>
    </div>
  );
}

/** Which cards Home shows, and in what order; what changed is told to `onSaid`, for the page to say. */
export function HomeCards({ onSaid }: { onSaid: (words: string) => void }): ReactNode {
  const me = useQuery(meQuery);
  const chosen = useSyncExternalStore(homeChoice.on, homeChoice.get);
  /** Where the keyboard goes on once the lists are drawn again. */
  const next = useRef<string | null>(null);
  useEffect(() => {
    if (next.current === null) return;
    document.getElementById(next.current)?.focus();
    next.current = null;
  });
  // Until it is known who is here, the usual cards would be those of nobody.
  if (me.isPending) return <RowsSkeleton rows={6} label="Loading the cards of your Home page" />;
  const keys = chosen ?? focusOf(me.data?.roles)?.home ?? DEFAULT_HOME;
  const shown = keys.flatMap((key) => HOME_CARDS.filter((card) => card.key === key));
  const others = HOME_CARDS.filter(({ key }) => !keys.includes(key));

  const put = (cards: readonly HomeSection[], words: string, focus: string | undefined): void => {
    next.current = focus ?? null;
    homeChoice.set(cards);
    onSaid(words);
  };
  const move = ({ key, name }: HomeCard, by: -1 | 1): void => {
    const cards = moveCard(keys, key, by);
    put(
      cards,
      `${name} is now ${String(cards.indexOf(key) + 1)} of ${String(cards.length)}.`,
      controlId(by === -1 ? 'up' : 'down', key),
    );
  };
  /** The card that stood beside one that leaves its list: after it, or before it at the end. */
  const beside = (list: readonly HomeCard[], key: HomeSection): HomeSection | undefined => {
    const at = list.findIndex((card) => card.key === key);
    return (list[at + 1] ?? list[at - 1])?.key;
  };
  const show = ({ key, name }: HomeCard, shows: boolean): void => {
    const goesOn = beside(shows ? others : shown, key);
    put(
      withCard(keys, key, shows),
      shows ? `${name} is on your Home page, at the end.` : `${name} is off your Home page.`,
      goesOn === undefined
        ? controlId(shows ? 'hide' : 'show', key)
        : controlId(shows ? 'show' : 'hide', goesOn),
    );
  };

  return (
    <>
      {shown.length === 0 ? (
        <EmptyLine title="No card is on your Home page" />
      ) : (
        <>
          <h3 className="pb-pref-list-title">{ON_HOME}</h3>
          <ol className="pb-pref-cards" aria-label={ON_HOME}>
            {shown.map((card, i) => (
              <li key={card.key}>
                <CardName card={card} />
                <div className="pb-pref-card-do">
                  <Button
                    id={controlId('up', card.key)}
                    size="small"
                    appearance="subtle"
                    icon={<ArrowUp16Regular />}
                    aria-label={`Move ${card.name} up`}
                    title="Move up"
                    disabledFocusable={i === 0}
                    onClick={() => move(card, -1)}
                  />
                  <Button
                    id={controlId('down', card.key)}
                    size="small"
                    appearance="subtle"
                    icon={<ArrowDown16Regular />}
                    aria-label={`Move ${card.name} down`}
                    title="Move down"
                    disabledFocusable={i === shown.length - 1}
                    onClick={() => move(card, 1)}
                  />
                  <Button
                    id={controlId('hide', card.key)}
                    size="small"
                    aria-label={`Hide ${card.name}`}
                    onClick={() => show(card, false)}
                  >
                    Hide
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
      {others.length === 0 ? null : (
        <>
          <h3 className="pb-pref-list-title">{OFF_HOME}</h3>
          <ul className="pb-pref-cards" aria-label={OFF_HOME}>
            {others.map((card) => (
              <li key={card.key}>
                <CardName card={card} />
                <div className="pb-pref-card-do">
                  <Button
                    id={controlId('show', card.key)}
                    size="small"
                    aria-label={`Show ${card.name}`}
                    onClick={() => show(card, true)}
                  >
                    Show
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {chosen === null ? null : (
        <p>
          <Button
            size="small"
            appearance="subtle"
            onClick={() => {
              homeChoice.forget();
              onSaid('Your Home page has its usual cards again.');
            }}
          >
            Back to the usual cards
          </Button>
        </p>
      )}
    </>
  );
}
