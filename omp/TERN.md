# Answering inbox items in omp

A question appears as a single line above the prompt. Keep typing, switch splits, or press **Ctrl+Alt+I** (**Control+Option+I** on macOS) to answer in place. The transcript stays visible. Leaving review brings back your unfinished prompt. The review is drawn as pi-tui nodes, which Tern draws natively and other terminals paint as rows.

Review shows the questions first, then the open tasks, then the open findings. A question lists every choice with its note, and the recommended choice carries the reason. A task or finding lists the actions the panel offers for it.

| Key | Action |
| --- | --- |
| `j` / `k` or **↓** / **↑** | Next / previous choice, or action |
| `l` / `h`, **→** / **←** or **Tab** / **Shift+Tab** | Next / previous item |
| **Space** | Stage the selected choice, or press the selected action |
| `1`–`9` | Stage a numbered choice immediately. ★ marks the recommendation, ✓ your selection |
| `i` | Write a reply in the composer, below the question. **Enter** starts a new line, **Esc** keeps the reply, **Ctrl+G** cancels. A reply to a task or finding is sent when you keep it |
| `v` | Read the full text. Scroll with `j` / `k` and press `v` to return |
| `x` | Clear the current staged reply |
| **Enter** | Send the current staged reply, or press the selected action |
| `s` or **Shift+Enter** | Send every staged reply together in question order |
| `q` or **Esc** | Return to the prompt |
| `?` | Show the key guide |

Use `/inbox` if your terminal reserves the shortcut. Use `s` for a batch if your terminal sends the same keycode for Enter and Shift+Enter. In a configured Herdr app terminal, `/inbox` opens the Herdr panel and the shortcut opens composer review. Use `/inbox full` for Status, Asks, Finds and PR actions, or `/inbox demo` for the sample panel.

In Tern, review, the band and `/inbox full` draw as native text in Tern's own colors. Click a choice or action in review to stage or press it. In `/inbox full`, click a tab to show it, a row's title to select it, a closed group to open it, or a button to press it. The Status page's buttons take keys only.

Choices close the question on submission. A written reply keeps it available for further discussion. A busy agent receives a batch as one follow-up. Staged replies survive leaving and re-entering review in the active session. Switching sessions or restarting omp clears unsent drafts. If the agent revises or closes a question, its old answer is discarded. An action on a task or finding runs at once, as it does in the panel.

From this checkout, try the bundled extension in either terminal:

```sh
omp --no-extensions -e "$PWD/omp/dist/host.js"
```

For ongoing use, disable the upstream Inbox extension and run `omp plugin link "$PWD/omp"`. A fresh omp session loads the linked copy. This fork uses the same per-session ledger as [petekp/inbox](https://github.com/petekp/inbox).
