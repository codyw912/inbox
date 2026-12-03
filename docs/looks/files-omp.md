# Files: omp

Part of [the look map](../looks.md#files).

| File | Role |
| --- | --- |
| `omp/src/host.ts` | omp host. The only file that imports omp's packages. It binds the calls that need omp's types into a `HostContext`, and wires omp's events to the handlers in the `host-*.ts` files. It also registers the `record` and `close` tools and the `/inbox` command, and shows the band and the panel. |
| `omp/src/host-context.ts` | omp host. `HostContext`, what `createInbox` holds for the handler files, and `OmpContext`, the part of omp's context they read. |
| `omp/src/host-sessions.ts` | omp host. The session calls the handler files share: saving a change, omp's `SessionHost` and update host, catching up over the branch, and the PR and Herdr checks when due. Each save of the shown session also publishes it to the shared inbox (`shareSession`). |
| `omp/src/host-presses.ts` | omp host. `ompPresses`: watches the shown session's press folders and applies each press there: in a Herdr app terminal those the Herdr look writes, and in the shared inbox those other sessions write. Also `herdrLog`, the log of why a Herdr report or press failed, and `privateFiles`, the shared inbox's file calls, whose folders and files only their owner can open. |
| `omp/src/host-shared.ts` | omp host. The shared inbox this omp publishes to (`sharedInbox`): its home, this process, and whether another process runs, and the sweep of ended sessions at the start (`sweptShared`). |
| `omp/src/host-others.ts` | omp host. Follows the other sessions in the shared inbox, by a watcher on its sessions folder and a 10 second read: `sharedReview` for review, which writes the presses that answer their items, and `othersPanel` for the panel's Others tab, which keeps the presses made there and Open session's results in memory, settles them on each read, and sends each press to its session. |
| `omp/src/host-herdr-ask.ts` | omp host. `ompHerdrAsk` keeps the question before omp installs the inbox's Herdr mod: it asks after a start that found no answer, checks every `PRESS_POLL_MS` whether another session answered, runs an Install or Don't install press, and shows the question again for `/inbox herdr`. |
| `omp/src/host-turns.ts` | omp host. The handlers for omp's session and turn events: a session's start and shutdown, a prompt's arrival, the reply, and the turn's end. |
| `omp/src/host-activity.ts` | omp host. The handlers for the main agent's activity: subagent frames, tool calls, and bash calls that wait on Herdr delegates. |
| `omp/src/host-panel.ts` | omp host. The `Inbox` calls the panel makes on the host, and the live source the panel draws from. |
| `omp/src/host-views.ts` | omp host. Runs review in omp's ask card, and draws the band in Tern and the `/inbox full` panel as pi-tui nodes, with the pi-tui calls `host.ts` passes in. In Tern it maps the panel's description from `panel-native.ts` to Tern's own nodes (tabs, cards, buttons, sections, keycaps), each click reaching the target `handleClick` reads, and draws the tabs that still paint as text nodes a click reaches. It imports no omp package. |
| `omp/src/panel-spans.ts` | omp host. The panel's style in Tern, which draws tones as Tern's tones and marks the spans a click reaches, and the reader that turns its lines into Tern spans. It imports no omp package. |
| `omp/src/omp-messages.ts` | omp host. Reads omp's messages and session branch: a message's text, why a turn stopped, the conversation as turns, and the line under a `record` or `close` call. |
| `omp/src/tool-calls.ts` | omp host. What an omp tool call and its result say: the call's activity line, an `ask` call's questions from either input shape, and how an `ask` dialog ended. It imports no omp package. |
| `omp/src/ask-form.ts` | omp host. Reads the questions and options of the HTML form omp's `ask` tool takes from 18.18.3 on, following omp's own form parser, which `omp/tests/ask-form.spec.ts` compares it with. It imports no omp package. |
| `omp/src/ask-form-dom.ts` | omp host. Reads form HTML into elements, closing tags as omp's HTML reader does. It imports no omp package. |
| `omp/src/ask-form-entities.ts` | omp host. Decodes the named entities and numeric references omp's HTML reader decodes. It imports no omp package. |
| `omp/src/state.ts` | omp host. One JSON file per session under omp's agent folder, with a lock held in the process. `OmpState` extends the shared `Session`. |
| `omp/src/question-history.ts` | omp host. The question history's file calls through `node:fs`, and the sessions omp keeps, which seed its first history files. `createInbox` turns the history on from `HostDeps.questionHistory`. |
| `omp/src/commands.ts` | omp host. Opens links and paths for omp's `SessionHost`. |
| `omp/src/theme.ts` | omp host. Maps the panel's styles onto omp's theme. |
| `omp/src/texts.ts` | omp host. The `OMP` host names the shared guidance uses. |
| `omp/src/panel.ts` | omp adapter. The panel's ui state, the screen it draws, and the calls the controller makes: `render`, `drawPanel`, the band, and whether the view animates. It and the `panel-*.ts` files import no omp package. |
| `omp/src/panel-lines.ts` | omp adapter. The `Line` and `Entry` types, and the lines for rows, buttons and Closed groups. |
| `omp/src/panel-entries.ts` | omp adapter. Each tab's entries: the Asks and Finds groups, the stop line, the PRs tab, the Status page and Help. |
| `omp/src/panel-keys.ts` | omp adapter. Selection, button focus and `handleKey`, which maps each key to a ui change or a press. |
| `omp/src/panel-text.ts` | omp adapter. Measures, cuts and wraps text that holds ANSI styles. |
| `omp/src/panel-ask-tree.ts` | omp adapter. An open row's context, option lines and Holds up line as ├─, └─ and │ lines. |
| `omp/src/panel-draw.ts` | omp adapter. Draws a line with its marks and buttons, and a banner in its box. |
| `omp/src/panel-page.ts` | omp adapter. Draws the Status page's rows: the tree, stall words, rules and buttons. |
| `omp/src/panel-goal.ts` | omp adapter. Draws the Status page's goal section: its heading, the goal or the line that says none is set, its buttons, its text field, the Now line and the milestones. |
| `omp/src/panel-tabs.ts` | omp adapter. The tab bar, the footer, scrolling, and the tab the panel moves to as rows arrive. |
| `omp/src/panel-others.ts` | omp adapter. The Others tab's entries: each other session's group, headed by its label and host, its rows drawn as Asks and Finds rows with their plan's buttons, the ended sessions' fold, shut at first, with Open session (`o`) on their rows, and the empty state. `isListedTab`, the tabs whose rows the selection moves between. Open session on an omp session closes the panel, then `host-panel.ts` switches omp to it with the command context's `switchSession`. When omp refuses the switch, the panel opens again on that row, which says why. |
| `omp/src/panel-native.ts` | omp adapter. `describePanel`, the panel as plain node descriptions for Tern: the tabs with their counts and click targets, Close, the notices, the body and the footer's keys, and the Status subjects that count as seen, given the panel's width and the terminal's rows. It imports no omp package, so tests assert it as data. |
| `omp/src/panel-native-rows.ts` | omp adapter. `blocksOf`, a tab's or Help's entries as native blocks: headings, notes, notices, Help's keys and marks, rows with their head, lines, buttons in the plan's order, reply field, status and Undo, and the Closed and ended folds holding their rows. |
| `omp/src/panel-native-page.ts` | omp adapter. `pageBlocksOf`, the Status page as native blocks: the goal's card with its buttons, offer or field, each milestone and Status row a card nested by its depth with its plan's buttons and Tern's fold chevrons, Later and Other work as headings, and other work's counts as a line. Counts as seen only the subjects whose cards fit in the first screenful, estimated from each block's wrapped lines. |
| `omp/src/field-keys.ts` | omp adapter. `fieldKey`, every key on the open reply or goal field in Tern, which the panel edits since Tern's editor only shows it: arrows, Home and End move the caret, Shift selects, and typing, Backspace and Delete edit at the caret or replace the selection. |
| `omp/src/controller.ts` | omp adapter. The open panel: the cached screen, the person's ui state, the work a key starts, and the redraw timer. |
| `omp/src/demo.ts` | omp host. Turns the shared demo data into a panel source for `/inbox demo`. |
| `omp/build.ts` | omp host. Bundles `omp/src/host.ts` and the shared modules into `omp/dist/host.js`. `--check` fails when the bundle is stale. |
| `omp/dist/host.js` | omp host. The committed bundle, which `omp/package.json` lists under `omp.extensions`. |
| `omp/package.json` | omp host. The plugin's version, `omp.extensions`, and the build, check, test and type scripts. |
| `.omp-plugin/marketplace.json` | omp host. The omp marketplace, which points at `omp/`. omp reads it before `.claude-plugin/marketplace.json`, which Claude Code reads. |
| `omp/src/decision-session.ts` | The open questions, tasks and findings of the current session and of the other running sessions, and `answer`, which sends the replies to questions as one message, runs the presses on tasks and findings, and sends the presses for other sessions' items. |
| `omp/src/decision-view.ts` | Turns the open items, this session's then other sessions', into omp's ask card questions and the band's summary line, and the card's answers into replies and presses. It imports no omp package. |
| `omp/src/decision-replies.ts` | Projects open questions and commits the reviewed replies as one delivery. |
