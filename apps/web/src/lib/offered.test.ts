import { describe, expect, it } from 'vitest';
import { offered, sayable } from './offered.js';

const stages = ['sourced', 'ic', 'approved', 'closing', 'closed', 'passed'].map((stage) => ({
  code: `deal_stage.${stage}`,
}));
const codes = (terms: readonly { code: string }[]): string[] => terms.map(({ code }) => code);

describe('the terms a list offers', () => {
  it('leaves out the stages of a deal that a decision here leads to', () => {
    const open = ['deal_stage.sourced', 'deal_stage.ic', 'deal_stage.passed'];
    expect(codes(offered(stages))).toEqual(open);
    expect(codes(sayable(stages))).toEqual(open);
  });

  it('keeps what is chosen already, in its place', () => {
    expect(codes(offered(stages, 'deal_stage.closing'))).toEqual([
      'deal_stage.sourced',
      'deal_stage.ic',
      'deal_stage.closing',
      'deal_stage.passed',
    ]);
  });
});
