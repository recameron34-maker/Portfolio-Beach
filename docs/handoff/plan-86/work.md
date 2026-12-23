# What there is to do, and when

**Built** on `pb/86-my-work` (migration 0096, decision 0041 D32, `docs/18` sections 6, 26 and 27): My work (`/work`), tasks about any record or none and the questions of a client, comments with a colleague named by "@", Team schedule (`/schedule`) by month and as a list with its calendar file, quarters that open by themselves with a line for each commitment, the audited accounts and each K-1, and the reminder to a manager with the record that it was sent. 

**Built** on `pb/86-team-schedule`, on top of it (migration 0097, decision 0041 D50, `docs/18` section 26): the team's own entries on the schedule (meetings, annual meetings, trips, days away, by the hour or for whole days, once or again), its week with a row for each person, the word who is away before an entry is saved, their hours and places in the calendar file, and the names of the team in every book of the private portal.

**What is left**, for a later release. Read `common.md`, `wave2.md`, `wave3.md` and `later.md` first. Study: work 31, 42, 52, 76.

6. **What changed between two dates**, for a sponsor, a vehicle, a client or a fund: one page to take into a meeting: values then and now, calls and distributions between, new and sold positions, company figures up and down, documents that came, what is late, open tasks and the last notes. Built from what other pages know, printable. What is late, the open tasks and the last notes of a record have their rules since this part: `expectedRows` and `workItems` (`packages/workflows/src/controls-expected.ts`, `controls-work.ts`), and the notes of `docs/18` section 27.
7. **A day in one text** (work 52): what is due and what waits, to copy or to print for a morning meeting, made from the same list as My work. Nothing is sent.
8. **Due days of one fund of its own** (work 42): the days in config are by kind of fund (`documents.fundReportDueDays`). Where an agreement says otherwise, the fund should say so itself, with the page it stands on.
9. **What we owe each client, and when** (work 42): a client's report has a due day on the schedule (`reporting.clientReportDueDays`), one for all of them. A client whose agreement says another day needs its own.

**Tests that matter most:** a walled record gives an outsider nothing on any of these pages, neither a line nor a number; the page between two dates says the same as the pages it is made from; a figure with no value on one of the two days is said to be open, never taken from another day.
