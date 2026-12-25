# 0046: A calmer look, and a page where each person sets their own

- **Status:** Accepted for the prototype. Asked for by the owner, who chose the look from three pictures.
- **Date:** 2026-12-25
- **Deciders:** the owner (the look, and that each person can change it), the build (how, under the owner's standing instruction of 2026-11-18)

## Context

The owner, 2026-12-25:

> We may need to make the page design more luxurious and easy on the eye

What the ledger look of decision 0026 was good at, a great deal on one screen, was also what made it hard: every section was a rule across the page, every title was the size of the words under it, and nothing said where to look first. Three drafts of Home went to the owner as pictures: a deep navy menu beside ivory pages, a light one all over, and a dark one. The answer:

> Make 1 default, add a customize dashboard (or professional name for that) page that allows you to change the UI to fit what you like

## Decision

1. **Navy and ivory is the standard.** A deep navy menu, an ivory page, and soft white cards that rest on it. Page titles, section titles and key figures are set in the brand's display face and are much larger than the words under them (40, 22 and 27 as drawn, against 13), so a page is read from the top down. There is more room at the sides, inside a card, between two of them and in a row of a table. The room at the sides follows the window's width: a list shows as many columns on a laptop as it did before.
2. **What belongs together stands on one card.** A section, a list with its search and its filters, a form, a month. In place of a rule over each section there is the card's edge. A strip inside a card keeps its rules and gets no second card. Tables keep everything decision 0026 gave them: quiet heads, a hairline between rows, figures in columns.
3. **The page is called Preferences**, at the foot of the menu on every page and at the end of **Text size**. "Customize dashboard" would promise Home alone, and the page does more:
   - **Look:** Navy and ivory, Light linen, Evening. Each is shown as a small drawing of the portal in its own colours.
   - **Text size:** the four of decision 0045.
   - **Titles:** Classic (the display face) or Plain (the face of everything else).
   - **Spacing:** Roomy or Compact.
   - **Your Home page:** which cards stand on it, and in what order.
   - **The portal opens on:** as usual, or one of five pages.
4. **A change is there at once.** There is no button to save and nothing to get wrong: **Back to the standard** undoes all of it.
5. **It is kept in that browser and nowhere else,** as the text size is. It says nothing about the book, a reader may save nothing there, and the colleague at the next desk may like it another way. Another window of the portal in the same browser follows. It belongs to the browser and not to an account: whoever signs in on the same computer next finds the same look. The public demo stands on the same address, so it keeps its choices under names of its own, and trying Evening there changes nothing in the portal.
6. **A look is configuration.** `config/brand.json` > `looks` names each with the few colours in which it differs from the brand's own. `apps/web/src/app/theme.ts` works out the rest by the same formulas for every look: tints, inks, rules, shadows, the kit's theme. No style names a look, so a deploying firm changes or adds one in the file, and it is on the page.
7. **Every look passes the same tests as the standard one:** 7:1 for words on the page and on a card, 6:1 on a tint, 3:1 for a line that has to be seen, and none of the kit's own greys left. The accessibility scan of the browser journeys reads eleven pages in each of the others.
8. **Evening is a look of its own, not the others turned over.** Ivory words on deep navy, no pure black and no pure white. Its eight chart colours were chosen by a check for colour-blind readers, not by eye. What was drawn for paper stays on paper: the firm's logo and the logos of sponsors and companies stand on a light tile in every look. And paper is printed as the standard look, whatever the screen shows, on white. The dark ground is there before the app has loaded: a file of a few lines, written by the build, reads the look and puts its ground under the page, because the page's rules allow no script inside it.
9. **Home can show more.** Beside the cards it had: what waits for the reader (the first lines of My work), what comes next (the team schedule), the deals that are due first, and exposure by sector and by sponsor. Each says how much more there is and leads to its page. These four stand on their own: a portfolio with nothing in it yet still has tasks and deals. When the figures of the whole portfolio cannot be read, one card says so, once, and the others keep their places. Whoever reloads Home stays on it, whichever page the portal opens on. What each role sees without choosing is as it was, in `config/role_focus.json`.
10. **The menu's colours are the menu's alone.** The panel for one record is a drawer too, as the phone's menu is; in the menu's ivory its title and its Cancel button could not be read. A test holds every rule that uses them to the menu. In a laptop's window the menu gives up its air before anything else, so that all of it is in sight; in a lower one its areas scroll by themselves, under a bar in its own colour, and Preferences stays in sight below them: on Windows, where a bar takes room, the page's light one stood in the middle of the navy, and on a Mac, which shows no bar, the foot fades out while more lies below.
11. **On a phone the titles are smaller and the cards slimmer** (28, 20 and 20 as drawn), so the words keep their room.
12. **The way in looks like what is behind it.** The page to sign in stands on one sheet on the same ivory, with the picture beside the field where the window has room for both.

## What this changes in earlier decisions

- **0026** (the ledger look): sections are cards, and a card has a shadow. Its rules for tables, states, motion and words stand.
- **0036** (the brand's type): the display face is also on page titles, section titles and key figures. It stays off tables, labels, buttons and running text, and keeps its one weight and its lining figures. The brand's colours are not changed.
- **0045** set a dark look aside because nobody had asked for one. Somebody has now.

## What was set aside

- **Free choice of colours.** Whoever picks an accent and a ground by hand soon has words nobody can read, and no test could say so beforehand. Three looks that are known to work are worth more than any number that might.
- **A board on which cards are dragged and resized.** It takes an afternoon to learn, it breaks on a phone, and a card that is half as high shows half a list. Two buttons, up and down, work with a finger and from the keyboard, and the page pairs half-width cards by itself.
- **One look for the whole firm, set by the owner.** The wish came from what is easy on a person's own eyes. The standard is the firm's; the rest is each person's.
- **Keeping it with the account.** It would follow a person from one computer to the next, but it would write to the book for something that is no record, and a reader could not have it at all.
- **Following the computer's own dark mode.** It would change a page nobody asked to change, in the middle of a day.
- **More cards of figures.** Each card of Home answers a question somebody asks in the morning. A figure without one belongs on its page.

## What stays open

- Report files (Word, PowerPoint, Excel) and the public website keep the brand's own look.
- A person who works on two computers sets it twice.
- The brand's own eight chart colours pass for contrast but not every stricter check for colour-blind readers: sage and ochre are hard to tell apart, and two are very dark. They are the owner's choice of decision 0036 and stay; every chart has its table beside it.
