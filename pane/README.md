# The all-sessions inbox

A program of its own that shows what every running agent session is waiting on: the open questions, tasks and findings of each omp, Claude Code and Codex session, grouped by session. You answer them here, and each answer goes to the session it belongs to.

It reads the shared inbox that every host writes to the state folder: `$XDG_STATE_HOME/inbox`, else `~/.local/state/inbox`. A session shows while its host runs it: its questions and tasks first, then its findings in a fold that starts shut, since they can wait. A session whose host has ended stays for 7 days in a folded "Ended sessions" list, where you can only dismiss its items or copy the command that resumes it.

## Run it

In any terminal, in a split of its own:

```sh
node pane/dist/inbox-pane.js
```

It needs Node 22 or later and nothing else. The bundle is committed, so a checkout runs it with no build.

## Keys

| Key | What it does |
| --- | --- |
| `j` `k`, `↑` `↓` | Move between items, and to the folds: each session's findings, and "Ended sessions" |
| `←` `→`, `h` `l` | Pick a button on the selected item (`h` and `l` press an answer instead when one has that letter) |
| A button's letter | Press that button, as `a` for the first answer |
| `Enter` | Press the picked button, or open or shut the selected fold |
| `t` | Reply: opens a field under the item. `Enter` sends it, `Esc` closes it |
| `o` | Open session on an ended session's item: copies the command that resumes it |
| `q`, `Ctrl+C` | Quit |

An item reads "Sending…" as soon as you press, then the session's own result, such as "✓ Yes", once its host applies the press. A host applies a press at once while it is idle, else within 10 seconds.

The colors follow your terminal's background: the program asks the terminal for it, and falls back to `COLORFGBG`, then to the terminal's own colors.

## In Tern

The plugin in `pane/tern/` shows the same inbox as a Tern block. Install it once from a checkout:

```sh
tern plugin install pane/tern
```

Then run **Inbox: all sessions** from the palette: the block opens in a split on the right. Its buttons press with a click or with the same keys as above. Reply opens a text field under the item: click in it to place the caret, Shift with an arrow selects, and Enter or Send sends.

- The block runs `pane/tern/inbox-pane.js` on Node 22 or later, found on your login shell's PATH. When Node is elsewhere, run **Inbox: set the Node path** and enter where it is. When Node is missing, the block says so.
- While anything waits on you, the block's tab and Tern's inbox show it as waiting on a question.
- Open session focuses the session's agent pane when Tern runs one for it: one whose command names the session, else the only agent running in its folder. Otherwise it copies the command that resumes the session.
- A selection made by dragging the mouse shows, but typing doesn't replace it: Tern reports only where a click puts the caret. Select with Shift and an arrow to replace text.

## Build and check

```sh
bun install --cwd pane --frozen-lockfile --ignore-scripts
npm --prefix pane run build    # writes pane/dist/inbox-pane.js
npm --prefix pane run check    # fails when the bundle does not match the sources
npm --prefix pane run types
bun test --cwd pane tests
```

`docs/looks/files-pane.md` lists what each source file does.
