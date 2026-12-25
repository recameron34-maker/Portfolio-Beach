import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '@fluentui/react-components';
import { wasKept } from '../../app/kept-choice.js';
import type { KeptChoice } from '../../app/kept-choice.js';
import {
  FIRST_PAGES,
  forgetPreferences,
  isAllStandard,
  lookChoice,
  onPreferences,
  opensOnChoice,
  SPACINGS,
  spacingChoice,
  TITLES,
  titlesChoice,
} from '../../app/preferences.js';
import { TEXT_SIZES, textSizeChoice } from '../../app/text-size.js';
import { LOOKS } from '../../app/theme.js';
import { Card, PageHeader, SectionHeader } from '../../components/ui.js';
import { Choice } from './Choice.js';
import type { ChoiceOption } from './Choice.js';
import { HomeCards } from './HomeCards.js';
import { LookPicture } from './LookPicture.js';
import { useSaid } from './use-said.js';
import './preferences.css';

/** A question whose answer is kept in this browser as soon as it is given. */
function Kept<K extends string>({
  title,
  choice,
  options,
}: {
  title: string;
  choice: KeptChoice<K>;
  options: readonly ChoiceOption<K>[];
}): ReactNode {
  const chosen = useSyncExternalStore(choice.on, choice.get);
  return <Choice title={title} options={options} chosen={chosen} onChoose={choice.set} />;
}

const LOOK_OPTIONS = LOOKS.map((look) => ({ ...look, picture: <LookPicture look={look.key} /> }));

const notKept = (): string =>
  wasKept() ? '' : 'This browser could not keep that: it holds until you close the portal.';

/**
 * How the portal looks and opens, for the person who sits here (decision 0046). Every change is on
 * the page at once and there is nothing to save. It is kept in this browser and nowhere else: the
 * book is the same for everybody, and a colleague at the next desk may like it another way.
 */
export function PreferencesPage(): ReactNode {
  const [said, say] = useSaid(onPreferences, notKept);
  const isStandard = useSyncExternalStore(onPreferences, isAllStandard);
  const backToStandard = (): void => {
    forgetPreferences();
    say('Everything is as the portal comes.');
    // The button goes now, and the keyboard goes on with the first question.
    document.querySelector<HTMLElement>('.pb-pref-choice input')?.focus();
  };
  return (
    <>
      <PageHeader
        title="Preferences"
        meta="How the portal looks and opens for you. Every change is there at once. It is kept in this browser and changes nothing in anybody else's."
        actions={
          isStandard ? undefined : <Button onClick={backToStandard}>Back to the standard</Button>
        }
      />
      <p role="status" className="pb-pref-said">
        {said}
      </p>
      <Card>
        <SectionHeader>Colours and type</SectionHeader>
        <Kept title="Look" choice={lookChoice} options={LOOK_OPTIONS} />
        <Kept title="Text size" choice={textSizeChoice} options={TEXT_SIZES} />
        <Kept title="Titles" choice={titlesChoice} options={TITLES} />
        <Kept title="Spacing" choice={spacingChoice} options={SPACINGS} />
      </Card>
      <Card id="home">
        <SectionHeader actions={<Link to="/">Open Home</Link>}>Your Home page</SectionHeader>
        <HomeCards />
      </Card>
      <Card>
        <SectionHeader>When you sign in</SectionHeader>
        <Kept title="The portal opens on" choice={opensOnChoice} options={FIRST_PAGES} />
      </Card>
    </>
  );
}
