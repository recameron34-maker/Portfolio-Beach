import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { ArrowDown20Regular, ArrowUp20Regular } from '@fluentui/react-icons';
import { meQuery } from '../../app/queries.js';
import { KeepPlace } from '../../components/KeepPlace.js';
import { EmptyLine, RowsSkeleton } from '../../components/ui.js';
import { HOME_CARDS, homeChoice, moveCard, withCard } from '../../lib/home-cards.js';
import type { HomeCard, HomeSection } from '../../lib/home-cards.js';
import { DEFAULT_HOME, focusOf } from '../../lib/role-focus.js';
import { useSaid } from './use-said.js';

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

const focusOn = (id: string): void => document.getElementById(id)?.focus();

/** Which cards Home shows, and in what order. */
export function HomeCards(): ReactNode {
  const me = useQuery(meQuery);
  const [said, say] = useSaid(homeChoice.on);
  const chosen = useSyncExternalStore(homeChoice.on, homeChoice.get);
  /** Where the keyboard goes on once the lists are drawn again. */
  const next = useRef<string | null>(null);
  useEffect(() => {
    if (next.current === null) return;
    focusOn(next.current);
    next.current = null;
  });
  // Until it is known who is here, the usual cards would be those of nobody.
  if (me.isPending) return <RowsSkeleton rows={6} label="Loading the cards of your Home page" />;
  const usual = focusOf(me.data?.roles)?.home ?? DEFAULT_HOME;
  const keys = chosen ?? usual;
  const shown = keys.flatMap((key) => HOME_CARDS.filter((card) => card.key === key));
  const others = HOME_CARDS.filter(({ key }) => !keys.includes(key));

  /** `pressed` keeps its place in the window, which not every browser gives the focus by itself. */
  const put = (
    cards: readonly HomeSection[],
    words: string,
    { pressed, then }: { pressed: string; then: string },
  ): void => {
    focusOn(pressed);
    next.current = then;
    homeChoice.set(cards);
    say(words);
  };
  const move = ({ key, name }: HomeCard, by: -1 | 1): void => {
    const cards = moveCard(keys, key, by);
    const pressed = controlId(by === -1 ? 'up' : 'down', key);
    put(cards, `${name} is now ${String(cards.indexOf(key) + 1)} of ${String(cards.length)}.`, {
      pressed,
      then: pressed,
    });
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
      {
        pressed: controlId(shows ? 'show' : 'hide', key),
        then:
          goesOn === undefined
            ? controlId(shows ? 'hide' : 'show', key)
            : controlId(shows ? 'show' : 'hide', goesOn),
      },
    );
  };

  return (
    <>
      <p role="status" className="pb-pref-said">
        {said}
      </p>
      <KeepPlace>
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
                      appearance="subtle"
                      icon={<ArrowUp20Regular />}
                      aria-label={`Move ${card.name} up`}
                      title="Move up"
                      disabledFocusable={i === 0}
                      onClick={() => move(card, -1)}
                    />
                    <Button
                      id={controlId('down', card.key)}
                      appearance="subtle"
                      icon={<ArrowDown20Regular />}
                      aria-label={`Move ${card.name} down`}
                      title="Move down"
                      disabledFocusable={i === shown.length - 1}
                      onClick={() => move(card, 1)}
                    />
                    <Button
                      id={controlId('hide', card.key)}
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
      </KeepPlace>
      {chosen === null ? null : (
        <p>
          <Button
            size="small"
            appearance="subtle"
            onClick={() => {
              homeChoice.forget();
              say('Your Home page has its usual cards again.');
              const [first] = usual;
              next.current = first === undefined ? null : controlId('up', first);
            }}
          >
            Back to the usual cards
          </Button>
        </p>
      )}
    </>
  );
}
