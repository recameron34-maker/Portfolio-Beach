import { beforeEach, describe, expect, it } from 'vitest';
import {
  HOME_CARDS,
  HOME_SECTIONS,
  homeChoice,
  homeRows,
  moveCard,
  withCard,
} from './home-cards.js';

beforeEach(() => {
  localStorage.clear();
  homeChoice.start();
});

describe('the cards of Home (decision 0046)', () => {
  it('each have a name of their own and say what stands on them', () => {
    expect(new Set(HOME_CARDS.map(({ name }) => name)).size).toBe(HOME_SECTIONS.length);
    for (const { about } of HOME_CARDS) expect(about).toMatch(/^[A-Z].*[^.]$/);
  });

  it('put two of half the width in a row, and a wide one in its own', () => {
    expect(homeRows(['work', 'tiles', 'attention', 'capital', 'exposure', 'trend'])).toEqual([
      ['work'],
      ['tiles'],
      ['attention', 'capital'],
      ['exposure', 'trend'],
    ]);
    expect(homeRows(['attention', 'tiles', 'capital', 'deals', 'coming'])).toEqual([
      ['attention'],
      ['tiles'],
      ['capital', 'deals'],
      ['coming'],
    ]);
    expect(homeRows([])).toEqual([]);
  });

  it('are the ones of the role until a person arranges their own', () => {
    expect(homeChoice.get()).toBeNull();
    homeChoice.set(['deals', 'tiles']);
    homeChoice.start();
    expect(homeChoice.get()).toEqual(['deals', 'tiles']);
    homeChoice.forget();
    homeChoice.start();
    expect(homeChoice.get()).toBeNull();
  });

  it('may all be hidden, and that is remembered too', () => {
    homeChoice.set([]);
    homeChoice.start();
    expect(homeChoice.get()).toEqual([]);
  });

  it('drop a card that is no longer there, and one that is named twice', () => {
    localStorage.setItem('pb-home', 'tiles weather deals tiles');
    homeChoice.start();
    expect(homeChoice.get()).toEqual(['tiles', 'deals']);
  });

  it('are the usual ones when what was kept names none of them', () => {
    localStorage.setItem('pb-home', '["tiles","attention"]');
    homeChoice.start();
    expect(homeChoice.get()).toBeNull();
  });

  it('come at the end when they are added, and move a place at a time', () => {
    expect(withCard(['tiles', 'capital'], 'deals', true)).toEqual(['tiles', 'capital', 'deals']);
    expect(withCard(['tiles', 'capital'], 'tiles', false)).toEqual(['capital']);
    expect(moveCard(['tiles', 'capital', 'deals'], 'deals', -1)).toEqual([
      'tiles',
      'deals',
      'capital',
    ]);
    expect(moveCard(['tiles', 'capital', 'deals'], 'tiles', 1)).toEqual([
      'capital',
      'tiles',
      'deals',
    ]);
    expect(moveCard(['tiles', 'capital'], 'tiles', -1)).toEqual(['tiles', 'capital']);
    expect(moveCard(['tiles', 'capital'], 'capital', 1)).toEqual(['tiles', 'capital']);
    expect(moveCard(['tiles'], 'deals', 1)).toEqual(['tiles']);
  });
});
