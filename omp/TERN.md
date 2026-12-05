# Using the inbox in omp

When something waits on you, a line above the prompt says what, as "Asks 2 · Finds 1". When nothing waits, there is no line. Press **Ctrl+Alt+I** (**Control+Option+I** on macOS), or type `/inbox`, to open the inbox. It opens on the first tab with something waiting, in the order Asks, Finds, PRs, and on Status when nothing waits. In Tern the line has an **Open** button that does the same.

Answer with the inbox's buttons and keys. If it opened with questions or tasks waiting, it closes by itself once you answer the last one, after the answer's result shows. It stays open if you switched tabs or opened a reply field. **Esc** closes it at any time.

The line also shows when something is wrong: "May be out of date" when the inbox could not update, and under it why the agent stopped, with the fix.

Use `/inbox` if your terminal reserves the shortcut. In a configured Herdr app terminal, both open the Herdr panel beside the terminal, and the inbox here only when Herdr cannot split.

In Tern, the inbox draws as Tern's own controls: a tab bar with each tab's count, a Close button, rows as cards, buttons as Tern buttons with their keys, the closed groups as sections that fold, and the keys in the footer as keycaps. Click a tab to show it, a row to select it, a closed group to open it, a button to press it, or Undo on a settled row to undo it. A settled row's label stays on its line, and a long title is cut to make room. A PR's threads and checks sit indented under it. The PRs tab, Help and the Status page draw the same way: on Status the goal, each milestone and each piece of work is a card, nested under what it serves. Click one to select it, click a fold to open or shut it, and click a button to press it. A reply or a goal shows in Tern's own editor field. Type as usual: arrows, Home and End move the caret, Shift selects, and Backspace, Delete and paste edit at the caret. Enter sends it and Esc cancels, as before. The line above the prompt draws as native text.

From this checkout, try the bundled extension in either terminal:

```sh
omp --no-extensions -e "$PWD/omp/dist/host.js"
```

For ongoing use, disable the upstream Inbox extension and run `omp plugin link "$PWD/omp"`. A fresh omp session loads the linked copy. This fork uses the same per-session ledger as [petekp/inbox](https://github.com/petekp/inbox).
