import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import * as n from './notes.js';
import * as s from './schemas.js';

/**
 * The routes of what a person writes down about a call or a meeting (docs/04 M6, docs/18
 * section 27, decision 0041 D24), and of the next steps that come out of it. A note about a deal
 * or a position is read by whoever may open that and its sponsor, and by nobody else (SEC-5.3):
 * a record the caller may not open is 404, whatever is on it.
 */
const about = (path: string, what: string, also: string): readonly RouteDefinition[] => [
  {
    method: 'GET',
    path: `${API_PREFIX}/${path}/{id}/interactions`,
    summary: `The interactions about ${what}, newest first, each with who was there, what was written down and its next step${also} (404 when not visible)`,
    tags: ['relationships'],
    roles: s.RELATIONSHIP_READ_ROLES,
    auth: true,
    query: s.pageQuery,
    response: s.sponsorInteractionPage,
  },
  writeAbout(path, what),
];

const writeAbout = (path: string, what: string): RouteDefinition => ({
  method: 'POST',
  path: `${API_PREFIX}/${path}/{id}/interactions`,
  summary: `Write down a call, a meeting or a note about ${what}, with who was there and an optional next step, which becomes a task (404 when not visible)`,
  tags: ['relationships'],
  roles: n.NOTE_WRITE_ROLES,
  auth: true,
  body: n.noteBody,
  response: s.sponsorInteraction,
  responseStatus: 201,
});

export const NOTE_ROUTES: readonly RouteDefinition[] = [
  // The list of a sponsor is with its contacts, in routes.ts.
  writeAbout('sponsors', 'a sponsor'),
  ...about('opportunities', 'a deal', ''),
  ...about('investments', 'a position', ', with those about the deal it came from'),
  {
    method: 'GET',
    path: `${API_PREFIX}/interactions/{id}`,
    summary:
      'One interaction as the lists show it: what a person wrote down with its next step, or what was captured (404 when not visible)',
    tags: ['relationships'],
    roles: s.RELATIONSHIP_READ_ROLES,
    auth: true,
    response: s.sponsorInteraction,
  },
  {
    method: 'PATCH',
    path: `${API_PREFIX}/interactions/{id}`,
    summary:
      'Correct a note: only its writer, and only one written by hand (404 otherwise). What it said before stays on record and is on the audit trail',
    tags: ['relationships'],
    roles: n.NOTE_WRITE_ROLES,
    auth: true,
    body: n.noteBody,
    response: s.sponsorInteraction,
  },
  {
    method: 'DELETE',
    path: `${API_PREFIX}/interactions/{id}`,
    summary:
      'Take back an interaction the caller wrote or captured (SEC-13.2): it leaves every list, its text is cleared and an open next step is dropped (404 for one of somebody else)',
    tags: ['relationships'],
    roles: n.NOTE_WRITE_ROLES,
    auth: true,
    response: n.noteRemoved,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/interactions/{id}/versions`,
    summary: 'What a note said before each correction, the latest first (404 when not visible)',
    tags: ['relationships'],
    roles: s.RELATIONSHIP_READ_ROLES,
    auth: true,
    response: n.noteVersionList,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/next-steps`,
    summary:
      "The next steps that are still open, the first due first: the caller's own, or those about one deal or one position",
    tags: ['relationships'],
    roles: s.RELATIONSHIP_READ_ROLES,
    auth: true,
    query: n.nextStepListQuery,
    response: n.openNextStepList,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/next-steps/{id}`,
    summary: 'One next step, open or not (404 when its note is not visible)',
    tags: ['relationships'],
    roles: s.RELATIONSHIP_READ_ROLES,
    auth: true,
    response: s.nextStep,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/next-steps/{id}/commands`,
    summary:
      'Finish, drop or take up again a next step (docs/18 section 27): the person it is given to, or who wrote the note',
    tags: ['relationships'],
    roles: n.NOTE_WRITE_ROLES,
    auth: true,
    body: n.nextStepCommandBody,
    response: s.nextStep,
  },
];
