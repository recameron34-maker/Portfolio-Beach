# 0045: Text that is easy to read, in the size each person needs

- **Status:** Accepted for the prototype. Asked for by the owner.
- **Date:** 2026-12-25
- **Deciders:** the owner (what it has to do), the build (how, under the owner's standing instruction of 2026-11-18)

## Context

The owner, 2026-12-25:

> I'm worried the colors and font sizes will be challenging for older members of our team

The worry was right. The design of decisions 0026 and 0036 was drawn for density: 13px for what is read, 12 for labels, 11 on an axis. The main text had plenty of contrast (12.3:1 on the page), but secondary words stood at 5.7:1, a watch word at 5.1:1, and the rules between rows at 1.2:1, which is hard to see at all. All of it met the usual level of the accessibility guidelines (4.5:1 for words), and none of it left room for eyes that see less contrast.

## Decision

1. **Everything is larger from the start.** The standard size shows what is read at 15px, labels at 14 and an axis at 13, and the room around the words grows with them: rows, fields, buttons, the menu and the gaps keep their proportions, so a page is the same page, about 15% larger.
2. **Each person sets their own.** **Text size** stands by its name at the top of every page, and in the menu on a phone: Small (as the design is drawn, more rows on a screen), Standard, Large, Largest. The page changes at once behind the open menu, so the sizes can be tried one after another. The choice is kept in that browser and nowhere else: it says nothing about the book, and the colleague at the next desk may need another.
3. **A larger size set in the browser itself counts too,** because every size is in the reader's own measure (rem). On a phone the larger sizes take half their step, so the words still find room. Paper is printed at the size it always was.
4. **The styles stay written as they were drawn.** The build turns every length from 4px up into rem with one factor, 15/13 (`apps/web/src/lib/units.ts`, `vite.config.ts`), and the kit's sizes go through the same function (`app/theme.ts`). Lines and outlines stay as thin as they are, and so does what a finger needs (44px). A drawing is laid out in the design's px and drawn larger as a whole, its words with it (`components/charts/useWidth.ts`). So are the marks: each of their sizes is said once more in `components/marks/marks.css`. A script that counts in px reads a length through `inPx`.
5. **Stronger colours.** Every word has 7:1 on the page and on the card, the guidelines' enhanced level, and 6:1 on a tint: secondary words, links, the words of a state, the word of the current step. The rules are darker (1.75:1 under a header, 1.4:1 between rows), and a word that cannot be used now can still be read (4.3:1). The colours keep their hues; tests hold the ratios (`apps/web/src/lib/theme.test.ts`).
6. **The brand's file is not changed.** `config/brand.json` is also what the report files and the website are made from. The app reads two of its colours a step darker, by formula, as it does for the inks (decision 0007).
7. **The bar at the top gives way before it crowds.** With less room than its words need, a control keeps its picture and loses its word, which stays for a screen reader and as its title.
8. **The way in is as easy to read.** The pages to sign in, to pair a phone and to manage access, and the smaller portal, take the same sizes and the same stronger colours at the standard size (`scaledSheet`, `ChatGPT/hosting/routes.mjs` and `bundles.mjs`). On a low screen the picture of the first page gives way, so the field for the password is in view without scrolling.
9. **A form keeps its shape at any size.** The kit fixes a field at 32px whatever the size of its words; a field is now as high as the button and the list beside it, and 44px where a finger is used. A list opens under its field or over it and scrolls there (`apps/web/src/app/placing.ts`): as the kit has it, a list that fits on neither side opens beside the field, over the rest of the form. And the page stays where it is when a list opens. The kit looks for what scrolls around the list before the list stands in its place, and where the page is a part of a px higher than it says, which larger type brings about, it scrolled the page to its top.
10. **Nothing sticks out.** A frame that scrolls holds the words only a screen reader says; one of them ("today", over the last columns of a week) made the page wider than the screen. The walk in a real browser looks for all of this on every page and form, for figures cut off in their cells and for a crowded bar, and its colleague who may only read has the largest text on a small screen.

## What was set aside

- **Zooming the page by CSS** (`zoom`): one line, but menus open in the wrong place, the pointer of a chart is off, and the rules for small screens do not notice.
- **Telling people to zoom the browser.** It works today (Ctrl and +), and it stays possible, but whoever needs it most is the last to know it, and it leaves the thin colours as they are.
- **Only a setting, with the old size as the standard.** Most people never open a setting. The size most of them need has to be the one they get.
- **Rewriting every length by hand.** Three hundred lines of styles, and every paused branch in conflict with them.
- **A dark or a high-contrast theme.** Nobody asked for one, and with 7:1 the ordinary one does what it would be for.

## What stays open

- Report files (Word, PowerPoint, Excel) and the public website keep their own sizes.
- The size is kept per browser. Somebody who works on two computers sets it twice. The pages before the sign-in show the standard size, and follow what is set in the browser itself.
