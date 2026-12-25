import { useContext, useEffect, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { Add16Regular } from '@fluentui/react-icons';
import { isFundPosition } from '../lib/labels.js';
import { LogoContext } from './record-logos.js';
import type { LogoKind, LogoPicture, RecordLogos } from './record-logos.js';

const nothing = (): (() => void) => () => undefined;

/** The picture beside a name, asked for and shown when it is here. */
function usePicture(
  logos: RecordLogos | null,
  kind: LogoKind,
  name: string | null,
): LogoPicture | null {
  const picture = useSyncExternalStore(logos?.subscribe ?? nothing, () =>
    logos === null || name === null ? null : logos.picture(kind, name),
  );
  useEffect(() => {
    if (name !== null) logos?.want(kind, name);
  }, [logos, kind, name]);
  return picture;
}

/** Whose logo an investment has: its company's, and for a commitment to a fund the manager's. */
export function InvestmentLogo({
  investment,
  place = 'row',
}: {
  investment: { dealType: string; companyName: string; sponsorName: string };
  place?: 'row' | 'head';
}): ReactNode {
  const whose = isFundPosition(investment)
    ? ({ of: 'sponsor', name: investment.sponsorName } as const)
    : ({ of: 'company', name: investment.companyName } as const);
  return place === 'head' ? <HeadLogo {...whose} /> : <RecordLogo {...whose} />;
}

/** The logo at the head of a record's own page, with the way to add it, or another one. */
export function HeadLogo({ of: kind, name }: { of: LogoKind; name: string }): ReactNode {
  const logos = useContext(LogoContext);
  const isThere = usePicture(logos, kind, name) !== null;
  const logo = <RecordLogo of={kind} name={name} place="head" />;
  const change = logos?.change;
  if (change === undefined) return logo;
  const does = {
    size: 'small',
    onClick: () => {
      change(kind, name);
    },
  } as const;
  return isThere ? (
    <Button
      {...does}
      className="pb-logo-change"
      appearance="transparent"
      aria-label="Change the logo"
      title="Change the logo"
    >
      {logo}
    </Button>
  ) : (
    <Button {...does} appearance="subtle" icon={<Add16Regular />}>
      Add a logo
    </Button>
  );
}

/**
 * The logo of a sponsor or a company beside its name (decision 0044). A fund takes its sponsor's. In
 * a row it keeps its place when there is none, so that the names stand under each other.
 */
export function RecordLogo({
  of: kind,
  name,
  place = 'row',
}: {
  of: LogoKind;
  name: string | null;
  place?: 'row' | 'head';
}): ReactNode {
  const logos = useContext(LogoContext);
  const picture = usePicture(logos, kind, name);
  if (picture === null && (place === 'head' || logos?.hasAny !== true)) return null;
  const looks = [
    'pb-record-logo',
    place === 'head' && 'is-head',
    picture !== null && 'is-there',
    picture?.isForDark === true && 'is-for-dark',
  ];
  return (
    <span className={looks.filter(Boolean).join(' ')} data-testid="record-logo">
      {picture === null ? null : <img src={picture.src} alt="" decoding="async" />}
    </span>
  );
}
