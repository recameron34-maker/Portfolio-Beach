import type { ReactNode } from 'react';
import type { InvestmentDetail } from '@pb/contracts';
import { isFundPosition } from '../../lib/labels.js';
import { ofInvestment } from './of-investment.js';
import { EditRecordButton, RecordButton } from './RecordButton.js';
import { SaleButton } from './SalePanel.js';

/**
 * What an investment's page offers to those who keep its records (decision 0041): its record to
 * change, a value, a cash flow or a quarter to add, for this investment without being asked, and
 * its sale. A commitment to a fund has no sale of its own here: what the fund sells comes back as
 * its distributions.
 */
export function InvestmentActions({
  detail: d,
  onSaid,
}: {
  detail: InvestmentDetail;
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const about = `${d.companyName} in ${d.vehicleName}`;
  const isFund = isFundPosition(d);
  // The position of a commitment to a fund has no record of its own: it is the commitment's.
  const record =
    isFund && d.commitmentId !== null
      ? ({ kind: 'commitment', id: d.commitmentId, name: d.companyName } as const)
      : ({ kind: 'holding', id: d.id, name: d.investmentNumber } as const);
  return (
    <>
      <EditRecordButton {...record} onSaid={onSaid} />
      {(['mark', 'cash_flow'] as const).map((kind) => (
        <RecordButton
          key={kind}
          kind={kind}
          fixed={ofInvestment(kind, d.investmentNumber)}
          about={about}
          onSaid={onSaid}
        />
      ))}
      {/* A fund has no quarter of its own figures; a company has one, whichever vehicle holds it. */}
      {isFund ? null : (
        <RecordButton
          kind="quarter"
          label="Add quarter"
          fixed={{ company: d.companyName, investmentNumber: null, vehicle: null }}
          about={`${d.companyName}, for every vehicle that holds it`}
          onSaid={onSaid}
        />
      )}
      {isFund ? null : <SaleButton detail={d} onSaid={onSaid} />}
    </>
  );
}
