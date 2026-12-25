# 0044: Logos of sponsors and companies, attached by name

- **Status:** Accepted for the prototype. Asked for by the owner.
- **Date:** 2026-12-24
- **Deciders:** the owner (what it has to do), the build (how, under the owner's standing instruction of 2026-11-18)

## Context

The owner, 2026-12-24:

> Also scan the web for GPs and portfolio companies and have approves me logos for funds and GPs that are likely matches for the logos you find

And, when the build proposed a button that looks a name up:

> was asking you to build a database of logos so we can just auto attach

And, when the pages were almost done:

> Would also be good to be able to manually add logos for the portfolio companies

So the portal gets logos from a database, attaches them by itself, and asks only where a match is likely but not proven. Two things limit how. This repository is public and holds no real name and no real logo (`docs/10`). And what the private portal has on record is told to nobody: a search service that is asked for the logo of a company learns that the firm looks at it.

## Options considered

1. **Ask a logo service for each name.** Always up to date, and it tells a stranger the portfolio. Set aside.
2. **A button that asks a service when somebody presses it.** The same, less often. Proposed by the build and turned down by the owner.
3. **One file with every logo, made outside the repository, given to the owner and added to the portal once** (chosen). The names are matched in the browser. Nothing on record leaves the portal, and the file can be replaced by a newer one.
4. **The file as a part of the website.** Then nobody has to add it, and a public website would hand out a collection of other firms' marks. The website is also built from this repository, which may not hold it. Set aside.

## Decision

1. **The database is one file.** A ZIP: first its list (`logos.json`), then the pictures, stored without a second packing, so that one of them can be read by where it lies. The list names managers and companies, the pictures they have, the other names they go by, and which managers show a company on their website. A manager without a picture stands in it as well: a name that two firms could mean is then known to be one.
2. **It is made from public sources by the build:** the lists of investment advisers that the SEC publishes, and the firms' own websites, read with respect for what a site allows. The programs that collected it and the file itself stay outside this repository. The owner gets the file and adds it on the page **Logos**.
3. **Names are matched in the browser, by a written rule (`logo-match.ts`).** The same name, whatever its legal form, is the same firm where only one firm in the list has it. For a sponsor, common words such as "Capital" and "Partners" may differ when what is left is telling (two words, or eight letters) and no other manager shares it. A company is proven by its sponsor on record listing it, or by a name that is telling by itself. A match that is proven is attached without a question. One that is only likely is shown on the page **Logos** with who lists it, for a yes or a no, one press for all. Each picture is offered once, and where everybody who could be meant has the same one there is no question. Everything else gets no logo.
4. **What a person says always wins,** and it is all that is kept of matches: the picture for a name, or that it has none. What the rule finds is worked out each time, so a newer file or a better rule counts at once.
5. **A fund shows the logo of its sponsor,** and an investment that is a commitment to a fund too. Nothing is kept for a fund.
6. **The private store keeps the file and what people said,** in two tables of its own (`logo_library`, `logo_picks`). They are no part of the book: going back to an earlier version leaves them as they are. The file lies with the kept papers and counts against their room (decision 0015). The page fetches single pieces of it by where they lie: the list first, then the pictures of the names a page shows. Everyone who may open the portal sees logos, and everyone but a reader may change them.
7. **A logo stands beside a name and never in its place.** In a list it has a column of its own in the first cell, on a page of one record it stands beside the title, and on a phone it leaves the lists to the names. A light logo stands on a dark tile. While the portal has no logo at all there is no tile anywhere, as in the demo and the full app.
8. **Pictures of their own, by hand,** with or without a file of logos. On the page of an investment or a sponsor, **Add a logo** (or a press on the logo there is) takes a picture that is chosen or pasted, or one of the file by any words; the page **Logos** offers the same beside every name. It also takes many pictures at once, each for the record its file is named after: the whole name first, then without words such as "logo" or "white", then as the beginning of one name alone. What fits no name, or more than one, is said and not guessed.
9. **The browser makes the picture ready** (`logo-picture.ts`). Any kind it opens is taken, a drawing (SVG) too, of any size. It is cut to what can be seen on its ground, made at most 480 by 192, and sent as a PNG: the store never gets a drawing, which can hold more than a picture (SEC-10.3). Light letters on nothing are marked for a dark tile.

## What stays open

- The marks belong to their owners. The portal shows them beside their owners' names to the people of one firm. Putting them on papers that leave the firm is a question for the firm.
- The full app has no file of logos. Its place would be the document store with the same rule and the same page.
- A firm that has changed its name or its logo since the file was made keeps the old one until there is a newer file.
