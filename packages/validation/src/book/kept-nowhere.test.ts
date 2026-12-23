import { describe, expect, it } from 'vitest';
import { readHeading } from './headings.js';
import { figureSaidIn, keptNowhere } from './kept-nowhere.js';

/*
 * The words around a table name figures that no record keeps as plainly as those one does. A name
 * can hold such a word too, "Sample Rating Services", and says nothing of any figure.
 */

describe('a line of words that names a figure no record keeps', () => {
  it.each([
    ['Employees at quarter end', 'the number of employees'],
    ['Headcount', 'the number of employees'],
    ['Number of FTEs by company', 'the number of employees'],
    ['Capital expenditure of the companies ($m)', 'the capital expenditure'],
    ['Capex, 2024 to 2026', 'the capital expenditure'],
    ['ARR ($m)', 'the recurring revenue'],
    ['Annual recurring revenue', 'the recurring revenue'],
    ['Sample Alder Software: net revenue retention', 'how many customers or people stay'],
    ['Rates used', 'a rate'],
    ['Manager scores', 'a rating'],
    ['NAV per unit', 'an amount for each unit'],
    ['Revenue per employee ($k)', 'an amount for each employee'],
    ['Deals shown to us by sponsor', 'a count of deals or meetings'],
    ['Values of ARR', 'the recurring revenue'],
    ['Contributed by investors', 'what all its investors paid in or received'],
    ['Distributions to our clients ($m)', 'what all its investors paid in or received'],
  ])('%s', (text, what) => {
    expect(figureSaidIn(text)).toMatchObject({ is: 'nowhere', what });
  });

  it.each([
    ['Fair value by sector ($m)', false],
    ['LTM EBITDA', false],
    ['Net debt / EBITDA', false],
    ['Cash at quarter end', false],
    ['Values', true],
    ['Value by quarter', true],
  ])('knows the figure of "%s"', (text, isLoose) => {
    expect(figureSaidIn(text)).toEqual({ is: 'known', isLoose });
  });

  it('does not choose between two figures', () => {
    expect(figureSaidIn('Revenue and headcount')).toEqual({ is: 'several' });
  });

  it.each([
    'Sample Rating Services',
    'Trial Customer Analytics',
    'Sample Beach Co-Invest I',
    'Trial Cedar Holdings, Q3 2026',
    'By day',
    'By quarter',
    'KPIs',
    'Investors',
    'Trial Partners for Investors',
    'Book1',
    '',
  ])('says nothing of a figure for "%s"', (text) => {
    expect(figureSaidIn(text)).toBeNull();
  });
});

describe('a label that is the name of a figure no record keeps', () => {
  it.each([
    'ARR ($m)',
    'Net new ARR',
    'Customers',
    'Employees',
    'Order backlog',
    'Pupils enrolled',
    'Practices',
  ])('%s', (text) => {
    expect(keptNowhere(readHeading(text))).not.toBeNull();
  });

  it.each(['Revenue', 'Net debt', 'NAV', 'Sample Alder Software', 'Software', 'Total'])(
    'and "%s" is none',
    (text) => {
      expect(keptNowhere(readHeading(text))).toBeNull();
    },
  );
});
