import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keptChoice, oneOf } from './kept-choice.js';

const DRINKS = [{ key: 'tea' }, { key: 'coffee' }] as const;
const drink = () => {
  const shown: string[] = [];
  const choice = keptChoice<'tea' | 'coffee'>({
    key: 'trial-drink',
    standard: 'tea',
    read: oneOf(DRINKS),
    show: (value) => shown.push(value),
  });
  choice.start();
  return { choice, shown };
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('a choice kept in this browser', () => {
  it('starts at the standard, is shown at once and found again the next time', () => {
    const { choice, shown } = drink();
    expect(choice.get()).toBe('tea');
    choice.set('coffee');
    expect(shown).toEqual(['tea', 'coffee']);
    expect(localStorage.getItem('trial-drink')).toBe('coffee');
    expect(drink().choice.get()).toBe('coffee');
  });

  it('takes what it does not know for the standard, and works where nothing can be kept', () => {
    localStorage.setItem('trial-drink', 'soup');
    const { choice } = drink();
    expect(choice.get()).toBe('tea');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    choice.set('coffee');
    expect(choice.get()).toBe('coffee');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(drink().choice.get()).toBe('tea');
  });

  it('keeps nothing once it is back at the standard, so that a new standard reaches the person', () => {
    const { choice, shown } = drink();
    choice.set('coffee');
    choice.forget();
    expect(choice.get()).toBe('tea');
    expect(shown.at(-1)).toBe('tea');
    expect(localStorage.getItem('trial-drink')).toBeNull();
  });

  it('tells its listeners of a change, and of no other call', () => {
    const { choice } = drink();
    const heard = vi.fn();
    const stop = choice.on(heard);
    choice.set('coffee');
    choice.set('coffee');
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    choice.set('tea');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('follows another window of the portal', () => {
    const { choice } = drink();
    localStorage.setItem('trial-drink', 'coffee');
    window.dispatchEvent(new StorageEvent('storage', { key: 'another' }));
    expect(choice.get()).toBe('tea');
    window.dispatchEvent(new StorageEvent('storage', { key: 'trial-drink' }));
    expect(choice.get()).toBe('coffee');
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(choice.get()).toBe('tea');
  });
});
