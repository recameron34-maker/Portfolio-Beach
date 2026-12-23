# The day of the firm

**What is wrong.** The whole product counts days by UTC. In Chicago or New York the portal therefore says from six or seven in the evening that it is already tomorrow: "As of Dec 24" on Home at 7 pm on December 23, a file "taken in" the next day, a notice due tomorrow shown as due today, and on the evening of the last day of a quarter the next quarter offered first. Found on 2026-12-23 by opening one saved book on UTC and in Chicago: every other word and figure of the 69 pages was the same, a workbook read in either zone gave the same book, and every test passes with `TZ=America/Chicago` (the readers' with `TZ=Asia/Tokyo` too). No return depends on it: a position's value and its cash are set to one date of their own (issue 87).

**Why it is not one line.** `clock.today()` (`packages/adapters/src/clock.ts`) is the one place that says the day, but three rules set a stored moment against it, and changing one side alone breaks them:

- the hold after changed wire instructions (`holdUntil` and `insideHoldWindow`, SEC-12.3): east of UTC it would end hours early. A control never gets weaker by this part;
- the log of what was sent: the API (`distributionRefusal`) and the database (`0038`, `(released_at at time zone 'UTC')::date`) refuse a day before the release, which in the evening would be today;
- the pages cut about 25 moments to a day with `.slice(0, 10)`. Some of them are true moments (`approvedAt`, `releasedAt`), others are a date kept as midnight UTC (`occurredAt` of a note, the date of a paper). A date must never be moved into a zone: every one of them would then be a day early, at every hour.

**What to build.**

1. `Clock` says its zone: `today()` by it, and `dayOf(moment)`. A server takes the zone from the configuration (`UTC` when none is given, as today); the engine in the browser takes the zone of the person's own computer, as their mail and calendar do. Nobody is asked for it.
2. Go through every comparison and every `.slice(0, 10)`: name what is a moment and what is a date, in types where that is cheap (a contract field that is a date is written as a date). Moments go through one helper in the pages; dates stay as they are.
3. The hold stays counted in UTC on both sides. The log of what was sent accepts the day it was at the release in the zone that is furthest behind, by a new migration; the API says the same.
4. The day printed in a client's file is the day of its approval in the zone of the person who approved it, kept with the approval, so that the file reads back as it was.
5. The audit trail keeps its times in UTC and goes on saying so.

**Tests.** Every rule at 01:00 UTC in Chicago, at 23:00 UTC in Tokyo and in Auckland, and on the evening of a quarter's last day; the pages of one book in three zones, whose words may differ in days of moments and in nothing else.

**When.** Before my work (`work.md`): tasks, the calendar and "due today" rest on it.
