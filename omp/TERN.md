# Answering inbox items in omp

A question appears as a line above the prompt. Keep typing, or press **Ctrl+Alt+I** (**Control+Option+I** on macOS), or `/inbox`, to answer. In Tern the line also has an **Answer** button. The line also counts what waits in your other running sessions, as "2 questions · 3 in other sessions", and shows when only they have something.

Answering opens omp's own question card, the one omp's `ask` tool uses, with every open question, then the open tasks and findings, then those of each other running session. The open item shows why it was asked, each choice with its note, and the recommended choice with its reason. An item from another session names that session first in its header, as "inbox · tern-inbox · Inbox plugin", so you know whose agent hears the answer. The others fold to one line with their choices. A task or finding offers **Not now** first, then the actions the panel offers for it, so pressing Enter through the card never runs one by accident. A typed answer replies to it.

The card takes omp's usual keys: **↑** / **↓** to move, **Enter** to pick and go on, **Tab** to switch items, **Other…** to type an answer, and `n` to add a note. Once you answer the last item, or press **Submit**, the card closes and the prompt is back. The replies to questions go to the agent as one message, and the actions run. An answer to another session's item goes to that session, which applies it and tells its agent, and the notice after the card says where, as "Sent to inbox · tern-inbox". **Esc** hands the keys back to the prompt and leaves the card, as it does for omp's own questions; sending a message then skips the card.

Use `/inbox` if your terminal reserves the shortcut. In a configured Herdr app terminal, `/inbox` opens the Herdr panel and the shortcut opens the card. Use `/inbox full` for Status, Asks, Finds and PR actions, or `/inbox demo` for the sample panel.

With the shared inbox on, `/inbox full` adds an **Others** tab (`5`), which counts and lists every other session's open questions, tasks and findings under each session's name and host, with the same buttons as Asks and Finds. A press there reads "Sending…" until that session applies it. Ended sessions fold at the bottom, shut at first; their rows offer Dismiss and **Open session** (`o`), which closes the panel and switches omp to that session.

In Tern, `/inbox full` draws as Tern's own controls: a tab bar with each tab's count, a Close button, rows as cards, buttons as Tern buttons with their keys, the closed groups as sections that fold, and the keys in the footer as keycaps. Click a tab to show it, a row to select it, a closed group to open it, a button to press it, or Undo on a settled row to undo it. A settled row's label stays on its line, and a long title is cut to make room. A PR's threads and checks sit indented under it. The PRs tab, Help and the Status page draw the same way: on Status the goal, each milestone and each piece of work is a card, nested under what it serves. Click one to select it, click a fold to open or shut it, and click a button to press it. A reply or a goal shows in Tern's own editor field. Type as usual: arrows, Home and End move the caret, Shift selects, and Backspace, Delete and paste edit at the caret. Enter sends it and Esc cancels, as before. The band draws as native text.

A choice closes the question, and a note on it goes to the agent with it. A typed answer keeps the question open for more discussion, and a note goes with it too. A busy agent receives the replies as one follow-up. If the agent changes a question while the card is open, that batch is not sent and the card says why.

From this checkout, try the bundled extension in either terminal:

```sh
omp --no-extensions -e "$PWD/omp/dist/host.js"
```

For ongoing use, disable the upstream Inbox extension and run `omp plugin link "$PWD/omp"`. A fresh omp session loads the linked copy. This fork uses the same per-session ledger as [petekp/inbox](https://github.com/petekp/inbox).
