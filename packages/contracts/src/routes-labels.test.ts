import { describe, expect, it } from 'vitest';
import { LABEL_COMMANDS, LABEL_STATES, labelCommandBody, labelProposalBody } from './labels.js';
import { API_PREFIX } from './route.js';
import { LABEL_ROUTES } from './routes-labels.js';
import { ROUTES } from './routes.js';

describe('the routes of the labels of a manager\u2019s papers (decision 0041, D41)', () => {
  it('are in the route table, each once', () => {
    for (const route of LABEL_ROUTES)
      expect(
        ROUTES.filter((r) => r.method === route.method && r.path === route.path),
        `${route.method} ${route.path}`,
      ).toEqual([route]);
  });

  it('say who may read what needed a hand, ask for a label and decide on one', () => {
    expect(
      LABEL_ROUTES.map(
        (r) => `${r.method} ${r.path.slice(API_PREFIX.length)}: ${r.roles.join(', ')}`,
      ),
    ).toEqual([
      'GET /data/labels: operations, deal_team, approver, auditor',
      'GET /book/files/{id}/labels: operations, deal_team, approver, auditor',
      'POST /book/files/{id}/labels: operations, deal_team',
      'POST /remembered-labels/{id}/commands: operations, deal_team, approver',
    ]);
    // Whoever asks for one twice, by a second press or a lost answer, has asked once.
    for (const { method, idempotent, auth } of LABEL_ROUTES) {
      expect(auth).toBe(true);
      expect(idempotent ?? false).toBe(method === 'POST');
    }
  });

  it('take a figure by its row and its field, and no word of what it is to be called', () => {
    const asked = { rowId: '5a1f0b52-6d1c-4a52-8b1f-0c0f1f1a2b3c', field: 'value' };
    expect(labelProposalBody.parse(asked)).toEqual(asked);
    for (const wrong of [
      { ...asked, field: '' },
      { ...asked, rowId: 'one' },
      { ...asked, label: 'Your interest stands at' },
      { ...asked, readsAs: 'Closing balance' },
    ])
      expect(labelProposalBody.safeParse(wrong).success).toBe(false);
  });

  it('take a step by its name, with what it is for where somebody said so', () => {
    for (const command of LABEL_COMMANDS)
      expect(labelCommandBody.parse({ command })).toEqual({ command });
    expect(
      labelCommandBody.parse({ command: 'switch_off', reason: ' It is another year ' }),
    ).toEqual({ command: 'switch_off', reason: 'It is another year' });
    for (const wrong of [
      { command: 'propose' },
      { command: 'delete' },
      {},
      { command: 'approve', state: 'in_use' },
    ])
      expect(labelCommandBody.safeParse(wrong).success).toBe(false);
    expect(LABEL_STATES).toEqual(['proposed', 'in_use', 'off']);
  });
});
