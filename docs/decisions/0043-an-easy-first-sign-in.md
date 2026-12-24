# 0043: An easy first sign-in that stays safe

- **Status:** Accepted for the prototype. Asked for by the owner.
- **Date:** 2026-12-24
- **Deciders:** the owner (what it has to do), the build (how, under the owner's standing instruction of 2026-11-18)

## Context

The private portal (decision 0041) opened with a key of 43 characters and the six digits of an authenticator app. A colleague got an address and a code of 43 characters to type or paste. Pairing the authenticator meant typing 32 letters and digits into a phone within five minutes. The owner, 2026-12-24:

> I also want to be able to login easily the first time to set things all up without using the "owner password" i want this to be accessible for people but still secure if that makes sense

And: the password they use already should be enough to get things running. The "owner password" is the key of 43 characters. The password they use already is the one they made up for the Lab, the older part of the private area.

What the portal protects is a book with the whole portfolio in it. No password is enough for that by itself: passwords are guessed, used in two places and asked for by false pages.

## Options considered

1. **The password alone, always.** Nothing could be easier, and everything would hang on a few letters. Set aside.
2. **The password to start with, and the authenticator from then on** (chosen). On an empty portal there is nothing to protect yet, so the first sign-in may be as easy as the owner wants. The first thing it does is to pair the phone.
3. **Passkeys at once (a fingerprint, a face, the PIN of the computer).** The easiest way to come back and the safest, but the first sign-in still has to begin with something. It follows as the next part and changes nothing below.
4. **A link by mail, or the firm's own single sign-on.** The portal sends no mail, and the firm's directory waits for its administrator (decision 0041). Set aside for now.

## Decision

1. **Every sign-in takes two things:** what the person knows or was sent, and six digits from their phone. That does not change. No sign-in without the six digits opens a session.
2. **The owner's own password takes the place of the long key as the first thing.** Which one counts, in this order: the one in the settings of the site (the Worker secret `PE_OWNER_PASSWORD`), alone, while it is there; the one the portal keeps for itself; and as long as it keeps none, the one of the Lab. The right one is kept for the portal at once and without an end, so what happens in the Lab later changes nothing here.
3. **The password sets up an authenticator only on a portal nobody has come into yet:** no other person, no paired authenticator, no name of a firm, nothing saved. Where any of that exists and the owner has no authenticator, the page asks for the full key. So whoever learns the password cannot replace a lost phone with their own.
4. **The code to scan is drawn by the page itself.** The key never goes to another service, and stands under the code for a phone that cannot scan it, with a link for a page opened on the phone. Setting up lasts 15 minutes instead of five, because some have to install the app first, and while it lasts a mistyped code makes nobody wait: the key is on the page, so there is nothing to guess.
5. **An invitation is a link.** The code stands behind its `#`, which a browser sends to no server and which the page takes out of the address bar at once. The portal writes the message to send, with three steps.
6. **Guesses at the password are counted,** as they should be with any password: five wrong ones from one address pause that address for 15 minutes, ten for two hours, then every five for a day. After 100 in a day from everybody together, nobody's password is looked at until the day is over. The pause is said before a password is looked at, so it never tells that one was right. Kept is a digest of the address, for a week, never the address.
7. **A stranger does not keep the owner out.** The full key and the links of colleagues are never paused by wrong passwords. Sign-ins begun with a password are kept apart from those begun with the key, and so are the six digits entered after each. Of an IPv6 address the first 48 bits count as one place, because one ordinary line has hundreds of the smaller networks. Who knows the password and begins again and again without the digits is stopped at twenty sign-ins from one place, so the owner's own are not pushed out.
8. **The Lab stays as it is.** Its key, its sessions and its week do not open the portal. It is only asked whether a password is the owner's, which counts nothing and opens nothing there, and only while the portal has never kept a password itself: after the owner changes the full key, or does without a password, the one of the Lab opens nothing here. When the Lab does not answer, the page says so and the try is not counted.

## Consequences (security, cost, operations, migration)

- **Accepted risk: the empty portal.** Until the owner has set it up, whoever guesses the password could do so first. There is nothing in it then, and the owner notices, because the page asks for six digits they never had. The README says how to take it back. Books and files they saved stay behind it; should that ever happen, the way to an empty portal is another name for the store in `team/routes.mjs`, published like any other change. A setting for it was set aside: entered wrongly, it would show the owner an empty portal in place of their own. The risk ends with the first sign-in.
- **Accepted risk: the limit for everybody.** Somebody with many addresses can use up the 100 wrong passwords of a day, and the owner then needs the full key. The next part gives places the portal knows a count of their own.
- **Accepted risk: the Lab's door.** It has a count of its own, so a stranger has a few guesses there beside those at the portal: about 15 on the first day and five a day after that.
- **Accepted risk: a password that got out.** Whoever has it still needs the six digits: at most five tries in a row, then pauses of five minutes that double up to a day.
- Two tables more in the private store (`tries`, `begun`), both made with `CREATE TABLE IF NOT EXISTS`; no table that is there changes. The password stands where the short code of the store stood, in the same shape. One that was set for a week before this and has not run out still counts.
- No role, no permission and no paid service. Cloudflare's settings hold one secret more, if the owner wants it.
- **The settings of the site come first.** While `PE_OWNER_PASSWORD` is set, the team book refuses to change the password and says where it stands: a change there would be answered with yes and count for nothing.
- **Changing the password takes the full key,** also from somebody who is signed in: a phone or a laptop left open must not be enough to change how the owner comes in.
- **Going back to the version before** keeps sessions, the password and the full key. Links already sent open nothing there; the code, the last 43 signs of the link, still does.
- The words "PE access code", "PE owner code" and "short code" are gone from the pages: there is a password, an access code and a full key.

## SEC IDs affected

SEC-4.5 (tokens and sessions: the session itself is unchanged), SEC-10.2 (what is typed is bounded and checked), SEC-11.4 (no address, password, code or key in a log). SEC-5.3 as before: who is not signed in is told the same whatever was wrong.

## Verification (what was checked, docs/versions consulted)

- Two AI agents that had no part in the build reviewed it before the release, one as a stranger on the internet and one as the owner and their colleagues on a bad day. They made 20 findings. The three they called musts are fixed and so are most of the others, with tests that failed first wherever Node can show it; the button pressed twice and the half link are walked in a browser. What was left stands under the accepted risks. No person has reviewed it.
- `ChatGPT/hosting/first-time.test.mjs`: the first sign-in, the second one, guesses, an occupied portal, the settings of the site, a stranger who knows the password, the link and the code to scan.
- The code to scan is read back in the tests by a reader written apart from the maker. Every length it can hold (1 to 180 bytes) was also read by jsqr 1.4.0, and compared square by square with qrcode-generator 1.4.4 where the two choose the same mask.
- `apps/site/scripts/check-private-app.mjs` walks it in Chromium, Safari's engine and Firefox: the owner comes with the password of the Lab, a colleague with the link of their invitation.
- The address in the code follows Google's page "Key Uri Format" (read 2026-12-24): spaces as `%20`, a colon between the issuer and the name, and the defaults of SHA-1, six digits and 30 seconds. Microsoft's page "How to add your accounts to Microsoft Authenticator" (read the same day) names **Other account** and scanning the code.
