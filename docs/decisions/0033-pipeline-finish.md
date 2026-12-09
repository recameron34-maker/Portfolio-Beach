# 0033: Pipeline finish (the fund-fit flag, the pass log search, IC conditions as tasks) and pacing targets

- **Status:** Accepted for the prototype. Issue 43 built all three, and the rule and the numbers of pacing and exposure targets (the last section); their page follows on the same branch.
- **Date:** 2026-12-09
- **Deciders:** the build, under the owner's standing instruction of 2026-11-18 (decide, record, build).

## Context

Modules M5 and M7 of `docs/04` ask for a fund-fit flag, a searchable pass history and IC conditions that become tasks. The fit measures (decision 0018), the board, the pass reason and the diligence tasks were built; these three were not.

## Decisions

1. **The flag reads the fit scores, and config says which and at what score.** A deal in flight is flagged by each measure at or below `dealFit.flagAtOrBelow.<measure>`: 0 for the fund relationship (no fund commitment with the sponsor, the flag `docs/04` names), the three rooms (a cap already reached) and the size fit (a target outside the range). Reason: these are the limits the book records. Set aside: limits by target vehicle (a size range or a permitted strategy for each vehicle), which no table holds; they would be invented figures.
2. **No score, no flag.** A measure with a missing input raises nothing. Reason: rule 10; a missing figure is not a finding.
3. **A fund commitment deal is not flagged for its fund relationship.** Reason: the deal is itself the commitment the measure asks for.
4. **The rule is one function in `@pb/workflows` (`fundFitFlags`); the API works it out for the board's list from one read of the reader's book, and the flag travels on the list row, not on the record.** Reason: the book is the reader's own (walls, client entitlement), so two readers may rightly differ. The preview answers each reader the flag the API recorded for that reader, and none for a deal made in the preview, as it does for the fit card. Set aside: the flag on the opportunity record, which one reader's view would then set for all.
5. **Settled deals carry no flag.** A closed deal is a position of the book it would be measured against; a passed one is no longer a question.
6. **The card says "Draft fit flag" and names the measure in words.** Reason: the scores are a draft (0018) and a card hides nothing behind a title.
7. **The pass log is its own section, searched through the list route.** Filters: text in the deal or company name, the sponsor, the pass reason code, and a range over the day the deal was passed (the row now carries `stageEnteredOn`). Reason: a search over the loaded page misses what the page does not hold. Set aside: a second route for passed deals, which would duplicate the list (rule 7).
8. **The text is never matched against a sponsor's name.** Reason: a reader outside a wall is not given that name, and a search that reads it could be used to guess it. The sponsor is chosen by id from the names the reader was given.
9. **The API asks the database and the preview applies the shared rule (`opportunityMatches`); one API test holds the two answers together.** A wildcard character in the text is a character.
10. **Each condition of an approved IC decision becomes an open diligence task, in the same write as the decision, through the task path.** It is owned by the deal lead, audited as `diligence_task.create` with the decision's id, and moves by the task table like any other. Conditions of a declined or deferred decision make none.
11. **Once only, by title.** A condition whose task already exists on the deal (whatever its status) is not made again, so a later approval that repeats a condition leaves the first task as it stands. A retried command is the existing conflict of a second decision on the date, or the stored answer under its idempotency key. Reads write nothing.
12. **Not required for IC, and no due date.** Reason: the committee has sat, and the decision records no date for a condition (rule 10).
13. **Where a condition is filed is config (`pipeline.icConditionTask`): the Legal workstream, with the title prefix "IC condition: ".** Reason: no schema change is needed to mark the task. Set aside for now: a workstream of its own, which is one taxonomy row by migration and a change of this config value.

## Consequences

- `GET /api/v1/opportunities` reads the book once when its page holds a deal in flight; a page of passed deals reads none.
- No migration, no new table, no new role. The list and the IC decision routes keep their roles; row-level security decides what a search finds and what a flag is measured against.

## Pacing and exposure targets (M17): the rule and its numbers

`docs/04` M17 asks for a pacing plan and exposure targets from config, with a view that flags a target out of range. The rule is `docs/08` section 14 (`packages/calc/src/pacing.ts`, fixture 35, the Python twin); the numbers are `config/pacing.json`.

14. **Actuals against a plan only, in two views:** commitments by vintage year beside a plan (`pacingByVintage`), and shares of one base beside a floor and a ceiling (`exposureAgainstRanges`). **No forecast.** Reason: projected calls, distributions and NAV need rates of contribution, fund lives and growth nobody has given, and a figure worked from guessed ones is an invented number (rule 10).
15. **The year is the vintage the fund's record carries, not the year of the commitment date.** Reason: it is the year the commitments page shows and a pacing plan is written by, and a later close of one fund would otherwise land in another year. A commitment whose fund has no vintage is counted apart, never placed by its date.
16. **A plan belongs to a vehicle, named in config exactly as the record names it.** Reason: a commitment belongs to a vehicle, a client's own account is read under entitlement, and a name is the one key a file can hold (ids are generated). A vehicle or a year config leaves out has no plan and shows as missing. Set aside: a plan by vehicle type.
17. **A plan year with nothing committed reads zero, and a year planned at zero has no share.** Reason: the record proves the first; the second is a division by zero, "not calculable", with the difference still shown.
18. **The total is over the planned years only.** Reason: a share of plan that counted commitments of years with no plan would not compare like with like.
19. **The exposure base is held NAV:** the latest Locked marks of the active positions the reader may see. Reason: the Exposure tab and the caps of the deal fit measures already take shares of it, so one share is one figure on every page. Set aside: commitments (co-investments and continuation vehicles have none in the record, so most of the book would be left out) and NAV plus unfunded (most fund commitments have no position and no Locked mark, so the base would add an unfunded balance to a NAV the record does not hold).
20. **Two dimensions, sector and geography.** Reason: every company carries both as taxonomy codes and the Exposure tab already cuts the book by them. Another cut the tab draws (deal type, vehicle, sponsor) is one line in the contract's list.
21. **A range is a floor, a ceiling or both; a share on a bound is within; bounds and shares are compared as they travel.** A code with a range and nothing held has a share of zero, so a floor can flag it; a code with no range shows its share alone.
22. **Currencies are never added.** A commitment in another currency than its vehicle's is counted apart, and a plan in another currency is not compared. Reason: the record keeps a currency on each and holds no conversion rule.
23. **The numbers are a file of their own, `config/pacing.json`, read through a contract (`pacingConfig` in `packages/contracts`), with money and shares as decimal strings.** Reason: `config/definitions.json` holds thresholds as JSON numbers, and a plan is money. The lint is the contract's test and a test that the synthetic values suit the seeded book (a year over and under plan, a year with no plan, a year planned at zero, a share inside, outside and without a range). An installation's own values go in the `pacing.json` of its config folder (`PB_CONFIG_DIR`, for example the gitignored `config/local`), with no code change.

**Left:** the route, the reader, the Pacing page and its preview (next on this branch; the reader must read the currency of a commitment and of its vehicle, which the commitments loader does not select today). A forecast of calls, distributions and NAV, which waits for the assumptions it needs. A plan kept as a record with edits, approval and audit instead of a file. NAV plus unfunded as a base, once fund commitments carry marks of their own.
