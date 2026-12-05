# Files: the all-sessions pane

Part of [the look map](../looks.md#files).

The all-sessions pane is a program of its own. It reads the shared inbox in the state folder and draws every session's open questions, tasks and findings, grouped by session, with ended sessions folded. Its presses go to each session as press files. It decides nothing about rows: `hooks/others-tab.ts:othersTab` builds them, `hooks/action-plan.ts:rowKeyPlan` orders their buttons, and `hooks/others-presses.ts` reads their presses. `pane/build.ts` bundles `pane/src` and the shared modules it imports into `pane/dist/inbox-pane.js`, which `node` runs, and into `pane/tern/inbox-pane.js`, which the Tern plugin runs. `pane/README.md` says how to run it.

| File | Role |
| --- | --- |
| `pane/src/main.ts` | Pane adapter. The program's start: finds the shared inbox's home with `hooks/all-sessions.ts:sharedHome` and runs the terminal app, or the Tern mode with `--tern`. |
| `pane/src/app.ts` | Pane adapter. `startPane`: follows the shared sessions, builds the screen on each change, key and tick, and hands it to a front end, which draws it in its own controls. |
| `pane/src/inbox.ts` | Pane adapter. The sessions as last read, the presses made here until their result has shown, and Open session's results. Sends presses with `hooks/all-sessions.ts:sendPress`, and copies an ended session's resume command from `hooks/others-open.ts:openSessionElsewhere`. |
| `pane/src/screen.ts` | Pane adapter. The screen as plain data for every front end: groups headed by label and host, rows with their buttons in `rowKeyPlan` order, the selected row's `footerActions`, each session's findings fold and the ended fold, the selection, the reply field, and the empty text. |
| `pane/src/keys.ts` | Pane adapter. What a key does, for every front end: move the selection, pick a button, press a button by its letter or Enter, open and shut the selected fold, edit and send the reply field, and quit. |
| `pane/src/field.ts` | Pane adapter. The reply field's caret and selection editing, by key or by an edit Tern's editor reports. |
| `pane/src/files.ts` | Pane adapter. Node's file calls: writing presses with folders open to their owner only, whether a process runs, following the sessions folder, and copying to the clipboard. |
| `pane/src/terminal.ts` | Pane adapter. The terminal app: the alternate screen, raw keys, drawing only the lines that changed, and drawing again on a resize. |
| `pane/src/paint.ts` | Pane adapter. The screen as lines of ANSI text, cut and wrapped to the terminal's width and scrolled to the selection, in the inbox's tones on a known background, else in the terminal's own colors. |
| `pane/src/input.ts` | Pane adapter. The keys in a read of the terminal: arrows and their modifiers, Ctrl letters, Esc, and a bracketed paste. |
| `pane/src/theme.ts` | Pane adapter. Whether the terminal's background is light or dark, from its answer to OSC 11, else `COLORFGBG`. |
| `pane/src/tern.ts` | Pane adapter. The `--tern` mode: writes each screen as Tern's nodes and Open session's requests as JSON lines, and reads the block's keys, clicks, toggles and edits as JSON lines. |
| `pane/src/tern-view.ts` | Pane adapter. The screen as Tern's view nodes: a card per row with every button, the session heads, the ended sessions in a section that folds, and the reply field as an editor. |
| `pane/tern/host.luau` | Tern plugin. The Inbox block: starts the program on Node with the login shell's PATH, draws its trees, forwards events, says the block is blocked on a question while anything waits, and copies Open session's command when no pane was focused. |
| `pane/tern/window.luau` | Tern plugin. The palette commands Inbox: all sessions and Inbox: set the Node path, and the `inbox:open` link that focuses a session's agent pane. |
