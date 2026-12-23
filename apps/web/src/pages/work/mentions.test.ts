import { describe, expect, it } from 'vitest';
import { namedIn, namesNobody, namingAt, peopleFor, tooManyNamed, withName } from './mentions.js';

const person = (name: string) => ({ id: name.toLowerCase().replaceAll(' ', '-'), name });
const people = ['Riley Alder', 'Riley Alder-Beech', 'Sam Cedar'].map(person);

describe('naming a colleague in a comment', () => {
  it('begins at an "@" that starts a word', () => {
    expect(namingAt('Ask @ri', 7)).toEqual({ from: 4, typed: 'ri' });
    expect(namingAt('@', 1)).toEqual({ from: 0, typed: '' });
    expect(namingAt('(@sam', 5)).toEqual({ from: 1, typed: 'sam' });
    // An address is not a name, and what comes after the caret does not count.
    expect(namingAt('write to desk@example.com', 25)).toBeNull();
    expect(namingAt('nobody here', 5)).toBeNull();
    expect(namingAt('@sam\nand then', 13)).toBeNull();
  });

  it('finds people by any part of their name', () => {
    expect(peopleFor(people, 'ced').map(({ name }) => name)).toEqual(['Sam Cedar']);
    expect(peopleFor(people, 'RILEY')).toHaveLength(2);
    expect(peopleFor(people, '')).toHaveLength(3);
    expect(peopleFor(people, 'x')).toEqual([]);
  });

  it('puts the name in place of what was typed', () => {
    const at = namingAt('Ask @ri about it', 7);
    expect(at).not.toBeNull();
    expect(withName('Ask @ri about it', at!, 'Riley Alder')).toEqual({
      text: 'Ask @Riley Alder about it',
      caret: 17,
    });
  });

  it('reads who is named, and does not take one name for another it is part of', () => {
    expect(namedIn('@Riley Alder-Beech please', people).map(({ name }) => name)).toEqual([
      'Riley Alder-Beech',
    ]);
    expect(
      namedIn('@Sam Cedar and @Riley Alder, see this', people).map(({ name }) => name),
    ).toEqual(['Sam Cedar', 'Riley Alder']);
    expect(namedIn('Riley Alder said so', people)).toEqual([]);
  });

  it('finds the first name typed by hand that nobody on the team has', () => {
    expect(namesNobody('Ask @riley about it', people)).toBe('@riley');
    expect(namesNobody('(@Sam, please)', people)).toBe('@Sam');
    expect(namesNobody('@Riley Alder-Beech and @Sam Cedar, please', people)).toBeNull();
    expect(namesNobody('@Sam Cedar’s list, and @robin', people)).toBe('@robin');
    // Neither an address nor a rate is a name.
    expect(namesNobody('Write to desk@example.com, 200 units @ 5.00 or @5', people)).toBeNull();
  });

  it('means the one who was picked where two share a name', () => {
    const [first, second] = [
      { id: 'one', name: 'Sam Cedar' },
      { id: 'two', name: 'Sam Cedar' },
    ];
    expect(namedIn('@Sam Cedar', [first, second], [second])).toEqual([second]);
    expect(namedIn('@Sam Cedar', [first, second])).toEqual([first]);
  });

  it('refuses a comment that names a crowd', () => {
    expect(tooManyNamed(people)).toBeNull();
    expect(tooManyNamed(Array.from({ length: 11 }, (_, i) => person(`Person ${String(i)}`)))).toBe(
      'Name at most 10 people in one comment.',
    );
  });
});
