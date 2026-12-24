# Managers and clients as people

Read `common.md`, `wave2.md`, `wave3.md` and `later.md` first. **Worktree `/home/user/pb-ppl`, branch `pb/86-people`.** Yours: migration **0078**, golden fixture **66** for the rules of `docs/08` section 16 (written on `pb/79-front-office-a1`, commit 895a1da: bring that section in), decision text **D40**. Study: work 7 to 10, 25, 26, 29, 31 to 35. Front office design: 0040 D13 (the library, without drafting by a model), D15 to D21, D23, D29. `papers.md` adds notes of calls and meetings, `work.md` tasks and the team schedule: both are joined before you start.

**Built since (2026-12-24, decision 0041 D40, migration 0102):** the records of point 9 that the team's own assistant can collect from its mail and files. Of each client and prospect: who here looks after it, how it decides, its people, meetings, requests, the reports it gets, special terms, interest and dates; the answers of point 8 without the search by version or the Word file; and the page of what is due. The names of people stand in `rel.client_person`, apart from `rel.contact`. What follows stays to be built.

1. **Who looks after whom.** Coverage of a sponsor: primary, secondary, delegate during a leave, from and to (D21), with the tier's number of days between contacts (config) and a list of who has not been spoken to for longer. The same for a client.
2. **How close we are.** From the notes on record: how recent and how often, for each contact and sponsor, by rules 16.1 to 16.3; what needs both sides of a mail exchange is "not calculable" while no mail is connected, and says so. Never a score without its parts.
3. **Contacts** belong to a sponsor, a client or another firm; mail address optional, a likely double asked about; who left and who came after.
4. **Meetings of the year** (annual meetings, investor days, advisory meetings): date, city, how, who goes, travel by (D23), in the calendar.
5. **Reviews of a manager.** A yearly set of questions for each manager we are invested with (from `config/diligence_templates.json`), with an owner and a due date, and a manager's own watch entry (why, who, look again on).
6. **Scorecards.** Criteria and weights in config; one sheet for each person and deal or fund, never overwritten; the weighted total and how far people are apart.
7. **Questionnaires we send.** A set of questions as a workbook, one request for each fund with a due date; the returned workbook is read by the number of the question, approved, and set beside the other managers' answers and last year's.
8. **Questions we are asked.** The library of D13: question, answer, version, author, approver, look again on; search by words; chosen answers as a Word file; what a client asked and when it was answered.
9. **A client's page complete**: people, commitments, returns, limits, reports sent, requests, rights, notes, in the order somebody preparing for a call needs them.

Names of people are personal data (`docs/05`): the classes, who reads them and how long they stay follow what `rel.contact` does; a note or a score never leaves the walls of its sponsor.

**Tests that matter most:** two coverages on one day refused; the rules of section 16 with their worked examples here and in Python; a questionnaire returned with a question inserted in the middle; investor relations sees the notes, requests and contacts of its own clients only.
