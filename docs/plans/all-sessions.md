# One inbox across sessions

Status: built. Every phase is built: the shared home, owner check, sweep and view; omp publishing, applying presses and sweeping; omp's card, band and Others tab; Claude Code and Codex publishing and applying presses; and the Others tab in the terminal and desktop looks, the Codex tab and the Herdr look. Each session's files are named by its host and id, since two hosts can run sessions with one id. omp's Others tab, card and band were checked live in a terminal with two omp sessions. Not checked live yet: the Claude Code terminal and desktop looks, the Codex tab and app, the Herdr look (the Herdr app was not installed), and omp in Tern.

Today each session has its own inbox. A person who runs five sessions has five inboxes, and sees one at a time. In omp the review card then works much like omp's own ask tool. This plan adds one place where every session's open questions, tasks and findings show together, and where the person can answer them.

It changes the settled tradeoff "One session at a time" in `docs/principles.md`. The person decided it: "an inbox where all questions, tasks, todos for operator, etc go to a common place that can be quickly seen by the operator."

The person chose "Across sessions, every host", and is most interested in omp: it must work in omp in any terminal, and draw natively in Tern, as omp itself does there. So omp is built first, and every other look follows in this same build. None is left for later.

## Change of direction: a pane of its own

Status: built. The terminal app and the Tern block run on the same program in `pane/`; the Tern block was checked in headless Tern only.

Answering another session's items from inside an omp session read as odd to the person: "Global inbox needs to be a persistent pane that's sort of outside of the main omp session." They chose a Tern pane plus a terminal app, starting with Tern; other terminals, such as Rex, may come later.

- **Inside a session, its own items only.** Each session's inbox, in every look, goes back to its own items: omp's card and band leave other sessions out, and the Others tab leaves `/inbox full`, the terminal and desktop looks, the Codex tab and the Herdr look. Every host still publishes its sessions to the shared home and applies the presses found there, so nothing about delivery changes.
- **The all-sessions inbox is a program of its own.** `pane/` holds it. It reads the shared home, draws every running session's open questions, tasks and findings grouped by session, with ended sessions folded, and sends presses as press files, using the shared model in `hooks/others-tab.ts`, `hooks/others-presses.ts` and `hooks/all-sessions.ts`.
- **Two ways to show it.** In any terminal it runs as a text app in a split of its own (`node pane/dist/inbox-pane.js`). In Tern a plugin in `pane/tern/` adds an Inbox block, opened from the command palette as a split, which runs the same program in a mode that sends Tern node trees and reads Tern's events, so the block draws with Tern's own controls, its sans face and its own text editing. Open session there focuses the session's pane when Tern runs it.

## What the person sees in omp (first version, replaced above)

- **The band counts every session.** The line above the prompt counts what waits here and, after it, what waits in other sessions, as "2 questions · 3 in other sessions". In Tern its Answer button opens the card for both.
- **One card for everything.** Ctrl+Alt+I, `/inbox` or Answer opens omp's ask card on this session's open questions, tasks and findings, then every other running session's. Each item from another session carries that session in its header, as "inbox · tern-inbox · Inbox plugin", so the person knows whose agent hears the answer. The card folds every item but the open one, so many sessions still scan at a glance.
- **Answers reach their own session.** An answer to another session's item goes to that session, which applies it and tells its agent, as it would for an answer made there. The notice after the card says where each went, as "Sent to inbox · tern-inbox", and the row there shows the press's own feedback.
- **Ended sessions.** A session whose omp has quit keeps its items for 7 days. The card leaves them out, since no agent is there to hear an answer, and `/inbox full` lists them with Open session, which switches omp to that session.
- **Sessions of other hosts.** Claude Code and Codex sessions show too once those hosts write the shared files (phase 5).

This session's own items come first and show once.

## What the person sees in the other looks

The terminal and desktop looks, the Codex tab and the Herdr look each show the same thing in their own controls (phase 6): a count of what waits in other sessions, and a list of those sessions' open items, grouped by session with its label, whose presses go to the owning session. Where a look already has a band or tab badges, the count goes there. `docs/looks` records each look's form, and `hooks/clients.ts` marks `all-sessions` `full` for every client once its look draws it.

## Data shape

The hosts already publish each session for the Herdr look, and apply presses the look writes, with `publishSession`, `pressDrainer` and the `HerdrEnvelope` and `PressFile` formats in `hooks/herdr.ts`, `hooks/herdr-app.ts` and `hooks/herdr-press-file.ts`. The shared inbox uses the same code and formats, with a home that does not depend on Herdr: the state folder the question history uses, `$XDG_STATE_HOME`, else `~/.local/state`.

- `<state>/inbox/sessions/<id>.json`: the session's envelope, written by the host that runs it, by temporary file and rename, on each save. The envelope gains two optional fields: `pid`, the process that owns the session, and `reopen`, how to open it again (for omp, the session file's path).
- `<state>/inbox/presses/<id>/<press>.json`: a press made in another session. The owner claims each file by renaming it, applies it with the shared reducer, and records the outcome in `lastHerdrPress`, which its next write carries.
- **Running or ended.** A session runs when its `pid` is alive and still publishes it. A host that ends a session leaves its file. A sweep removes files whose owner has ended for over 7 days. It reads each file again just before removing it and keeps one a live process took up again or wrote since, removes only presses as old, and the press folder only once it is empty, so a session resumed mid-sweep keeps its file and its new presses.
- **Who applies a press.** Only the owner: `pressDrainer` asks `owns(id)`, which is true when the file names this host and this process's `pid`.

A shared module, `hooks/all-sessions.ts`, owns the home, the owner check, the sweep, and the view: the other sessions' open items, grouped by session, with each group's label and whether it runs.

## Phases

Each phase lands on its own, with `./scripts/check.sh` green.

1. **Shared home and view.** `hooks/all-sessions.ts` and its tests: the home path, the owner check, the sweep, and the grouped view that leaves out this session and ended ones. The `all-sessions` feature id in `hooks/clients.ts`, and the principle change.
2. **omp publishes and applies.** omp writes its sessions to the shared home on each save, with `pid` and `reopen`, and drains its press folder there, in any terminal. Tests with two omp hosts on one home: one presses, the other applies and delivers.
3. **The card and band.** The card lists other sessions' items after this session's, and sends their answers as press files. The band adds the other-sessions count. Terminal and Tern both, checked live in each with two omp sessions.
4. **Ended sessions and Open session.** `/inbox full` lists ended sessions with Open session, which calls omp's `switchSession`.
5. **Claude Code and Codex publish.** Each writes its sessions to the shared home and drains its presses there, so their items show in omp's card.
6. **The other looks draw it.** The terminal and desktop looks in `hooks/register.tsx`, the Codex tab, and the Herdr look show the count and the grouped list from `hooks/all-sessions-view.ts`, with presses sent by `sendPress`. Each is checked live in its own app where this machine can run it, and the rest is said.

## Risks

- The Claude Code engine types are missing from this checkout, so phase 5's mod part needs an interactive session to type-check and try.
- A press waits for the owner's next drain: at once while its folder watcher runs, else within 10 seconds.
- A session open in Herdr and in the shared home records both look's presses in one `lastHerdrPress`. Each outcome carries its press id, so a look still reads its own.
