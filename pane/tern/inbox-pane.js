#!/usr/bin/env node
// Built by pane/build.ts with Bun 1.4.4 from pane/src and hooks/. Do not edit.

// ../hooks/press-labels.ts
function actionId(p) {
  return p.action === "step" ? `step-${p.step}` : p.action;
}
function capitalized(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
var ISSUE_LABEL = "File issue";
var SEND_EDITS_LABEL = "Send edits";

// ../hooks/tabs.ts
var TAB_NAMES = [
  { id: "overview", label: "Status", symbol: "\uD83E\uDDED" },
  { id: "needsYou", label: "Asks", symbol: "\uD83D\uDE4B" },
  { id: "findings", label: "Finds", symbol: "\uD83D\uDD0D" },
  { id: "prs", label: "PRs", symbol: "\uD83D\uDD00" }
];
var numbered = (tabs) => tabs.map((t, n) => ({ ...t, hotkey: String(n + 1) }));
var SHOWN_TABS = numbered(TAB_NAMES);
function isListedTab(tab) {
  return tab === "needsYou" || tab === "findings";
}
function isRowTab(tab) {
  return tab !== "overview";
}
var ROW_TABS = TAB_NAMES.filter((t) => isRowTab(t.id));
var LISTED_TABS = TAB_NAMES.filter((t) => isListedTab(t.id));

// ../hooks/status-limits.ts
var OPEN_SUBJECTS = 6;
var NAME_KEPT = 20;
var TEXT_KEPT = 12;
var DESCRIPTION_KEPT = 14;
var GOAL_LEFT_MS = 30 * 60000;
var REMOVED_KEPT = 10;
var IDLE_AFTER_MS = 24 * 60 * 60000;
var CHILD_KEPT_MS = 24 * 60 * 60000;
var STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "for",
  "to",
  "in",
  "on",
  "and",
  "or",
  "is",
  "it",
  "its",
  "now",
  "be",
  "by",
  "at",
  "with"
]);
var EMPTY_SESSION_STATUS = {
  head: null,
  subjects: [],
  children: [],
  askSubjects: {},
  nextId: 1,
  nextChildId: 1,
  lastLookAt: null,
  missedInLastLook: {},
  look: null,
  lastCallReadAt: null,
  goal: null,
  removedGoals: [],
  goalRemoved: null,
  milestones: [],
  nextMilestoneId: 1,
  serves: {},
  goalRefused: null,
  suggestedGoal: null
};
var OPEN_STATUSES = ["working", "queued", "waits-on-other"];
var STATUSES = [...OPEN_STATUSES, "done", "dropped"];
function clipWords(text, limit) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length <= limit ? words.join(" ") : `${words.slice(0, limit).join(" ")}…`;
}
function words(text) {
  const matches = text.toLowerCase().match(/[\p{L}\p{N}#.]+/gu) ?? [];
  return new Set(matches.map((w) => w.replace(/^\.+|\.+$/g, "")).filter((w) => w !== "" && !STOP_WORDS.has(w)));
}
var NUMBER_KINDS = new Set(["pr", "prs", "pull", "request", "issue", "issues", "ticket", "gh"]);
var VERSION = /^v?\d+(\.\d+)+$/;
function namesOtherVersion(name, other) {
  const versions = (text) => [...words(text)].filter((w) => VERSION.test(w)).map((w) => w.replace(/^v/, "").replace(/(\.0)+$/, ""));
  const mine = versions(name);
  const theirs = new Set(versions(other));
  return mine.length > 0 && theirs.size > 0 && !mine.some((v) => theirs.has(v));
}
function nameKey(name) {
  return [...words(name)].sort().join(" ");
}
var SUFFIXES = ["ing", "ed", "es", "s"];
function stem(word) {
  if (/\d/.test(word))
    return word;
  const suffix = SUFFIXES.find((s) => word.endsWith(s) && word.length - s.length >= 3) ?? "";
  const cut = word.slice(0, word.length - suffix.length);
  const base = cut.length > 3 && cut.endsWith("e") ? cut.slice(0, -1) : cut;
  return base.replace(/([b-df-hj-np-tv-z])\1$/, "$1");
}
function stems(text) {
  return new Set([...words(text)].map(stem));
}
function isOpen(s) {
  return s.status !== "done" && s.status !== "dropped";
}

// ../hooks/text.ts
function clipLabel(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
var segmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
var LEADING_JAMO = String.raw`[\u1100-\u115F\uA960-\uA97C]`;
var VOWEL_JAMO = String.raw`[\u1160-\u11A7\uD7B0-\uD7C6]`;
var TRAILING_JAMO = String.raw`[\u11A8-\u11FF\uD7CB-\uD7FB]`;
var SYLLABLE = String.raw`[\uAC00-\uD7A3]`;
var OPEN_SYLLABLE = `[${Array.from({ length: 19 * 21 }, (_, i) => String.fromCharCode(44032 + i * 28)).join("")}]`;
var HANGUL = `(?:${LEADING_JAMO}*(?:${VOWEL_JAMO}+|${OPEN_SYLLABLE}${VOWEL_JAMO}*|${SYLLABLE})${TRAILING_JAMO}*|${LEADING_JAMO}+|${TRAILING_JAMO}+)`;
var FLAG = String.raw`[\u{1F1E6}-\u{1F1FF}]{2}`;
var EXTEND = String.raw`\p{M}\p{Emoji_Modifier}\u{E0020}-\u{E007F}‌ﾞﾟำຳ`;
var GRAPHEME = new RegExp(String.raw`[${EXTEND}\u200D]+|(?:${FLAG}|${HANGUL}|[^${EXTEND}\u200D])(?:[${EXTEND}]|\u200D[^${EXTEND}\u200D]?)*`, "gu");
function duration(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60)
    return `${min}m`;
  const h = Math.round(min / 60);
  if (h < 48)
    return `${h}h`;
  return `${Math.round(h / 24)}d`;
}
function ago(ms) {
  return Math.round(ms / 60000) < 1 ? "just now" : `${duration(ms)} ago`;
}
function clockTime(ms) {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

// ../hooks/status-children.ts
function isChildRunning(c, now) {
  return c.startedAt <= now && (c.endedAt === null || c.endedAt > now);
}
function isFinishedAfter(c, at) {
  return c.delegateState === "finished" && c.endedAt !== null && (at === null || c.endedAt > at);
}
function isChildSettled(c, now, lastLookAt) {
  return c.delegateState === "finished" && c.endedAt !== null && lastLookAt !== null && c.endedAt <= lastLookAt && now - c.endedAt < CHILD_KEPT_MS;
}
function isChildShown(c, now, lastLookAt) {
  return isChildRunning(c, now) || isFinishedAfter(c, lastLookAt);
}
function subjectSeenAt(o, id) {
  return id in o.missedInLastLook ? o.missedInLastLook[id] ?? null : o.lastLookAt;
}
function isSubjectSeen(o, s) {
  const seenAt = subjectSeenAt(o, s.id);
  return seenAt !== null && s.changedAt <= seenAt;
}

// ../hooks/children.ts
var ENDED = new Set(["completed", "failed", "killed", "stopped"]);

// ../hooks/gh.ts
var GH_TIMEOUT_MS = 20000;

// ../hooks/hc-terminals.ts
var HC_BLOCKED = new Set(["blocked", "error"]);

// ../hooks/ask-match.ts
function words2(text) {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
function recommendedOption(options, rec) {
  if (!rec)
    return null;
  const named = new Set(words2(rec));
  let best = null;
  for (const option of options) {
    const w = words2(option);
    if (w.length > words2(best ?? "").length && w.every((x) => named.has(x)))
      best = option;
  }
  const label = (text) => text.match(/^\s*\(?([a-z]|\d{1,2})\s*[:.)]/i)?.[1]?.toLowerCase();
  const byLabel = /^\s*(?:option\s+)?([a-z]|\d{1,2})\s*[.!]?\s*$/i.exec(rec)?.[1]?.toLowerCase();
  return best ?? (byLabel ? options.find((o) => label(o) === byLabel) ?? null : null);
}
var FILLER = new Set([
  "the",
  "and",
  "for",
  "with",
  "use",
  "into",
  "from",
  "that",
  "this",
  "your",
  "you",
  "should",
  "make",
  "add",
  "all"
]);
var GENERIC = new Set([
  "which",
  "what",
  "how",
  "when",
  "where",
  "whether",
  "why",
  "who",
  "pick",
  "choose",
  "select",
  "prefer",
  "want",
  "decide",
  "need",
  "like",
  "are",
  "was",
  "were",
  "been",
  "being",
  "can",
  "could",
  "would",
  "will",
  "shall",
  "might",
  "must",
  "does",
  "did",
  "has",
  "have",
  "had",
  "new",
  "current",
  "existing",
  "its",
  "our",
  "their",
  "now",
  "still",
  "also",
  "just",
  "again",
  "already",
  "instead",
  "yet"
]);
var STATES = new Set(["new", "current", "existing", "old", "previous"]);
var QUESTIONS = new Set(["how", "when", "where", "why", "who", "whether"]);
var PAST = new Set(["was", "were", "did", "had"]);
var FUTURE = new Set(["will", "shall"]);
var SYNONYMS = [
  ["vanish", "disappear"],
  ["remove", "delete"],
  ["folder", "directory", "directories"],
  ["config", "configuration"]
];
var MEANING = new Map(SYNONYMS.flatMap((group) => group.map((w) => [stem(w), stem(group[0])])));

// ../hooks/ledger-close.ts
function idNumber(id) {
  return Number(id.match(/\d+/)?.[0] ?? Number.NaN);
}
function inIdOrder(open, entry) {
  const at = open.findIndex((x) => idNumber(x.id) > idNumber(entry.id));
  return at < 0 ? [...open, entry] : [...open.slice(0, at), entry, ...open.slice(at)];
}
function reopenItem(ledger, id) {
  const item = ledger.closed.findLast((c) => c.id === id)?.item;
  if (!item || ledger.items.some((i) => i.id === id))
    return ledger;
  return { ...ledger, items: inIdOrder(ledger.items, item), closed: ledger.closed.filter((c) => c.id !== id) };
}
function reopenFinding(ledger, id) {
  const record = ledger.closedFindings.findLast((f) => f.id === id);
  if (!record || ledger.findings.some((f) => f.id === id))
    return ledger;
  const { how: _how, outcome: _outcome, closedAt: _closedAt, ...finding } = record;
  return {
    ...ledger,
    findings: inIdOrder(ledger.findings, finding),
    closedFindings: ledger.closedFindings.filter((f) => f.id !== id)
  };
}
var OVERTAKEN_OUTCOMES = "no longer applies|replaced|superseded|moot";
var OVERTAKEN = new RegExp(`^(?:closed by \\w+: )?(?:${OVERTAKEN_OUTCOMES})`, "i");
function closedState(d) {
  if (d.how === "dismissed")
    return "dismissed";
  if (d.how === "expired")
    return "lapsed";
  const isOvertaken = OVERTAKEN.test(d.outcome);
  return (d.how === "claude" || d.how === "update") && isOvertaken ? "lapsed" : "handled";
}
function closedAt(c) {
  return "closedAt" in c ? c.closedAt : c.at;
}

// ../hooks/open-targets.ts
function baseName(path) {
  return path.replace(/\/+$/, "").split("/").pop() ?? path;
}
var SCRIPT = /\.(sh|bash|zsh|fish|command)$/i;
function isScript(path) {
  return SCRIPT.test(path.replace(/\/+$/, ""));
}
function scriptCommand(path) {
  const written = path.replace(/\/+$/, "");
  const named = written.includes("/") ? written : `./${written}`;
  const home = named.startsWith("~/") ? "~/" : "";
  const rest = named.slice(home.length);
  return /^[\w@%+=:,./-]+$/.test(rest) ? named : `${home}'${rest.replaceAll("'", `'\\''`)}'`;
}

// ../hooks/reply-parse.ts
var SLASH_LIST = /\s+\/\s+/;
function isSentenceLabel(label) {
  return /\s/.test(label.trim());
}
function isOptionList(text) {
  return SLASH_LIST.test(text) && !/\?\s*$/.test(text);
}
function readKind(kind) {
  return kind === "task" || kind === "do" ? "task" : "question";
}
function isCommand(help) {
  return help.kind === "run" || help.kind === "terminal";
}
var RUN_ASK = /\b(?:re-?run|run(?:s|ning)?|execut(?:e|es|ing)|launch(?:es|ing)?|start(?:s|ing)?)\b/i;
var INSPECT_ASK = /\b(?:review(?:s|ing)?|re-?read(?:s|ing)?|read(?:s|ing)?|inspect(?:s|ing)?|audit(?:s|ing)?|proofread|look (?:at|over|through)|go (?:over|through)|check (?:the|this|that) script)\b/i;
function runsScript(item, path) {
  return item.kind === "task" && isScript(path) && !/[\\\x00-\x1f\x7f]/.test(path) && RUN_ASK.test(item.ask) && !INSPECT_ASK.test(item.ask) && !item.helps.some(isCommand);
}
function withQuestionFromLabel(item) {
  const { label, ask } = item;
  if (item.from === "record" || !label || !isSentenceLabel(label) || !isOptionList(ask))
    return item;
  const listed = ask.split(SLASH_LIST).map((o) => o.trim());
  return {
    ...item,
    label: null,
    ask: label.trim(),
    options: [...new Set([...listed, ...item.options].filter(Boolean))]
  };
}

// ../hooks/ledger-update.ts
var EXPIRED = "expired, unanswered";
var NOT_AN_ANSWER = new RegExp(`^\\s*(?:done\\s*:|(?:${OVERTAKEN_OUTCOMES}|no longer relevant|dealt with)\\b)`, "i");

// ../hooks/status-upgrade-goal.ts
var REFUSAL_LINES = ["goal", "retire"];
var REFUSAL_WHYS = [
  "typed",
  "met",
  "work-open",
  "moved",
  "no-work",
  "restates",
  "few-milestones"
];
function goalRefusedOf(saved) {
  const r = saved;
  const line = REFUSAL_LINES.find((x) => x === r?.line);
  const why = REFUSAL_WHYS.find((x) => x === r?.why);
  const unplaced = Array.isArray(r?.unplaced) ? r.unplaced.filter((id) => typeof id === "string") : [];
  return line && why ? { line, why, ...unplaced.length > 0 ? { unplaced } : {} } : null;
}
function time(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function nonEmpty(value) {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}
function goalOf(saved) {
  const g = saved;
  const text = nonEmpty(g?.text);
  const setAt = time(g?.setAt);
  if (typeof saved !== "object" || text === null || setAt === null)
    return null;
  const isAwaitingMilestones = g?.isAwaitingMilestones === true;
  const isTyped = g?.source === "typed" || g?.source !== "inferred" && isAwaitingMilestones;
  return {
    text,
    setAt,
    metAt: time(g?.metAt),
    was: nonEmpty(g?.was),
    isAwaitingMilestones,
    source: isTyped ? "typed" : "inferred"
  };
}
function milestoneOf(saved) {
  const m = saved;
  const status = STATUSES.find((x) => x === m?.status);
  const changedAt = time(m?.changedAt);
  if (!m || typeof m.id !== "string" || typeof m.name !== "string" || !status || changedAt === null)
    return null;
  const madeNextAt = time(m.madeNextAt);
  return {
    id: m.id,
    name: m.name,
    status,
    text: typeof m.text === "string" ? m.text : "",
    was: nonEmpty(m.was),
    changedAt,
    closedAt: time(m.closedAt) ?? (status === "done" || status === "dropped" ? changedAt : null),
    ...madeNextAt === null ? {} : { madeNextAt }
  };
}
function milestonesOf(saved) {
  return (Array.isArray(saved) ? saved : []).map(milestoneOf).filter((m) => m !== null);
}
var isStringRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function goalRemovedOf(saved) {
  const r = saved;
  const goal = goalOf(r?.goal);
  if (goal === null || !isStringRecord(r?.serves) || !isStringRecord(r?.askSubjects))
    return null;
  const serves = Object.entries(r.serves).filter((e) => typeof e[1] === "string");
  const asks = Object.entries(r.askSubjects).filter((e) => Array.isArray(e[1]) && e[1].every((x) => typeof x === "string"));
  return {
    goal,
    milestones: milestonesOf(r.milestones),
    serves: Object.fromEntries(serves),
    askSubjects: Object.fromEntries(asks)
  };
}
function droppedMilestoneIds(milestones) {
  return new Set(milestones.filter((m) => m.status === "dropped").map((m) => m.id));
}
function goalFields(o, subjects) {
  const milestones = milestonesOf(o.milestones);
  const dropped = droppedMilestoneIds(milestones);
  const live = new Map(milestones.filter((m) => !dropped.has(m.id)).map((m) => [m.id, m]));
  const names = new Map(subjects.map((s) => [s.id, s.name]));
  const savedServes = typeof o.serves === "object" && o.serves !== null ? Object.entries(o.serves) : [];
  const serves = Object.fromEntries(savedServes.filter((e) => names.has(e[0]) && typeof e[1] === "string" && (e[1] === "none" || live.has(e[1]))).map(([id, to]) => {
    const milestone = live.get(to);
    return [id, milestone && namesOtherVersion(names.get(id), milestone.name) ? "none" : to];
  }));
  const saved = [
    ...Array.isArray(o.declinedGoals) ? o.declinedGoals : [],
    ...Array.isArray(o.removedGoals) ? o.removedGoals : []
  ];
  const keys = saved.flatMap((d) => typeof d === "string" ? [nameKey(d)] : []);
  const removed = [...new Set(keys)].filter((key) => key !== "");
  return {
    goal: goalOf(o.goal),
    removedGoals: removed.slice(-REMOVED_KEPT),
    goalRemoved: goalRemovedOf(o.goalRemoved),
    milestones,
    nextMilestoneId: Math.max(time(o.nextMilestoneId) ?? 1, milestones.length + 1),
    serves,
    goalRefused: goalRefusedOf(o.goalRefused),
    suggestedGoal: nonEmpty(o.suggestedGoal)
  };
}

// ../hooks/status-upgrade.ts
var CHILD_KINDS = ["subagent", "workflow", "delegate"];
var DELEGATE_STATES = ["working", "blocked", "finished"];
function text(value) {
  return typeof value === "string" ? value : "";
}
function time2(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
var DROPPED_STATUSES = { "waits-on-you": "queued", problem: "queued" };
var OLD_MERGE = /^(.+?) folded in(?:; was: (.*))?$/s;
function wasAndMerged(was, merged) {
  const old = typeof was === "string" && typeof merged !== "string" ? OLD_MERGE.exec(was) : null;
  if (old)
    return { was: old[2] ?? null, merged: old[1] };
  return { was: typeof was === "string" ? was : null, merged: typeof merged === "string" ? merged : null };
}
function subjectOf(saved) {
  const s = saved;
  const status = STATUSES.find((x) => x === s?.status) ?? DROPPED_STATUSES[String(s?.status)];
  const changedAt = time2(s?.changedAt);
  if (!s || typeof s.id !== "string" || typeof s.name !== "string" || !status || changedAt === null)
    return null;
  return {
    id: s.id,
    name: s.name,
    status,
    text: text(s.text),
    ...wasAndMerged(s.was, s.merged),
    createdAt: time2(s.createdAt) ?? changedAt,
    changedAt,
    closedAt: time2(s.closedAt) ?? (status === "done" || status === "dropped" ? changedAt : null),
    into: typeof s.into === "string" ? s.into : null
  };
}
function childOf(saved) {
  const c = saved;
  const kind = CHILD_KINDS.find((k) => k === c?.kind);
  const startedAt = time2(c?.startedAt);
  if (!c || typeof c.id !== "string" || typeof c.ref !== "string" || !kind || startedAt === null)
    return null;
  return {
    id: c.id,
    ref: c.ref,
    kind,
    name: text(c.name),
    subjectId: typeof c.subjectId === "string" ? c.subjectId : null,
    startedAt,
    endedAt: time2(c.endedAt),
    lastActivityAt: time2(c.lastActivityAt),
    delegateState: DELEGATE_STATES.find((state) => state === c.delegateState) ?? null
  };
}
var OLD_STATUS = {
  working: "working",
  queued: "queued",
  "waits-on-you": "queued",
  "waits-on-other": "waits-on-other",
  problem: "queued",
  unknown: "queued",
  done: null,
  "ruled-out": null
};
function headOfGoal(goal) {
  const title = clipWords(text(goal), DESCRIPTION_KEPT);
  return title === "" ? null : { title, description: "" };
}
function headOf(saved) {
  const h = saved;
  const title = text(h?.title);
  return title === "" ? null : { title, description: text(h?.description) };
}
function fromLists(o) {
  const lastLookAt = time2(o.lastLookAt);
  const items = lastLookAt === null ? [] : ["workstreams", "queue", "open"].flatMap((k) => Array.isArray(o[k]) ? o[k] : []);
  const subjects = items.flatMap((raw) => {
    const item = raw;
    const status = OLD_STATUS[String(item?.status)] ?? null;
    if (!status || typeof item?.text !== "string")
      return [];
    return [
      { status, name: clipWords(item.text, NAME_KEPT), text: typeof item.detail === "string" ? item.detail : "" }
    ];
  }).filter((s, n, all) => all.findIndex((t) => nameKey(t.name) === nameKey(s.name)) === n).slice(0, OPEN_SUBJECTS).map((s, n) => ({
    id: `s${n + 1}`,
    ...s,
    text: clipWords(s.text, TEXT_KEPT),
    was: null,
    merged: null,
    createdAt: lastLookAt,
    changedAt: lastLookAt,
    closedAt: null,
    into: null
  }));
  return {
    ...EMPTY_SESSION_STATUS,
    head: headOfGoal(o.headline),
    subjects,
    nextId: subjects.length + 1,
    lastLookAt
  };
}
function missedOf(saved, ids) {
  const entries = typeof saved === "object" && saved !== null ? Object.entries(saved) : [];
  return Object.fromEntries(entries.filter(([id, at]) => ids.has(id) && (at === null || time2(at) !== null)));
}
function newestEnd(children) {
  const ends = children.flatMap((c) => c.endedAt === null ? [] : [c.endedAt]);
  return ends.length === 0 ? null : Math.max(...ends);
}
function upgradeStatus(saved) {
  const o = saved;
  if (typeof o !== "object" || o === null)
    return null;
  if (typeof o.headline === "string")
    return fromLists(o);
  if (!Array.isArray(o.subjects))
    return null;
  const subjects = o.subjects.map(subjectOf).filter((s) => s !== null);
  const children = Array.isArray(o.children) ? o.children.map(childOf).filter((c) => c !== null) : [];
  const savedLinks = typeof o.askSubjects === "object" && o.askSubjects !== null ? Object.entries(o.askSubjects) : [];
  const goal = goalFields(o, subjects);
  const dropped = droppedMilestoneIds(goal.milestones);
  const askLinks = savedLinks.map(([ask, to]) => [
    ask,
    [to].flat().filter((id) => typeof id === "string" && !dropped.has(id))
  ]);
  const askSubjects = Object.fromEntries(askLinks.filter(([, ids]) => ids.length > 0));
  const look = o.look;
  const lookAt = time2(look?.startedAt);
  return {
    head: "head" in o ? headOf(o.head) : headOfGoal(o.goal),
    subjects,
    children,
    askSubjects,
    nextId: Math.max(time2(o.nextId) ?? 1, subjects.length + 1),
    nextChildId: Math.max(time2(o.nextChildId) ?? 1, children.length + 1),
    lastLookAt: time2(o.lastLookAt),
    missedInLastLook: missedOf(o.missedInLastLook, new Set(subjects.map((s) => s.id))),
    look: lookAt === null ? null : { startedAt: lookAt },
    lastCallReadAt: "lastCallReadAt" in o ? time2(o.lastCallReadAt) : newestEnd(children),
    ...goal
  };
}

// ../hooks/ledger.ts
var EMPTY = {
  overview: null,
  items: [],
  closed: [],
  findings: [],
  closedFindings: [],
  prs: [],
  prOrder: null,
  nextId: 1,
  turn: 0,
  batchTurn: 0,
  updates: 0
};
function upgradeLedger(ledger) {
  const {
    notes,
    decided,
    milestones: _milestones,
    card,
    ...rest
  } = ledger;
  const updates = typeof rest.updates === "number" ? rest.updates : card ? 1 : 0;
  return {
    ...rest,
    prOrder: rest.prOrder ? upgradePrOrder(rest.prOrder, rest.prs) : null,
    updates,
    overview: upgradeStatus(rest.overview),
    findings: [...rest.findings ?? [], ...notes ?? []],
    closedFindings: (rest.closedFindings ?? []).map(upgradeClosedFinding),
    items: rest.items.map(upgradeItem),
    closed: (rest.closed ?? decided ?? []).map((d) => ({
      ...d,
      kind: readKind(d.kind),
      how: d.how ?? howFromOutcome(d.outcome),
      ...d.item ? { item: upgradeItem(d.item) } : {}
    }))
  };
}
function upgradePrOrder(order, prs) {
  return {
    ...order,
    why: order.why ?? null,
    statuses: order.statuses ?? null,
    dismissed: order.dismissed ?? order.refs.filter((ref) => !prs.includes(ref))
  };
}
var ASKED_AS = /^asked as (i\d+)$/;
function upgradeClosedFinding(f) {
  const asker = f.how === "update" ? ASKED_AS.exec(f.outcome)?.[1] : undefined;
  return asker && f.askedAs === undefined ? { ...f, askedAs: asker } : f;
}
function upgradeItem(saved) {
  const item = withQuestionFromLabel(saved);
  return {
    ...item,
    kind: readKind(item.kind),
    at: item.at ?? null,
    rec: recommendedOption(item.options, item.rec),
    from: item.from ?? "update"
  };
}
function howFromOutcome(outcome) {
  if (outcome === "dismissed")
    return "dismissed";
  if (outcome === EXPIRED)
    return "expired";
  if (outcome === "done" || outcome === "you ran it")
    return "done";
  if (outcome.startsWith(CLOSED_BY_CLAUDE))
    return "claude";
  return "update";
}
var CLOSED_BY_CLAUDE = "closed by Claude";

// ../hooks/inbox-text.ts
function latestBatch(ledger) {
  return ledger.batchTurn === 0 ? [] : ledger.items.filter((i) => i.turn === ledger.batchTurn);
}
function numberOf(label) {
  const m = label?.match(/(?:^|[^A-Za-z\d])(?:[QqDd#]\s?)?(\d{1,2})(?!\d)/);
  return m ? Number(m[1]) : null;
}
function answerableBatch(ledger, promptTurn) {
  return ledger.batchTurn === promptTurn - 1 ? latestBatch(ledger) : [];
}
function batchNumbers(batch) {
  const hasLabels = batch.some((i) => numberOf(i.label) !== null);
  const byNumber = new Map;
  batch.forEach((item, at) => {
    const n = hasLabels ? numberOf(item.label) : at + 1;
    if (n !== null && !byNumber.has(n))
      byNumber.set(n, item);
  });
  return byNumber;
}
function questionNumbers(ledger, promptTurn) {
  const numbers = new Map;
  for (const [n, item] of batchNumbers(answerableBatch(ledger, promptTurn)))
    if (item.kind === "question")
      numbers.set(item.id, n);
  return numbers;
}
var TOLD_NOTHING = { inbox: null, closed: [] };

// ../hooks/presses.ts
function isPrRowId(id) {
  return id.startsWith("pr:") || id.includes(" ");
}

// ../hooks/last-actions.ts
function isAwaitingReply(last, turns) {
  const pressed = last?.delivery?.state !== "failed" ? last?.turnsStarted : undefined;
  return pressed !== undefined && pressed <= turns.turnsStarted && turns.turnsApplied <= pressed;
}
function isHandedOff(last, turns) {
  return last?.kind === "handoff" && isAwaitingReply(last, turns);
}
function isFoldingPress(id, last) {
  return !id.startsWith("pr:") && last?.kind === "handoff" && last.action !== "address";
}
function isFixSent(last) {
  return last?.action === "address" && !last.isKept && last.delivery?.state !== "failed";
}
var HANDOFF_IDS = /^(address|type|step-\d+|thread-address|pr-conflicts|pr-address-all)$/;
var PR_RENAMES = [
  [/^address-all-/, "pr-address-all"],
  [/^resolve-/, "pr-conflicts"]
];
var THREAD_RENAMES = [
  [/^address-/, "thread-address"],
  [/^draft-/, "thread-draft"],
  [/^discuss-/, "thread-discuss"]
];
var ROW_RENAMES = [
  [/^explain(-|$)/, "explain"],
  [/^(help-.+-|step-)\d+$/, (old) => `step-${old.split("-").pop()}`],
  [/^typed$/, "type"],
  [/^address(-|$)/, "address"],
  [/^discuss(-|$)/, "discuss"]
];
function upgradedLastAction(key, old) {
  const renames = key.startsWith("pr:") ? PR_RENAMES : key.includes(" thread ") ? THREAD_RENAMES : ROW_RENAMES;
  const found = renames.find(([pattern]) => pattern.test(old.action));
  const action = found ? typeof found[1] === "function" ? found[1](old.action) : found[1] : null;
  if (action === null)
    return null;
  const { isHandoff, ...kept } = old;
  const isHandedOff = isHandoff ?? HANDOFF_IDS.test(action);
  return {
    ...kept,
    kind: isHandedOff ? "handoff" : "talk",
    action,
    text: /^Sent to (Claude|Codex) to /.test(old.text) ? "Address" : old.text.replace(/ sent$/, "")
  };
}
function upgradeLastActions(saved) {
  return Object.fromEntries(Object.entries(saved).flatMap(([key, entry]) => {
    const {
      tab: _tab,
      title: _title,
      index: _index,
      ...last
    } = entry;
    if ("kind" in last && last.kind)
      return [[key, last]];
    const upgraded = upgradedLastAction(key, last);
    return upgraded ? [[key, upgraded]] : [];
  }));
}

// ../hooks/host-tasks.ts
var STATUSES2 = {
  pending: "pending",
  in_progress: "in-progress",
  "in-progress": "in-progress",
  completed: "done",
  done: "done",
  abandoned: "dropped",
  blocked: "blocked"
};
var recordOf = (raw) => typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {};
function upgradeHostTasks(saved) {
  if (!Array.isArray(saved))
    return [];
  return saved.flatMap((raw) => {
    const t = recordOf(raw);
    const status = STATUSES2[String(t.status)];
    return typeof t.id === "string" && typeof t.text === "string" && t.text !== "" && status ? [{ id: t.id, text: t.text, status }] : [];
  });
}

// ../hooks/pr-checks.ts
function failingChecks(pr) {
  return pr.checks.filter((c) => c.bucket === "fail");
}
function cancelledChecks(pr) {
  return pr.checks.filter((c) => c.bucket === "cancelled");
}
var ACTIONS_RUN_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/actions\/runs\/(\d+)/;
function runOf(c) {
  const m = ACTIONS_RUN_URL.exec(c.url ?? "");
  return m ? { repo: m[1], run: m[2] } : null;
}
function isSameRun(a, b) {
  return b !== null && a.repo === b.repo && a.run === b.run;
}
function failedSibling(pr, c) {
  const run = c.bucket === "cancelled" ? runOf(c) : null;
  return run ? pr.checks.find((f) => f.bucket === "fail" && isSameRun(run, runOf(f))) ?? null : null;
}
function blockingChecks(pr) {
  return [...failingChecks(pr), ...cancelledChecks(pr).filter((c) => !failedSibling(pr, c))];
}

// ../hooks/prs.ts
function namedPrs(text, refs) {
  const numbers = new Set([...text.matchAll(/#(\d+)\b/g)].map((m) => m[1]));
  const known = [...new Set(refs)];
  return [...numbers].flatMap((n) => {
    const named = known.filter((ref) => parseRef(ref).number === n);
    return named.length === 1 ? named : [];
  });
}
function parseRef(ref) {
  const [repo = "", number = ""] = ref.split("#");
  const [owner = "", name = ""] = repo.split("/");
  return { repo, owner, name, number };
}
function checkKey(c) {
  return c.workflow ? `${c.workflow} / ${c.name}` : c.name;
}
function isKeptPr(pr) {
  return pr.isYours !== false && pr.wasSeenOpen;
}
function waitingThreads(pr) {
  return pr.threads.filter((t) => t.isWaiting);
}
function threadsOnYou(pr, isSent) {
  return waitingThreads(pr).filter((t) => !t.isLinesChanged && !isSent(pr, t));
}
function prNeedsYou(pr, isSent) {
  return pr.state === "OPEN" && (pr.mergeable === "CONFLICTING" || blockingChecks(pr).length > 0 || threadsOnYou(pr, isSent).length > 0);
}
function checkCounts(pr) {
  const counts = { pass: 0, fail: 0, cancelled: 0, pending: 0, skip: 0 };
  for (const c of pr.checks)
    counts[c.bucket] += 1;
  return counts;
}
function threadsWaiting(count) {
  return `${count} ${count === 1 ? "thread" : "threads"} waiting on you`;
}
function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}
function readiness(pr, isSent = () => false, agent = "Claude") {
  const result = (status, head, reasonList = [], joint = ": ") => {
    const reasons = reasonList.join(", ");
    const unlisted = status === "ready" ? [] : reasonList.filter((r) => !listed.includes(r));
    return { status, text: reasons ? `${head}${joint}${reasons}` : head, head, unlisted };
  };
  const listed = [];
  if (pr.state === "MERGED")
    return result("merged", "Merged");
  if (pr.state !== "OPEN")
    return result("closed", "Closed");
  const { pass: passing, fail: failing, pending } = checkCounts(pr);
  const cancelled = blockingChecks(pr).length - failing;
  const waiting = waitingThreads(pr);
  const open = threadsOnYou(pr, isSent).length;
  const sent = waiting.filter((t) => isSent(pr, t)).length;
  const changed = waiting.filter((t) => t.isLinesChanged && !isSent(pr, t)).length;
  const isPresent = (b) => b !== null;
  const row = (r) => r === null ? r : (listed.push(r), r);
  const checksAndConflicts = [
    pr.mergeable === "CONFLICTING" ? `conflicts with ${pr.base}` : null,
    row(failing > 0 ? plural(failing, "failing check", "failing checks") : null),
    row(cancelled > 0 ? plural(cancelled, "cancelled check", "cancelled checks") : null)
  ];
  const threadsOnPerson = row(open > 0 ? threadsWaiting(open) : null);
  const isChangesRequested = pr.reviewDecision === "CHANGES_REQUESTED";
  const isAnythingOnPerson = [...checksAndConflicts, threadsOnPerson].some(isPresent);
  const changes = isChangesRequested ? "changes requested" : null;
  const onYou = isAnythingOnPerson ? [...checksAndConflicts, changes, threadsOnPerson].filter(isPresent) : [];
  const onOthers = [
    row(sent > 0 ? `${plural(sent, "thread", "threads")} sent to ${agent}` : null),
    row(changed > 0 ? `${plural(changed, "thread", "threads")} on changed lines` : null),
    pr.reviewDecision === "REVIEW_REQUIRED" ? "needs approval" : null,
    pending > 0 ? `${pending} ${pending === 1 ? "check" : "checks"} running` : null,
    pr.mergeable === "UNKNOWN" ? "GitHub is still checking for conflicts" : null
  ].filter(isPresent);
  if (pr.isDraft)
    return result("draft", "Draft", [...isAnythingOnPerson ? onYou : [changes].filter(isPresent), ...onOthers]);
  if (onYou.length > 0)
    return result("blocked", "Blocked", onYou);
  if (isChangesRequested)
    return result("waiting", "Waiting on the reviewer", ["changes requested", ...onOthers]);
  if (onOthers.length > 0)
    return result("waiting", "Waiting", onOthers);
  const isApproved = pr.reviewDecision === "APPROVED";
  return result("ready", "Ready to merge", [...isApproved ? ["approved"] : [], passing > 0 ? "checks pass" : "no checks ran", "no threads waiting on you"], isApproved ? ": " : ", ");
}
var STATUS_ORDER = { blocked: 0, ready: 1, draft: 2, waiting: 3, merged: 4, closed: 5 };
function rankOf(pr, ranked) {
  const at = ranked.indexOf(pr.ref);
  return at === -1 || pr.state !== "OPEN" ? null : at;
}
function inPrOrder(prs, ranked = []) {
  const place = (pr) => rankOf(pr, ranked) ?? Infinity;
  const status = new Map(prs.map((pr) => [pr, STATUS_ORDER[readiness(pr).status]]));
  const byPlace = (a, b) => {
    const [x, y] = [place(a), place(b)];
    return x === y ? 0 : x < y ? -1 : 1;
  };
  return [...prs].sort((a, b) => byPlace(a, b) || status.get(a) - status.get(b) || b.number - a.number || a.ref.localeCompare(b.ref));
}

// ../hooks/help-steps.ts
var trimmed = (path) => path.replace(/\/+$/, "");
function fileNames(helps) {
  const paths = [...new Set(helps.flatMap((h) => h.kind === "open" ? [trimmed(h.path)] : []))];
  const tail = (path, n) => path.split("/").slice(-n).join("/");
  return new Map(paths.map((path) => {
    const others = paths.filter((p) => p !== path && baseName(p) === baseName(path));
    const depth = path.split("/").length;
    let n = 1;
    while (n < depth && others.some((o) => tail(o, n) === tail(path, n)))
      n++;
    return [path, tail(path, n)];
  }));
}
function helpLabel(help, files) {
  const label = help.kind === "open" ? `Open ${files.get(trimmed(help.path)) ?? baseName(help.path)}` : help.kind === "copy" ? `Copy ${help.name ?? "snippet"}` : help.kind === "run" ? `Run ${help.name ?? help.command}` : help.kind === "terminal" ? `Copy ${help.name ?? help.command}` : `Open ${help.name ?? new URL(help.url).host}`;
  return clipLabel(label, 32);
}
function steps(item) {
  const given = item.helps;
  const keys = given.map((h) => JSON.stringify(h.kind === "open" ? { kind: h.kind, path: trimmed(h.path) } : h));
  const helps = given.filter((_, n) => keys.indexOf(keys[n]) === n);
  const files = fileNames(helps);
  const copy = helps.find((h) => h.kind === "copy");
  const open = helps.find((h) => h.kind === "open");
  const single = (h) => {
    if (h.kind !== "open" || !runsScript(item, h.path))
      return [{ label: helpLabel(h, files), step: [h] }];
    const name = files.get(trimmed(h.path)) ?? baseName(h.path);
    const run = { kind: "terminal", command: scriptCommand(h.path), name };
    return [
      { label: helpLabel(run, files), step: [run] },
      { label: helpLabel(h, files), step: [h] }
    ];
  };
  if (!copy || !open || copy.kind !== "copy" || open.kind !== "open")
    return helps.flatMap(single);
  return helps.filter((h) => h !== copy).flatMap((h) => h === open ? [
    {
      label: clipLabel(`Copy ${copy.name ?? "snippet"} and open ${files.get(trimmed(open.path))}`, 48),
      step: [copy, open]
    }
  ] : single(h));
}
function prSteps(item, tracked) {
  const urls = new Map(tracked.map((pr) => [pr.ref, pr.url]));
  const links = namedPrs(item.ask, [...urls.keys()]).map((ref) => {
    const { repo, number } = parseRef(ref);
    const url = urls.get(ref) ?? `https://github.com/${repo}/pull/${number}`;
    return { kind: "link", url, name: `PR #${number}` };
  }).filter((l) => !item.helps.some((h) => h.kind === "link" && h.url === l.url));
  return links.length === 0 ? [] : [{ label: links.length === 1 ? helpLabel(links[0], new Map) : `Open ${links.length} PRs`, step: links }];
}
function stepsOf(item, extraSteps) {
  return [...steps(item), ...extraSteps];
}
function stepIconKind(step) {
  if (!step)
    return;
  if (step.step.some((h) => h.kind === "run"))
    return "run";
  const first = step.step[0]?.kind;
  return first === "copy" || first === "terminal" ? "copy" : first === "open" || first === "link" ? "open" : undefined;
}

// ../hooks/status-suggest.ts
var hasRunningGoal = (o) => o.goal !== null && o.goal.metAt === null;

// ../hooks/help.ts
var FINDING_GROUPS = {
  issue: { title: "Issues", mark: "▲", tone: "issue" },
  opportunity: { title: "Opportunities", mark: "✦", tone: "opportunity" }
};
var NEEDS_YOU_MARKS = {
  question: { mark: "?", tone: "needsYou" },
  task: { mark: "☑", tone: "tasks" }
};
var SUBJECT_MARKS = {
  working: { mark: "●", tone: "working" },
  queued: { mark: "○", tone: null },
  "waits-on-other": { mark: "◌", tone: null },
  done: { mark: "✓", tone: "done" },
  dropped: { mark: "✗", tone: null }
};
var HELD_MARK = { mark: "◆", tone: "needsYou" };
var RUNNING_FRAMES = ["●", "◉", "◎", "◉"];
var RUNNING_MARK = RUNNING_FRAMES[0];
var IDLE_MARK = { mark: "◐", tone: "working" };
var CLOSED_MARKS = {
  handled: SUBJECT_MARKS.done.mark,
  dismissed: "✕",
  lapsed: SUBJECT_MARKS.dropped.mark
};
var PR_MARKS = {
  waiting: { text: HELD_MARK.mark, tone: "needsYou" },
  sent: { text: SUBJECT_MARKS.done.mark, tone: "done" },
  failing: { text: FINDING_GROUPS.issue.mark, tone: "error" },
  cancelled: { text: "⊘", tone: null }
};
var stoppedWords = (what) => `Stopped before it finished: ${what}`;
var MARK_LEGEND = [
  {
    mark: RUNNING_MARK,
    tone: "working",
    isRunning: true,
    words: "Working. It moves while the work runs or your message is on its way."
  },
  { mark: IDLE_MARK.mark, tone: IDLE_MARK.tone, isRunning: false, words: "Working, with nothing running right now" },
  { mark: SUBJECT_MARKS.queued.mark, tone: null, isRunning: false, words: "Queued: not started yet" },
  {
    mark: SUBJECT_MARKS["waits-on-other"].mark,
    tone: null,
    isRunning: false,
    words: "Waits on something other than you, such as a build or a review"
  },
  { mark: HELD_MARK.mark, tone: HELD_MARK.tone, isRunning: false, words: "Waits on you" },
  {
    mark: NEEDS_YOU_MARKS.question.mark,
    tone: NEEDS_YOU_MARKS.question.tone,
    isRunning: false,
    words: "A question the agent asked you"
  },
  {
    mark: NEEDS_YOU_MARKS.task.mark,
    tone: NEEDS_YOU_MARKS.task.tone,
    isRunning: false,
    words: "A step only you can do"
  },
  { mark: SUBJECT_MARKS.done.mark, tone: "done", isRunning: false, words: "Done, or handed to the agent" },
  { mark: SUBJECT_MARKS.dropped.mark, tone: null, isRunning: false, words: stoppedWords("dropped work") },
  { mark: CLOSED_MARKS.dismissed, tone: null, isRunning: false, words: "Dismissed by you" },
  {
    mark: FINDING_GROUPS.issue.mark,
    tone: FINDING_GROUPS.issue.tone,
    isRunning: false,
    words: "Something is wrong: an issue or a failing check"
  },
  {
    mark: PR_MARKS.cancelled.text,
    tone: PR_MARKS.cancelled.tone,
    isRunning: false,
    words: stoppedWords("a cancelled check, which needs another run")
  },
  {
    mark: FINDING_GROUPS.opportunity.mark,
    tone: FINDING_GROUPS.opportunity.tone,
    isRunning: false,
    words: "Opportunity: something that could be better"
  }
];
var SEND_ANSWERS_KEY = "s";
var SEND_EDITS_KEY = "y";

// ../hooks/fold-chevron.ts
var FOLD_CLOSED_CHEVRON = "›";
var FOLD_OPEN_CHEVRON = "v";
var foldGlyph = (isOpen) => isOpen ? FOLD_OPEN_CHEVRON : FOLD_CLOSED_CHEVRON;

// ../hooks/status-folds.ts
function waitingUnderParents(ledger) {
  const o = ledger.overview;
  if (!o)
    return new Map;
  const blockedOf = (subjectId) => o.children.filter((c) => c.subjectId === subjectId && c.endedAt === null && c.delegateState === "blocked").map((c) => c.id);
  const asksOf = (subjectId) => ledger.items.filter((i) => o.askSubjects[i.id]?.includes(subjectId)).map((i) => i.id);
  const subjects = o.subjects.filter((x) => x.into === null);
  const delegating = subjects.filter((x) => o.children.some((c) => c.subjectId === x.id));
  const milestones = o.goal ? o.milestones.filter((m) => subjects.some((x) => o.serves[x.id] === m.id)) : [];
  return new Map([
    ...delegating.map((x) => [x.id, blockedOf(x.id)]),
    ...milestones.map((m) => {
      const serving = subjects.filter((x) => o.serves[x.id] === m.id);
      return [m.id, [...new Set(serving.flatMap((x) => [...asksOf(x.id), ...blockedOf(x.id)]))]];
    })
  ]);
}

// ../hooks/status-page-parts.ts
var LISTED_NAMES = 2;
var namedFoldMore = (n) => `+${n} more`;
function namedList(names) {
  const hidden = names.length - LISTED_NAMES;
  return [...names.slice(0, LISTED_NAMES), ...hidden > 0 ? [namedFoldMore(hidden)] : []].join(", ");
}
var NAMED_FOLD_TEXT = { done: "Also done: ", dropped: "Also dropped: " };
var namedFolds = (prefix, named, depth) => ["done", "dropped"].flatMap((status) => {
  const closed = named.filter((x) => x.status === status);
  return closed.length === 0 ? [] : [
    {
      kind: "fold",
      id: `${prefix}also-${status}`,
      depth,
      ...SUBJECT_MARKS[status],
      text: `${NAMED_FOLD_TEXT[status]}${namedList(closed.map((x) => x.name))}`,
      subjectIds: closed.map((x) => x.id)
    }
  ];
});
var CHILD_ROWS = 3;
var CHILD_MARK = SUBJECT_MARKS.working;
var COUNT_WORDS = {
  working: "working",
  "waits-on-other": "waiting"
};
function countsByMark(folded) {
  return ["working", "waits-on-other"].flatMap((status) => {
    const n = folded.filter((x) => x.status === status).length;
    return n === 0 ? [] : [{ ...SUBJECT_MARKS[status], text: `${n} ${COUNT_WORDS[status]}` }];
  });
}
var DAY_MS = 24 * 60 * 60000;
function subjectStall(x, isHeld, isWorkRunning, now) {
  if (isHeld)
    return null;
  const idleMs = now - x.changedAt;
  const isIdle = isOpen(x) && !isWorkRunning && idleMs >= IDLE_AFTER_MS;
  return isIdle ? { text: `idle ${Math.floor(idleMs / DAY_MS)}d`, tone: "muted" } : null;
}
function isChildWorking(c) {
  return c.endedAt === null && c.delegateState !== "blocked";
}
var comparableName = (name) => name.toLowerCase().replace(/[\s\-_]+/g, "");
function isNamedLikeSubject(x, under) {
  return under.length === 1 && comparableName(under[0].name) === comparableName(x.name);
}
function carriedByChild(c, isHeld) {
  if (c.delegateState === "blocked")
    return { ...HELD_MARK, isRunning: false };
  if (c.delegateState === "finished" && !isHeld)
    return { ...SUBJECT_MARKS.done, isRunning: false };
  if (isChildWorking(c) && !isHeld)
    return { ...SUBJECT_MARKS.working, isRunning: true };
  return null;
}
function childRow(c, branch, depth) {
  const marks = c.delegateState === "finished" ? SUBJECT_MARKS.done : c.delegateState === "blocked" ? HELD_MARK : CHILD_MARK;
  return {
    kind: "child",
    id: c.id,
    depth,
    ...marks,
    isRunning: isChildWorking(c),
    name: c.name,
    branch
  };
}
function askWords(items, ask) {
  const words = items.find((i) => i.id === ask?.id)?.ask.replace(/\s+/g, " ").trim();
  return words || null;
}
function partRows(shown, c, depth, afterOpen = [], afterClosed = []) {
  const rows = [];
  const firstClosed = shown.findIndex((x) => !isOpen(x));
  for (const [i, x] of shown.entries()) {
    if (i === firstClosed)
      rows.push(...afterOpen);
    const under = c.running.filter((ch) => ch.subjectId === x.id);
    const shownUnder = under.slice(0, CHILD_ROWS);
    const isMore = under.length > CHILD_ROWS;
    const isRunning = x.status === "working" && !c.isHeld(x) && (c.isTurnRunning || under.some(isChildWorking));
    const isIdle = x.status === "working" && !isRunning;
    const isWorkRunning = isRunning || under.some((ch) => ch.endedAt === null);
    const lone = isOpen(x) && isNamedLikeSubject(x, under) ? under[0] : null;
    const carried = lone ? carriedByChild(lone, c.isHeld(x)) : null;
    const waitsOn = askWords(c.items, c.oldestAskOf(x));
    const ownStall = subjectStall(x, c.isHeld(x), isWorkRunning, c.now);
    rows.push({
      kind: "subject",
      id: x.id,
      depth,
      ...c.isHeld(x) ? HELD_MARK : isIdle ? IDLE_MARK : SUBJECT_MARKS[x.status],
      isRunning,
      ...carried,
      name: x.name,
      text: c.isNew(x) || isOpen(x) ? x.text || null : null,
      stall: waitsOn === null && !carried ? ownStall : null,
      waitsOn,
      merged: c.isNew(x) ? x.merged : null,
      was: c.isNew(x) ? x.was : null,
      hasChildren: under.length > 0 && lone === null,
      foldCount: lone === null ? under.length : 0,
      ask: c.oldestAskOf(x)
    });
    if (lone === null)
      rows.push(...shownUnder.map((ch, n) => childRow(ch, n === shownUnder.length - 1 && !isMore ? "last" : "mid", depth + 1)));
    const hidden = under.slice(CHILD_ROWS);
    const isEveryHiddenRunning = hidden.every((ch) => ch.delegateState !== "finished");
    if (isMore)
      rows.push({
        kind: "more",
        id: `${x.id}-more`,
        depth: depth + 1,
        text: `+ ${hidden.length} more${isEveryHiddenRunning ? " running" : ""}`,
        branch: "last"
      });
  }
  if (firstClosed === -1)
    rows.push(...afterOpen);
  rows.push(...afterClosed);
  return rows;
}

// ../hooks/status-path.ts
function milestonePath(shown) {
  const done = shown.filter((m) => m.status === "done").sort((x, y) => (x.closedAt ?? x.changedAt) - (y.closedAt ?? y.changedAt));
  const underWay = shown.filter((m) => m.status === "working" || m.status === "waits-on-other");
  const [next, ...later] = shown.filter((m) => m.status === "queued");
  const dropped = shown.filter((m) => m.status === "dropped");
  const onPath = [...done, ...underWay, ...next ? [next] : []];
  const lineBelow = (n) => n >= onPath.length - 1 ? null : onPath[n + 1] === next ? "to-next" : "continues";
  const pathSteps = onPath.map((m, n) => ({
    milestone: m,
    place: m === next ? "next" : m.status === "done" ? "done" : "now",
    line: lineBelow(n),
    startsLater: false
  }));
  const afterPath = [...later, ...dropped].map((m, n) => ({
    milestone: m,
    place: m.status === "dropped" ? "dropped" : "later",
    line: null,
    startsLater: n === 0 && later.length > 0
  }));
  return [...pathSteps, ...afterPath];
}
function namesOnlyMilestoneUnderWay(nowText, milestones) {
  const said = stems(nowText);
  return said.size > 0 && milestones.filter((m) => m.status === "working").some((m) => {
    const row = stems(`${m.name} ${m.text}`);
    return [...said].every((w) => row.has(w));
  });
}

// ../hooks/status-goal-page.ts
var AWAITING_TEXT = "Milestones after the next reply";
var GOAL_HEADING = "Goal";
var MILESTONES_FOLD_PREFIX = "goal-milestones";
var MET_LABEL = "Goal met";
function metMilestonesFold(g, milestones, isWorkClosed) {
  const isFolded = g.metAt !== null && milestones.length > 0 && milestones.every((m) => m.place === "done" && isWorkClosed(m));
  return isFolded ? { id: `${MILESTONES_FOLD_PREFIX}-${g.setAt}-${g.metAt}`, text: namedList(milestones.map((m) => m.name)) } : null;
}
function oldestAsk(items, links, id) {
  const oldest = items.filter((i) => links[i.id]?.includes(id)).sort((i, j) => (i.at ?? -Infinity) - (j.at ?? -Infinity))[0];
  return oldest ? { id: oldest.id, kind: oldest.kind } : null;
}
function milestoneRow(step, o, items) {
  const m = step.milestone;
  const isOpen = m.status !== "done" && m.status !== "dropped";
  const servingIds = new Set(Object.entries(o.serves).flatMap(([id, to]) => to === m.id ? [id] : []));
  const holds = items.filter((i) => {
    const to = o.askSubjects[i.id] ?? [];
    return to.some((id) => id === m.id || servingIds.has(id));
  });
  const isHeld = isOpen && holds.length > 0;
  const lastChangeAt = Math.max(m.changedAt, m.madeNextAt ?? -Infinity);
  const isChanged = o.lastLookAt !== null && lastChangeAt > o.lastLookAt && lastChangeAt > (o.goal?.setAt ?? 0);
  const direct = oldestAsk(items, o.askSubjects, m.id);
  const viaSubject = holds.sort((i, j) => (i.at ?? -Infinity) - (j.at ?? -Infinity))[0];
  return {
    id: m.id,
    ...isHeld ? HELD_MARK : SUBJECT_MARKS[m.status],
    name: m.name,
    place: step.place,
    line: step.line,
    startsLater: step.startsLater,
    isChanged,
    isMuted: step.place === "later" || step.place === "dropped",
    foldId: null,
    foldCount: 0,
    text: m.text || null,
    was: isChanged ? m.was : null,
    ask: !isHeld ? null : direct ?? (viaSubject ? { id: viaSubject.id, kind: viaSubject.kind } : null),
    rows: []
  };
}
function goalPage(o, items) {
  const g = o?.goal ?? null;
  const suggestedGoal = o === null || hasRunningGoal(o) ? null : o.suggestedGoal;
  if (o === null || g === null)
    return { goal: null, canRestoreGoal: o?.goalRemoved != null, suggestedGoal };
  const isWasShown = g.was !== null && (o.lastLookAt === null || g.setAt > o.lastLookAt);
  const kept = o.milestones.filter((m) => m.status !== "dropped");
  const shown = o.milestones.filter((m) => m.status !== "dropped" || o.lastLookAt !== null && m.changedAt > o.lastLookAt);
  const isMet = g.metAt !== null;
  const isAwaiting = g.isAwaitingMilestones || kept.length === 0;
  const head = o.head;
  const nowText = head ? head.description || head.title : null;
  const isNowSaid = nowText !== null && namesOnlyMilestoneUnderWay(nowText, g.isAwaitingMilestones ? [] : kept);
  const milestones = g.isAwaitingMilestones ? [] : milestonePath(shown).map((step) => milestoneRow(step, o, items));
  return {
    goal: {
      label: isMet ? MET_LABEL : GOAL_HEADING,
      mark: isMet ? { mark: SUBJECT_MARKS.done.mark, tone: "success" } : null,
      text: g.text,
      isMet,
      was: isWasShown ? g.was : null,
      now: nowText !== null && !isNowSaid && !isMet ? `Now: ${nowText}` : null,
      awaiting: isAwaiting ? AWAITING_TEXT : null,
      milestonesFold: null,
      milestones
    },
    canRestoreGoal: false,
    suggestedGoal
  };
}

// ../hooks/pressed.ts
function offersUndo(c) {
  return c.how === "done" || c.how === "dismissed";
}
function isUndoable(c) {
  return offersUndo(c) && !c.isSentToAgent;
}
function retryOf(id, last) {
  if (!/^[if]\d+$/.test(id))
    return null;
  const step = /^step-(\d+)$/.exec(last.action);
  if (step)
    return { action: "step", id, step: Number(step[1]), label: last.text };
  switch (last.action) {
    case "answer":
      return { action: "answer", id, option: last.text };
    case "explain":
    case "compare":
    case "address":
    case "issue":
    case "discuss":
      return { action: last.action, id };
    default:
      return null;
  }
}
function isRepeatOf(last, action) {
  return last?.action === action && last.kind !== "local" && last.delivery?.state !== "failed";
}
function isBatchedHeld(last) {
  return last?.delivery?.state === "held" && last.delivery.isBatched === true;
}
function isInBatch(last) {
  return isBatchedHeld(last) || last?.parked !== undefined;
}
function heldAnswerCount(lastActions) {
  return Object.values(lastActions).filter(isInBatch).length;
}

// ../hooks/press-reducer.ts
var STALE_TEXT = "This changed before your press. Nothing was sent.";
function noteText() {
  return STALE_TEXT;
}

// ../hooks/timing.ts
var SETTLED_MS = 5120;
var QUEUED_AFTER_MS = 1000;
var COMPARE_LIMIT_MS = 30 * 60000;
var PR_READ_WAIT_MS = 60000;
function isQueuedAt(last, now) {
  return last?.delivery?.state === "queued" && now - last.at >= QUEUED_AFTER_MS;
}
function pendingDeliveryAt(last, now) {
  if (last?.delivery?.state === "held")
    return isBatchedHeld(last) && last.delivery.until <= now ? "batched" : "held";
  if (last?.delivery?.state === "unconfirmed")
    return "unconfirmed";
  if (last?.delivery?.state !== "queued")
    return null;
  return isQueuedAt(last, now) ? "queued" : "sending";
}
var FOLD_QUIET_MS = 1000;
function isListInUseSince(input, at, now) {
  return input !== null && now - input.last < FOLD_QUIET_MS && input.since <= at;
}
var NO_HOLDS = { replies: {}, discarded: {}, shownSince: null, listInput: null };
function isShownSince(at, shownSince) {
  return shownSince !== null && at >= shownSince;
}
function foldDueAt(state, lastTypedMessageAt, settleWindowMs) {
  const windowEndsAt = state.at + settleWindowMs;
  const isTypedSince = lastTypedMessageAt !== null && lastTypedMessageAt > state.at;
  return isTypedSince && !state.canUndo ? Math.min(lastTypedMessageAt, windowEndsAt) : windowEndsAt;
}
function isPressOutSince(pressOutSince, at) {
  return pressOutSince !== null && pressOutSince <= at;
}
function earliestOf(times) {
  const known = times.filter((t) => t !== null);
  return known.length > 0 ? Math.min(...known) : null;
}
function isSendOnItsWay(delivery) {
  return delivery === "held" || delivery === "batched" || delivery === "sending" || delivery === "queued";
}
function isSettledInPlace(state, { shownSince, lastTypedMessageAt, listInput, now, settleWindowMs, undoShown, pressOutSince }, id) {
  const dueAt = foldDueAt(state, lastTypedMessageAt, settleWindowMs);
  const isUndoShown = id !== undefined && (undoShown ?? []).includes(id);
  const isWaiting = now < dueAt || isUndoShown || isSendOnItsWay(state.delivery) || isPressOutSince(pressOutSince, dueAt) || isListInUseSince(listInput, dueAt, now);
  return isShownSince(state.at, shownSince) && isWaiting;
}
function isUndoLeft(at, now, settleWindowMs) {
  return now - at < settleWindowMs;
}
function canUndoClose(closed, at, now, settleWindowMs) {
  return isUndoable(closed) && isUndoLeft(at, now, settleWindowMs);
}
var RUNNING_FRAME_MS = 300;
var RUNNING_PULSE_MS = RUNNING_FRAMES.length * RUNNING_FRAME_MS;

// ../hooks/rows.ts
var OPTIONS_FOLD_AT = 5;
var OPTION_LABEL_CHARS = 32;
var DOT = " · ";
var NEEDS_YOU_GROUPS = [
  { kind: "question", title: "Questions", list: "questions", mark: NEEDS_YOU_MARKS.question },
  { kind: "task", title: "Tasks", list: "tasks", mark: NEEDS_YOU_MARKS.task }
];
function closedRowState(closed, at, now, settleWindowMs, delivery, answer = null) {
  return {
    is: "settled",
    label: outcomeLabel(closed),
    at,
    canUndo: answer?.canUndo === true || canUndoClose(closed, at, now, settleWindowMs),
    offersUndo: answer !== null && answer.undoMs > 0 || offersUndo(closed),
    undoMs: answer?.undoMs ?? SETTLED_MS,
    closedAs: closedState(closed),
    delivery
  };
}
var isTerminalLike = (look) => look === "terminal" || look === "omp";
var ROW_COPY = {
  retry: "Try again",
  send: "Send",
  cancel: "Cancel",
  discard: "Discard",
  clickField: "Click the field to type",
  relevantFile: "Relevant file: ",
  allOptions: (count) => `All ${count} options`,
  undo: "Undo",
  reopen: "Reopen",
  sendAnswers: "Send answers"
};
function optionDescriptionsOf(item, actions) {
  const descriptions = item?.optionDescriptions;
  return actions.flatMap((a) => {
    if (a.press.action !== "answer")
      return [];
    const description = descriptions && Object.hasOwn(descriptions, a.press.option) ? descriptions[a.press.option] : null;
    const reason = item?.rec === a.press.option && item.recReason ? item.recReason : null;
    if (description === null && reason === null)
      return [];
    return [{ label: clipLabel(a.press.option, OPTION_LABEL_CHARS), description, reason, isFolded: a.isFolded }];
  });
}
function replyHint(row, agent) {
  return row.replyKind === "answer" ? "Your answer" : `Your reply to ${agent}`;
}
function actionLabel(action, fits) {
  if (!action.isPrimary)
    return action.label;
  const marked = `${action.label} (recommended)`;
  return fits && !fits(marked) ? action.label : marked;
}
function isWaitingRow(row) {
  return row.state.is === "open";
}
function waitingCount(rows) {
  return rows.filter((r) => r !== undefined && isWaitingRow(r)).length;
}
function isHandedOffDone(row) {
  const f = row.feedback;
  return row.state.is === "handedOff" && (f?.is === "done" || f?.is === "local" && f.result.state === "done");
}
var RUNNING_RESULT = { text: RUNNING_MARK, isRunning: true };
var ASK_MARK = { text: HELD_MARK.mark, isRunning: false, tone: HELD_MARK.tone };
function isSendMoving(delivery) {
  return delivery === "sending" || delivery === "queued" || delivery === "batched";
}
function replyLine(words) {
  return words.replace(/\s+/g, " ").trim();
}
function deliveryLabel(step, label, reply) {
  if (reply !== undefined) {
    const words = replyLine(reply);
    switch (step) {
      case "batched":
        return `Sends with your other answers: ${words}`;
      case "sending":
        return `Sending reply: ${words}`;
      case "queued":
        return `Queued reply: ${words}`;
      case "unconfirmed":
        return `Reply not confirmed: ${words}`;
      case "arrived":
        return `Replied: ${words}`;
    }
  }
  switch (step) {
    case "batched":
      return `Sends with your other answers: ${label}`;
    case "queued":
      return `Queued: ${label}`;
    case "unconfirmed":
      return `Not confirmed: ${label}`;
    default:
      return label;
  }
}
function closedMark(state, delivery) {
  if (isSendMoving(delivery))
    return RUNNING_RESULT;
  return { text: delivery === null ? CLOSED_MARKS[state] : "", isRunning: false };
}
function outcomeLabel(c) {
  return c.askedAs ? "Now a question in Asks" : capitalized(c.outcome);
}

// ../hooks/feedback.ts
function rowFeedbackText(row, look) {
  const f = row.feedback;
  if (!f)
    return null;
  if (!isHandedOffDone(row))
    return feedbackText(f, look);
  return f.is === "done" ? f.label : f.is === "local" ? localText(f.result, look) : feedbackText(f, look);
}
function pressUnderWaySince(f) {
  if (f?.is === "working" || f?.is === "sending")
    return f.at;
  return f?.is === "local" && f.result.state === "pending" ? f.result.at : null;
}
function prTabHoldSince(f) {
  return f?.is === "working" && f.isHandoff === true ? null : pressUnderWaySince(f);
}
function feedbackOf(id, last, note, turns, now, reportedAt) {
  const result = last?.result;
  if (note && now - note.at < SETTLED_MS && note.at >= Math.max(last?.at ?? 0, result?.at ?? 0))
    return { is: "note", note: note.note, at: note.at };
  if (result && (result.state !== "done" || now - result.at < SETTLED_MS))
    return { is: "local", result };
  if (!last || last.kind === "local")
    return null;
  const delivery = last.delivery;
  const pending = last.kind === "handoff" && isBatchedHeld(last) ? "batched" : pendingDeliveryAt(last, now);
  if (pending === "queued" || pending === "unconfirmed" || pending === "batched")
    return {
      is: pending === "batched" ? "queued" : pending,
      label: deliveryLabel(pending, last.text, last.reply),
      at: last.at
    };
  if (delivery?.state === "failed")
    return { is: "notSent", reason: delivery.reason, retry: retryOf(id, last) };
  const isAwaiting = isAwaitingReply(last, turns);
  const isUnreported = last.action === "compare" && !(reportedAt !== undefined && reportedAt >= last.at);
  const isPastLimit = now - last.at >= COMPARE_LIMIT_MS;
  const working = WORKING_LABELS[last.action];
  const isHandoffWorking = last.kind === "handoff" && isPrRowId(id) && last.repliedAt === undefined;
  const isWorking = last.kind === "talk" || isHandoffWorking;
  if (isWorking && working && (isAwaiting || isUnreported && !isPastLimit))
    return {
      is: "working",
      label: working,
      at: last.at,
      ...last.kind === "handoff" ? { isHandoff: true } : {}
    };
  if (pending === "sending")
    return { is: "sending", label: deliveryLabel("sending", last.text, last.reply), at: last.at };
  if (isUnreported)
    return { is: "noComparison", at: last.at };
  if (!isAwaiting && !isPrRowId(id) && isFoldingPress(id, last))
    return { is: "stillOpen", at: last.at };
  const isHandedStep = last.kind === "handoff" && last.action.startsWith("step-");
  return {
    is: "done",
    label: deliveryLabel("arrived", doneLabel(last), last.reply),
    at: last.at,
    ...isHandedStep ? { isHandedStep: true } : {},
    ...STILL_WAITING_AFTER.has(last.action) ? { isStillWaiting: true } : {}
  };
}
function feedbackIn(id, state, last, note, turns, now, reportedAt) {
  if (state.is === "settled")
    return null;
  const f = feedbackOf(id, last, note, turns, now, reportedAt);
  if (state.is !== "held")
    return f;
  const isFailedReply = f?.is === "notSent" && last?.action === "type" && last.at >= state.at;
  return f?.is === "note" || isFailedReply ? f : { is: "closed", label: state.label, at: state.at };
}
function withEdited(f, state, names) {
  const isOpen = state.is === "open" || state.is === "handedOff";
  return names.length === 0 || !isOpen || isPressOut(f) || isFailure(f) ? f : { is: "edited", names: [...names] };
}
function pressFeedbackIn(id, state, last, turns, now, reportedAt) {
  return feedbackIn(id, state, last, undefined, turns, now, reportedAt);
}
var fixLabel = (f) => f.kind === "opportunity" ? "Do it" : "Fix";
var WORKING_LABELS = {
  explain: "Explaining…",
  compare: "Comparing…",
  discuss: "Discussing…",
  "thread-discuss": "Discussing…",
  "thread-draft": "Drafting a reply…",
  "pr-rank-again": "Ranking…",
  "pr-conflicts": "Resolving conflicts…",
  "pr-address-all": "Addressing…",
  "pr-merge": "Merging…",
  "thread-address": "Addressing…",
  "check-fix": "Fixing…"
};
var DONE_LABELS = {
  address: () => "Handed off",
  issue: () => "Asked to file",
  discuss: () => "Discussed",
  explain: () => "Explained",
  compare: () => "Compared",
  dismiss: () => "Dismissed",
  type: () => "Replied",
  "thread-address": () => "Addressed",
  "thread-discuss": () => "Discussed",
  "thread-draft": () => "Drafted a reply",
  "pr-conflicts": () => "Asked to resolve conflicts",
  "pr-merge": () => "Asked to merge",
  "pr-address-all": (text) => text.replace(/^Address\b/, "Addressed"),
  "check-fix": () => "Asked to fix",
  "pr-rank-again": () => "Ranked",
  "send-edits": () => "Sent edits"
};
function doneLabel(last) {
  return DONE_LABELS[last.action]?.(last.text) ?? last.text;
}
var STILL_WAITING_AFTER = new Set(["check-fix"]);
function isFailure(f) {
  return f?.is === "notSent" || f?.is === "local" && f.result.state === "failed";
}
function isPressOut(f) {
  return f?.is === "working" || f?.is === "sending" || f?.is === "queued" || f?.is === "unconfirmed" || f?.is === "local" && f.result.state === "pending";
}
function pressOutAction(last, f) {
  if (!isPressOut(f))
    return null;
  return (f?.is === "local" ? f.result.action : last?.action) ?? null;
}
function outAction(last, f) {
  const action = f?.is === "unconfirmed" ? null : pressOutAction(last, f);
  return action === "type" ? null : action;
}
function isAgain(last, action, isOut) {
  return isRepeatOf(last, action) && (!isOut || last?.isRepeat === true);
}
var runIt = (look) => isTerminalLike(look) ? "Run it in a terminal, or type ! and paste." : "Run it in Terminal.";
var VERBS = {
  open: { pending: "Opening", done: "Opened", failed: "open" },
  copy: { pending: "Copying", done: "Copied", failed: "copy" },
  "refresh-prs": { pending: "Refreshing", done: "Refreshed", failed: "refresh" },
  rerun: { pending: "Starting a re-run of", done: "Started a re-run of", failed: "start a re-run of" }
};
function localText(r, look) {
  const isPrs = r.parts.length > 1 && r.parts.every((p) => p.kind === "open" && p.error === null && /^PR #\d+$/.test(p.name));
  const parts = isPrs ? [{ ...r.parts[0], name: `${r.parts.length} PRs` }] : r.parts;
  if (r.state === "pending")
    return `${parts.map((p) => `${VERBS[p.kind].pending} ${p.name}`).join(DOT)}…`;
  const text = parts.map((p) => p.error === null ? `${VERBS[p.kind].done} ${p.name}` : `Could not ${VERBS[p.kind].failed} ${p.name}: ${p.error}`).join(DOT);
  if (r.state === "failed")
    return text;
  const isCommand = parts.some((p) => p.kind === "copy" && p.isCommand);
  return `${text}${isCommand ? `. ${runIt(look)}` : ""}`;
}
function feedbackText(f, look) {
  switch (f.is) {
    case "note":
      return noteText();
    case "local":
      return f.result.state === "done" ? `✓ ${localText(f.result, look)}` : localText(f.result, look);
    case "sending":
      return f.label;
    case "queued":
      return f.label;
    case "unconfirmed":
      return f.label;
    case "notSent":
      return `Not sent: ${f.reason}`;
    case "done":
      return f.isHandedStep ? `✓ Handed off: ${f.label}` : `✓ ${f.label}`;
    case "working":
      return f.label;
    case "stillOpen":
      return "Still open";
    case "noComparison":
      return "No comparison came back";
    case "closed":
      return f.label;
    case "edited":
      return `✎ Edited ${f.names.join(", ")}`;
  }
}

// ../hooks/pr-fetch.ts
var MAX_PRS = 12;
var CLOSED_PR_REFRESH_MS = 60 * 60000;
var LIMIT_RETRY_MS = 5 * 60000;
function tabPrs(links) {
  const order = links.prOrder;
  const ranked = (order?.refs ?? []).filter((ref) => !links.prs.includes(ref) && !order?.dismissed.includes(ref));
  return [...links.prs, ...ranked];
}
function itemPrSteps(item, prState, linked) {
  const refs = prState.branchRef ? [...linked, prState.branchRef] : linked;
  return prSteps(item, refs.map((ref) => ({ ref, url: prState.views[ref]?.url ?? null })));
}
function isLeftOut(prState, ref) {
  const view = prState.views[ref];
  return view !== undefined && !isKeptPr(view);
}
function splitLinked(prState, links) {
  const ranked = new Set(links.prOrder?.refs ?? []);
  const shown = tabPrs(links).filter((ref) => !isLeftOut(prState, ref));
  const unranked = shown.filter((ref) => !ranked.has(ref));
  const older = unranked.slice(0, Math.max(0, unranked.length - MAX_PRS));
  return { tracked: shown.filter((ref) => !older.includes(ref)), older };
}
function olderPrsText(prState, links) {
  const { older } = splitLinked(prState, links);
  if (older.length === 0)
    return null;
  const numbers = older.map((ref) => `#${parseRef(ref).number}`).reverse();
  return `${older.length} older ${older.length === 1 ? "PR" : "PRs"} not shown: ${numbers.join(", ")}`;
}
function fetchFailureWords(f) {
  switch (f.kind) {
    case "limit":
      return f.resetsAt === null ? "GitHub's limit is used up" : `GitHub's limit resets at ${clockTime(f.resetsAt)}`;
    case "unreachable":
      return "could not reach GitHub";
    case "timed-out":
      return GH_TIMED_OUT_TEXT;
    case "error":
      return f.text;
  }
}
var GH_TIMED_OUT_TEXT = `gh did not answer within ${GH_TIMEOUT_MS / 1000} seconds`;

// ../hooks/pr-press.ts
var RERUN_LABEL = "Re-run";
var PR_FIX_LABELS = {
  "pr-conflicts": "Resolve conflicts",
  "check-fix": "Fix"
};
var PR_READ_FIRST_LABELS = {
  ...PR_FIX_LABELS,
  "check-rerun": RERUN_LABEL,
  "pr-address-all": "Address all",
  "pr-merge": "Merge",
  "thread-address": "Address"
};
function isViewBeforeReply(last, fetchedAt) {
  return last?.repliedAt !== undefined && fetchedAt !== undefined && fetchedAt <= last.repliedAt;
}
function isAwaitingFreshRead(last, fetchedAt, now) {
  return isViewBeforeReply(last, fetchedAt) && now - last.repliedAt < PR_READ_WAIT_MS;
}
function lastPressOf(presses, rowId, fetchedAt) {
  const last = presses.lastActions[rowId];
  const feedback = pressFeedbackIn(rowId, { is: "open" }, last, presses.turns, presses.now);
  const pressing = pressOutAction(last, feedback);
  const out = outAction(last, feedback);
  const isChecking = last?.kind === "handoff" && pressing === null && isAwaitingFreshRead(last, fetchedAt, presses.now);
  return isChecking ? { last, pressing: last.action, out: last.action } : { last, pressing, out };
}
function withOut(row, actions) {
  return actions.map((a) => ({ ...a, isOut: a.press.action === row.out }));
}

// ../hooks/pr-refresh.ts
var PR_REFRESH_LABEL = "Refresh PRs";
function tabWideProblem(prs) {
  if (prs.isGhMissing)
    return "gh was not found";
  if (prs.isGhSignedOut)
    return "gh is not signed in";
  return prs.failure ? fetchFailureWords(prs.failure) : null;
}
function unreadPrs(prs, links) {
  const { tracked } = splitLinked(prs, links);
  const refs = prs.branchRef && !tracked.includes(prs.branchRef) ? [...tracked, prs.branchRef] : tracked;
  return refs.flatMap((ref) => {
    const view = prs.views[ref];
    if (view?.error)
      return [{ ref, why: view.error, hasBlock: true }];
    const why = view ? null : prs.unread?.[ref];
    return why ? [{ ref, why, hasBlock: false }] : [];
  });
}
function refreshProblem(prs, links) {
  const tabWide = tabWideProblem(prs);
  if (tabWide)
    return tabWide;
  const unread = unreadPrs(prs, links);
  const [only] = unread;
  if (!only)
    return null;
  if (unread.length === 1)
    return `#${parseRef(only.ref).number} could not be read${only.hasBlock ? "" : `: ${only.why}`}`;
  const numbers = unread.map((u) => `#${parseRef(u.ref).number}`);
  const last = numbers.pop();
  return `${numbers.join(", ")} and ${last} could not be read`;
}
function prRefreshView(prs, links, presses, shownSince) {
  const problem = refreshProblem(prs, links);
  const row = lastPressOf(presses, PR_REFRESH_ID);
  const feedback = pressFeedbackIn(PR_REFRESH_ID, { is: "open" }, row.last, presses.turns, presses.now);
  const isMadeGood = problem === null && feedback?.is === "local" && feedback.result.state === "failed";
  const isPressShown = feedback !== null && !isMadeGood && row.last !== undefined && (row.pressing !== null || isShownSince(row.last.at, shownSince));
  if (problem === null && !isPressShown)
    return null;
  return {
    text: problem !== null && tabWideProblem(prs) === null ? problem : null,
    actions: problem === null && row.pressing === null ? [] : prRefreshActions(row),
    showsPress: isPressShown
  };
}
function prRefreshActions(row) {
  return withOut(row, [
    { press: { action: "pr-refresh" }, label: PR_REFRESH_LABEL, kind: "local", emphasis: "normal", icon: "retry" }
  ]);
}

// ../hooks/pr-rows.ts
function prThreadId(pr, t) {
  return threadRowId(pr.ref, t.id);
}
function prCheckId(pr, check) {
  return checkRowId(pr.ref, checkKey(check));
}
function threadRowId(ref, thread) {
  return `${ref} thread ${thread}`;
}
function checkRowId(ref, check) {
  return `${ref} check ${check}`;
}
function prMarkId(ref) {
  return `pr:${ref}`;
}
var RANK_AGAIN_ID = "pr:order";
var PR_REFRESH_ID = "pr:refresh";
function threadSentIn(lastActions) {
  return (pr, t) => {
    const last = lastActions[prThreadId(pr, t)];
    return last?.kind === "handoff" && last.delivery?.state !== "failed" && last.at > ((t.reply ?? t).at ?? 0);
  };
}

// ../hooks/saved-check-keys.ts
function savedCheckKey(checks, name) {
  if (checks.some((c) => checkKey(c) === name))
    return name;
  const named = checks.filter((c) => c.name === name);
  return named.length === 1 ? checkKey(named[0]) : name;
}
var CHECK_ROW_ID = /^(\S+) check (.+)$/;
function savedRowId(id, views) {
  const m = CHECK_ROW_ID.exec(id);
  return m ? checkRowId(m[1], savedCheckKey(views[m[1]]?.checks ?? [], m[2])) : id;
}
function withCheckKeys(s, views) {
  const order = s.ledger.prOrder;
  const statuses = order?.statuses;
  const upgradedStatuses = statuses && Object.fromEntries(Object.entries(statuses).map(([ref, status]) => [
    ref,
    { ...status, failing: status.failing.map((name) => savedCheckKey(views[ref]?.checks ?? [], name)) }
  ]));
  return {
    ...s,
    ledger: order ? { ...s.ledger, prOrder: { ...order, statuses: upgradedStatuses } } : s.ledger,
    sent: s.sent.map((x) => x.row === null ? x : { ...x, row: savedRowId(x.row, views) }),
    lastActions: Object.fromEntries(Object.entries(s.lastActions).map(([id, last]) => {
      const upgraded = savedRowId(id, views);
      return [upgraded in s.lastActions ? id : upgraded, last];
    }))
  };
}

// ../hooks/session-files.ts
var NO_PRS = { views: {}, branchRef: null, isFetching: false };
var NO_FAILURE = { lastFailure: null, recoveredAt: null };
var NO_CALL_FAILURES = { ledger: NO_FAILURE, status: NO_FAILURE };
var NO_TURN = { person: null, trigger: null, activity: [], press: null };
function emptySession() {
  return {
    ledger: EMPTY,
    turn: NO_TURN,
    told: TOLD_NOTHING,
    presence: {
      turnsStarted: 0,
      turnsApplied: 0,
      ledgerState: "current",
      hasDroppedReply: false,
      failedAttempts: 0,
      isConversationUnreadable: false,
      isUpdating: false,
      isTurnRunning: false,
      turnStartedAt: null,
      lastReplyAt: null,
      lastTypedMessageAt: null
    },
    place: null,
    pending: [],
    sent: [],
    lastActions: {},
    heldRows: [],
    collapsed: {},
    shownSince: null,
    prViews: NO_PRS,
    stop: null,
    overviewFailure: null,
    callFailures: NO_CALL_FAILURES,
    lastOverviewCallAt: null,
    overviewTurn: 0,
    hostTasks: [],
    dialogQuestions: [],
    toolFields: null,
    openedFiles: {}
  };
}
var SESSION_ID = /^[\w-]{1,100}$/;
var SESSION_FILE = /^[\w-]{1,100}\.json$/;
function sessionFile(sessionId) {
  if (!SESSION_ID.test(sessionId))
    throw new Error(`Not a session id: ${sessionId}`);
  return `${sessionId}.json`;
}
var isSessionFile = (name) => SESSION_FILE.test(name);
function savedToolFields(saved) {
  const isNames = (v) => Array.isArray(v) && v.every((f) => typeof f === "string");
  const fields = saved;
  return fields && isNames(fields.record) && isNames(fields.close) && isNames(fields.order_prs) ? fields : null;
}
function withoutStatedStep(presence) {
  const { statedStep: _statedStep, ...rest } = presence ?? {};
  return rest;
}
function upgradeSession(saved) {
  const views = saved.prViews?.views ?? {};
  return withCheckKeys(sessionFields(saved, views), views);
}
function sessionFields(saved, views) {
  const base = emptySession();
  return {
    ledger: saved.ledger ? { ...base.ledger, ...upgradeLedger({ ...saved.ledger, items: saved.ledger.items ?? [] }) } : base.ledger,
    turn: { ...base.turn, ...saved.turn },
    told: { ...base.told, ...saved.told },
    presence: { ...base.presence, ...withoutStatedStep(saved.presence) },
    place: saved.place ?? null,
    pending: (saved.pending ?? []).map((p) => ({ ...p, ex: { ...p.ex, tasks: p.ex.tasks ?? [] } })),
    sent: (saved.sent ?? []).map((x) => ({
      ...x,
      row: x.row ?? null,
      queuedId: x.queuedId ?? null,
      pressedAt: x.pressedAt ?? null,
      deliveryId: x.deliveryId ?? null,
      phase: x.phase ?? "accepted"
    })),
    lastActions: upgradeLastActions(saved.lastActions ?? {}),
    ...saved.lastHerdrPress && { lastHerdrPress: saved.lastHerdrPress },
    heldRows: saved.heldRows ?? [],
    collapsed: saved.collapsed ?? {},
    shownSince: saved.shownSince ?? null,
    prViews: {
      ...NO_PRS,
      ...saved.prViews,
      views: Object.fromEntries(Object.entries(views).map(([ref, pr]) => [
        ref,
        {
          ...pr,
          isYours: pr.isYours ?? null,
          wasSeenOpen: pr.wasSeenOpen ?? pr.state === "OPEN",
          threads: pr.threads.map((t) => ({
            ...t,
            isLinesChanged: t.isLinesChanged ?? false,
            at: t.at ?? null,
            reply: t.reply && { ...t.reply, at: t.reply.at ?? null }
          }))
        }
      ])),
      isFetching: false
    },
    stop: saved.stop ?? null,
    overviewFailure: saved.overviewFailure ?? null,
    callFailures: { ...NO_CALL_FAILURES, ...saved.callFailures },
    lastOverviewCallAt: saved.lastOverviewCallAt ?? null,
    overviewTurn: saved.overviewTurn ?? 0,
    hostTasks: upgradeHostTasks(saved.hostTasks),
    dialogQuestions: (saved.dialogQuestions ?? []).map((q) => ({ ...q, descriptions: q.descriptions ?? {} })),
    toolFields: savedToolFields(saved.toolFields),
    openedFiles: saved.openedFiles ?? {}
  };
}

// ../hooks/herdr.ts
var STATUS_TOKEN = "inbox";
var STOP_TOKEN = "inbox-stop";
var FOCUS_TOKEN = "inbox-focus";
var COUNT_TOKENS = {
  needsYou: "inbox-needs-you",
  findings: "inbox-findings",
  prs: "inbox-prs"
};
var CLEARED_TOKENS = Object.fromEntries([STATUS_TOKEN, STOP_TOKEN, FOCUS_TOKEN, ...Object.values(COUNT_TOKENS)].map((name) => [name, null]));
var HERDR_FORMAT = 1;
var SESSION_FIELDS = Object.keys(emptySession());

// ../hooks/herdr-press-file.ts
var isRecord = (x) => typeof x === "object" && x !== null && !Array.isArray(x);

// ../hooks/question-history.ts
var DAY_MS2 = 24 * 60 * 60000;
var HISTORY_KEEP_MS = 180 * DAY_MS2;
var BASELINE_MS = 7 * DAY_MS2;
var NOT_AN_ANSWER2 = new RegExp(`^(?:done:|fix sent for |(?:closed by \\w+: )?(?:${OVERTAKEN_OUTCOMES}))`, "i");
function stateFolder(env) {
  const state = env.XDG_STATE_HOME?.trim() || (env.HOME?.trim() ? `${env.HOME.trim()}/.local/state` : "");
  return state ? state.replace(/\/+$/, "") : null;
}

// ../hooks/publish-home.ts
var SHARED_HOSTS = ["claude-code", "codex", "omp"];
function sessionKey(home, sessionId) {
  sessionFile(sessionId);
  if (typeof home === "string")
    return sessionId;
  if (!SHARED_HOSTS.includes(home.host))
    throw new Error(`Not a host: ${home.host}`);
  return `${home.host}-${sessionId}`;
}
var folderOf = (home) => typeof home === "string" ? home : home.shared;
function publishedSessionsFolder(home) {
  return `${folderOf(home)}/inbox/sessions`;
}
function pressFolder(home, sessionId) {
  return `${folderOf(home)}/inbox/presses/${sessionKey(home, sessionId)}`;
}

// ../hooks/all-sessions.ts
var ENDED_KEPT_MS = 7 * 24 * 60 * 60 * 1000;
function sharedHome(env) {
  const folder = stateFolder(env);
  return folder?.startsWith("/") ? folder : null;
}
var isRunning = (envelope, isAlive) => envelope.pid !== undefined && isAlive(envelope.pid);
var isSameSession = (a, b) => b !== null && a.host === b.host && a.sessionId === b.sessionId;
var sharedHomeOf = (home, host) => ({ shared: home, host });
function sharedEnvelope(text, ref) {
  try {
    const e = JSON.parse(text);
    if (!isRecord(e) || e.format !== HERDR_FORMAT || e.sessionId !== ref.sessionId || e.host !== ref.host)
      return null;
    if (typeof e.agent !== "string")
      return null;
    if (typeof e.writtenAt !== "number" || !Number.isFinite(e.writtenAt) || !isRecord(e.session))
      return null;
    const { pid, ...rest } = e;
    const session = upgradeSession(e.session);
    return { ...rest, ...Number.isSafeInteger(pid) && pid > 0 && { pid }, session };
  } catch {
    return null;
  }
}
function sharedFileSession(name) {
  const host = SHARED_HOSTS.find((h) => name.startsWith(`${h}-`));
  const rest = host && name.slice(host.length + 1);
  return host && rest && isSessionFile(rest) ? { host, sessionId: rest.slice(0, -".json".length) } : null;
}
var isSharedFile = (name) => sharedFileSession(name) !== null;
function envelopeIn(read, name) {
  const ref = sharedFileSession(name);
  return (ref && read.find((e) => isSameSession(e, ref))) ?? null;
}
async function sharedFiles(files, home) {
  const folder = publishedSessionsFolder(home);
  const names = await files.list(folder).catch(() => []);
  const read = await Promise.all(names.map(async (name) => {
    const ref = sharedFileSession(name);
    const legacy = isSessionFile(name) ? name.slice(0, -".json".length) : null;
    if (!ref && legacy === null)
      return null;
    const text = await files.read(`${folder}/${name}`).catch(() => null);
    if (text === null)
      return null;
    const envelope = ref && sharedEnvelope(text, ref) || legacy !== null && SHARED_HOSTS.map((host) => sharedEnvelope(text, { host, sessionId: legacy })).find(Boolean);
    if (!envelope)
      return null;
    const isLegacy = !ref || envelope.sessionId !== ref.sessionId || envelope.host !== ref.host;
    const at = isLegacy ? home : sharedHomeOf(home, envelope.host);
    return {
      envelope,
      path: `${folder}/${name}`,
      presses: pressFolder(at, envelope.sessionId),
      legacy: isLegacy
    };
  }));
  return read.filter((f) => f !== null);
}
async function sharedSessions(files, home) {
  return (await sharedFiles(files, home)).flatMap((f) => f.legacy ? [] : [f.envelope]);
}
async function sendPress(files, home, ref, file) {
  const path = `${pressFolder(sharedHomeOf(home, ref.host), ref.sessionId)}/${file.id}.json`;
  const temporary = `${path}.tmp`;
  try {
    await files.write(temporary, JSON.stringify(file));
    await files.move(temporary, path);
  } catch (err) {
    await files.remove(temporary).catch(() => {
      return;
    });
    throw err;
  }
}

// src/tern.ts
import { createInterface } from "node:readline";

// src/field.ts
var clamp = (n, text) => Math.max(0, Math.min(text.length, n));
function wordStart(text, at) {
  let n = at;
  while (n > 0 && /\s/.test(text[n - 1]))
    n--;
  while (n > 0 && !/\s/.test(text[n - 1]))
    n--;
  return n;
}
function wordEnd(text, at) {
  let n = at;
  while (n < text.length && /\s/.test(text[n]))
    n++;
  while (n < text.length && !/\s/.test(text[n]))
    n++;
  return n;
}
var selection = (f) => [Math.min(f.anchor, f.cursor), Math.max(f.anchor, f.cursor)];
var at = (f, cursor, isSelecting = false) => {
  const to = clamp(cursor, f.text);
  return { ...f, cursor: to, anchor: isSelecting ? f.anchor : to };
};
var replaced = (f, from, to, text) => {
  const cursor = from + text.length;
  return { ...f, text: f.text.slice(0, from) + text + f.text.slice(to), cursor, anchor: cursor };
};
function fieldKey(f, key) {
  const { text, cursor } = f;
  const isWord = key.alt === true || key.ctrl === true;
  const isSelecting = key.shift === true;
  const [from, to] = selection(f);
  const hasSelection = from < to;
  switch (key.name) {
    case "left":
      if (hasSelection && !isSelecting && !isWord)
        return at(f, from);
      return at(f, isWord ? wordStart(text, cursor) : cursor - 1, isSelecting);
    case "right":
      if (hasSelection && !isSelecting && !isWord)
        return at(f, to);
      return at(f, isWord ? wordEnd(text, cursor) : cursor + 1, isSelecting);
    case "home":
      return at(f, 0, isSelecting);
    case "end":
      return at(f, text.length, isSelecting);
    case "backspace":
      if (hasSelection)
        return replaced(f, from, to, "");
      if (key.alt)
        return replaced(f, wordStart(text, cursor), cursor, "");
      return cursor > 0 ? replaced(f, cursor - 1, cursor, "") : f;
    case "delete":
      if (hasSelection)
        return replaced(f, from, to, "");
      return cursor < text.length ? replaced(f, cursor, cursor + 1, "") : f;
  }
  if (key.ctrl) {
    if (key.name === "a")
      return at(f, 0);
    if (key.name === "e")
      return at(f, text.length);
    if (key.name === "w")
      return replaced(f, wordStart(text, cursor), cursor, "");
    if (key.name === "u")
      return replaced(f, 0, cursor, "");
    if (key.name === "k")
      return replaced(f, cursor, text.length, "");
    return null;
  }
  if (key.text !== undefined && key.text !== "" && !key.alt)
    return replaced(f, from, to, key.text);
  return null;
}
function fieldEdit(f, edit) {
  if (edit.len !== f.text.length)
    return f;
  const from = clamp(edit.from, f.text);
  const to = Math.max(from, clamp(edit.to, f.text));
  const text = f.text.slice(0, from) + (edit.text ?? "") + f.text.slice(to);
  const cursor = clamp(edit.cursor, text);
  return { ...f, text, cursor, anchor: cursor };
}

// ../hooks/others-presses.ts
var OTHERS_PRESS_WAIT_MS = 60000;
var SENDING_TEXT = "Sending…";
var NOT_DELIVERED_TEXT = "Not delivered yet: that session may be busy";
function pressOthers(pending, target, action, now, pressId) {
  const id = actionId(action.press);
  if (pending.some((p) => p.rowId === target.id && p.action === id && p.outcome === null))
    return null;
  const press = {
    pressId,
    host: target.host,
    sessionId: target.sessionId,
    rowId: target.id,
    itemId: target.itemId,
    action: id,
    label: action.label,
    kind: action.kind,
    isRunning: target.isRunning,
    at: now,
    row: target.row,
    outcome: null
  };
  const sent = { ...action.press, id: target.itemId };
  const file = { format: HERDR_FORMAT, id: pressId, pressedAt: now, press: sent, holds: NO_HOLDS };
  return { file, pending: [...pending, press] };
}
function settleOthers(pending, envelopes, now) {
  return pending.flatMap((p) => {
    if (p.outcome)
      return now - p.outcome.at > SETTLED_MS ? [] : [p];
    const e = envelopes.find((x) => isSameSession(x, p));
    if (!e)
      return [];
    const last = e.lastPress;
    if (last?.id === p.pressId)
      return [{ ...p, outcome: { is: last.outcome, at: now } }];
    if (last && last.id > p.pressId)
      return [{ ...p, outcome: { is: "passed", at: now } }];
    return [p];
  });
}
function failOthers(pending, pressId, why, now) {
  return pending.map((p) => p.pressId === pressId ? { ...p, outcome: { is: "failed", why, at: now } } : p);
}
var done = (p) => doneLabel({ action: p.action, text: p.label });
function othersFeedback(p, own, now) {
  const { outcome } = p;
  if (!outcome) {
    if (!p.isRunning)
      return { is: "queued", label: `${done(p)} once that session opens again`, at: p.at };
    return now - p.at < OTHERS_PRESS_WAIT_MS ? { is: "sending", label: SENDING_TEXT, at: p.at } : { is: "unconfirmed", label: NOT_DELIVERED_TEXT, at: p.at };
  }
  if (outcome.is === "failed")
    return { is: "notSent", reason: outcome.why, retry: null };
  if (outcome.is === "stale")
    return { is: "note", note: "stale", at: outcome.at };
  if (outcome.is === "passed")
    return { is: "unconfirmed", label: `Not confirmed: ${p.label}`, at: outcome.at };
  return own ?? { is: "done", label: done(p), at: outcome.at };
}
var OPEN_SESSION = { label: "Open session", hotkey: "o" };
var shellWord = (word) => /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
function openSessionEffect(e) {
  const { reopen } = e;
  if (!reopen)
    return null;
  if (reopen.kind === "omp-session")
    return { is: "switch", file: reopen.file };
  const command = reopen.argv.map(shellWord).join(" ");
  return { is: "copy", text: e.projectFolder ? `cd ${shellWord(e.projectFolder)} && ${command}` : command };
}
function openSessionResult(effect, at, error) {
  const part = effect.is === "switch" ? { kind: "open", name: "the session", isCommand: false } : { kind: "copy", name: "the command that opens it", isCommand: true };
  const state = error === undefined ? "pending" : error === null ? "done" : "failed";
  return { state, parts: [{ ...part, error: error ?? null }], at };
}

// ../hooks/others-open.ts
function openSessionElsewhere(e) {
  const { reopen } = e;
  if (reopen?.kind !== "omp-session")
    return openSessionEffect(e);
  return openSessionEffect({ ...e, reopen: { kind: "command", argv: ["omp", "--resume", reopen.file] } });
}

// ../hooks/arrivals.ts
var ARRIVAL_TABS = ROW_TABS.map((t) => t.id);

// ../hooks/pr-views.ts
var PR_DISMISSED_LABEL = "Dismissed";
var PR_MERGED_LABEL = "Merged";
var PR_CLOSED_LABEL = "Closed";
function isTracked(prState, links, ref) {
  return splitLinked(prState, links).tracked.includes(ref) || prState.branchRef === ref;
}
function dismissal(lastActions, ref) {
  const mark = lastActions[prMarkId(ref)];
  return mark?.action === "pr-dismiss" ? mark : null;
}
function openPrViews(drawn) {
  return drawn.filter((d) => d.state.is === "open").map((d) => d.pr);
}
function settledPrState(mark, now, settleWindowMs, isUndoOut) {
  const closed = mark.text === PR_MERGED_LABEL ? { how: "update", outcome: PR_MERGED_LABEL } : mark.text === PR_CLOSED_LABEL ? { how: "expired", outcome: PR_CLOSED_LABEL } : { how: "dismissed", outcome: PR_DISMISSED_LABEL };
  const state = closedRowState(closed, mark.at, now, settleWindowMs, null);
  return { ...state, canUndo: isUndoOut || isUndoLeft(mark.at, now, settleWindowMs), offersUndo: true };
}
function drawnPrs(prState, links, lastActions, placing) {
  const { now, settleWindowMs } = placing;
  const ranked = links.prOrder?.refs ?? [];
  const drawn = inPrOrder(Object.values(prState.views), ranked).flatMap((pr) => {
    if (isTracked(prState, links, pr.ref))
      return [{ pr, state: { is: "open" } }];
    const mark = dismissal(lastActions, pr.ref);
    if (mark === null)
      return [];
    const state = settledPrState(mark, now, settleWindowMs, (placing.undoOut ?? []).includes(prMarkId(pr.ref)));
    return isSettledInPlace(state, placing, prMarkId(pr.ref)) ? [{ pr, state }] : [];
  });
  return drawn.map((d) => ({ ...d, isRanked: rankOf(d.pr, ranked) !== null }));
}

// ../hooks/pr-order.ts
var RANK_AGAIN_LABEL = "Rank again";
function prOrderText(order, drawn, now) {
  const isRanking = drawn.some((d) => d.isRanked);
  if (!order || !isRanking)
    return null;
  return `${order.label ?? "Order"}${DOT}set by ${order.by} ${ago(now - order.at)}`;
}
function rankedStatusOf(pr) {
  return {
    status: readiness(pr).status,
    threads: waitingThreads(pr).map((t) => t.id),
    failing: blockingChecks(pr).map(checkKey)
  };
}
function hasChanged(was, is) {
  return is.status !== was.status || is.threads.some((id) => !was.threads.includes(id)) || is.failing.some((name) => !was.failing.includes(name));
}
function changedRankedPrs(order, prs) {
  const statuses = order.statuses ?? {};
  return inPrOrder(prs, order.refs).filter((pr) => {
    const was = statuses[pr.ref];
    return rankOf(pr, order.refs) !== null && was !== undefined && hasChanged(was, rankedStatusOf(pr));
  });
}
function prOrderView(order, drawn, presses, shownSince) {
  const title = prOrderText(order, drawn, presses.now);
  if (!order || title === null)
    return null;
  const count = changedRankedPrs(order, openPrViews(drawn)).length;
  const row = lastPressOf(presses, RANK_AGAIN_ID);
  const last = row.last;
  const isPressShownHere = last !== undefined && (row.pressing !== null || isShownSince(last.at, shownSince));
  const isForThisOrder = last !== undefined && last.at >= order.at;
  const showsPress = row.pressing !== null || isForThisOrder || isPressShownHere && count === 0;
  const isChangedShown = count > 0 || isPressShownHere;
  return {
    title,
    why: order.why,
    changed: isChangedShown ? {
      text: count > 0 ? `${count} ${count === 1 ? "PR" : "PRs"} changed since` : null,
      actions: count > 0 ? prOrderActions(row) : [],
      showsPress
    } : null
  };
}
function prOrderActions(row) {
  return withOut(row, [
    {
      press: { action: "pr-rank-again" },
      label: RANK_AGAIN_LABEL,
      kind: "talk",
      emphasis: "normal",
      hotkey: "g"
    }
  ]);
}

// ../hooks/opened-files.ts
function editedFiles(s, rowId) {
  return (s.openedFiles[rowId] ?? []).filter((f) => f.editedMs !== undefined);
}
function editedNames(s) {
  return Object.fromEntries(Object.keys(s.openedFiles).flatMap((id) => {
    const names = editedFiles(s, id).map((f) => f.name);
    return names.length > 0 ? [[id, names]] : [];
  }));
}

// ../hooks/pr-tab.ts
function finishedTabPrs(prState, links) {
  return splitLinked(prState, links).tracked.filter((ref) => {
    const view = prState.views[ref];
    return view !== undefined && view.state !== "OPEN" && ref !== prState.branchRef;
  });
}
function prClearActions(prState, links) {
  if (finishedTabPrs(prState, links).length === 0)
    return [];
  return [
    {
      press: { action: "pr-clear-finished" },
      label: "Clear merged and closed",
      kind: "mark",
      emphasis: "normal",
      hotkey: "m",
      isOut: false
    }
  ];
}

// ../hooks/action-plan.ts
var CHOICE_KEYS = [..."abcfghilm"];
function showsCompare(item) {
  return item.kind === "question" && item.isDesignChoice === true && item.options.length >= 2;
}
function stepKind(step) {
  return step.step.some((h) => h.kind === "run") ? "handoff" : "local";
}
var FOOTER_ACTIONS = [
  "type",
  "explain",
  "discuss",
  "dismiss",
  "discard",
  "send-answers"
];
var ACTION_KEYS = {
  done: "d",
  address: "a",
  issue: "i",
  type: "t",
  explain: "e",
  compare: "p",
  discuss: "d",
  dismiss: "x",
  discard: "x",
  "send-answers": SEND_ANSWERS_KEY,
  "send-edits": SEND_EDITS_KEY
};
function actionsOf(row, last, state, feedback, isUndoOut = false, heldAnswers = 0, isEdited = false) {
  const { id, item, steps } = row;
  const pressing = pressOutAction(last, feedback);
  const out = outAction(last, feedback);
  const action = (press, label, kind, flags = {}) => {
    const pressAction = actionId(press);
    return {
      press,
      label: press.action !== "type" && isAgain(last, pressAction, pressing === pressAction) ? `${label} again` : label,
      kind,
      emphasis: flags.isPrimary || press.action === "done" || press.action === "address" || press.action === "send-edits" ? "primary" : press.action === "discuss" || press.action === "explain" || press.action === "compare" || press.action === "dismiss" || press.action === "discard" ? "quiet" : "normal",
      ...press.action === "done" ? { icon: "done" } : press.action === "step" && stepIconKind(steps[press.step]) ? { icon: stepIconKind(steps[press.step]) } : {},
      isPrimary: flags.isPrimary ?? false,
      isFolded: flags.isFolded ?? false,
      isFooter: FOOTER_ACTIONS.includes(press.action),
      ...ACTION_KEYS[press.action] ? { hotkey: ACTION_KEYS[press.action] } : {},
      isOut: out === pressAction || press.action === "undo" && isUndoOut
    };
  };
  if (state.is === "settled")
    return state.canUndo || state.offersUndo && isUndoOut ? [action({ action: "undo", id }, ROW_COPY.undo, "view")] : [];
  if (state.is === "held")
    return [
      action({ action: "type", id, text: "" }, "Reply", "handoff"),
      action({ action: "discard", id }, ROW_COPY.discard, "view")
    ];
  const sendAnswers = heldAnswers > 0 ? [action({ action: "send-answers", id }, ROW_COPY.sendAnswers, "handoff")] : [];
  const stepActions = steps.map((s, n) => action({ action: "step", id, step: n, label: s.label }, s.label, stepKind(s)));
  const sendEdits = (kind) => isEdited ? [action({ action: "send-edits", id }, SEND_EDITS_LABEL, kind)] : [];
  if (!item)
    return [
      action({ action: "address", id }, row.finding ? fixLabel(row.finding) : "Fix", "handoff"),
      action({ action: "issue", id }, ISSUE_LABEL, "handoff"),
      action({ action: "type", id, text: "" }, "Reply", "handoff"),
      action({ action: "explain", id }, "Explain", "talk"),
      action({ action: "discuss", id }, "Discuss", "talk"),
      action({ action: "dismiss", id }, "Dismiss", "mark")
    ];
  if (item.kind === "task")
    return [
      ...sendEdits("handoff"),
      ...stepActions,
      action({ action: "done", id }, "Done", "mark"),
      action({ action: "type", id, text: "" }, "Reply", "handoff"),
      action({ action: "explain", id }, "Explain", "talk"),
      action({ action: "dismiss", id }, "Dismiss", "mark"),
      ...sendAnswers
    ];
  const isFolding = item.options.length > OPTIONS_FOLD_AT;
  const options = item.rec && item.options.includes(item.rec) ? [item.rec, ...item.options.filter((o) => o !== item.rec)] : item.options;
  return [
    ...sendEdits("mark"),
    ...options.map((option, n) => action({ action: "answer", id, option }, clipLabel(option, OPTION_LABEL_CHARS), "mark", {
      isPrimary: option === item.rec,
      isFolded: isFolding && n >= OPTIONS_FOLD_AT - 1
    })),
    ...stepActions,
    action({ action: "type", id, text: "" }, "Reply", "mark"),
    action({ action: "explain", id }, "Explain", "talk"),
    ...showsCompare(item) ? [action({ action: "compare", id }, "Compare", "talk")] : [],
    action({ action: "dismiss", id }, "Dismiss", "mark"),
    ...sendAnswers
  ];
}
function rowKeyPlan(r, isAllShown) {
  const shown = r.actions.filter((a) => isAllShown || !a.isFolded);
  const folded = r.actions.length - shown.length;
  const lastOption = shown.map((a) => a.press.action).lastIndexOf("answer");
  const keys = [];
  const retry = r.feedback?.is === "notSent" ? r.feedback.retry : null;
  if (retry) {
    const kind = r.actions.find((a) => actionId(a.press) === actionId(retry))?.kind ?? "talk";
    keys.push({ slot: "retry", press: retry, kind, label: ROW_COPY.retry, emphasis: "normal", icon: "retry" });
  }
  let letters = 0;
  for (const [n, a] of shown.entries()) {
    const { press } = a;
    if (press.action === "answer" || press.action === "step") {
      const hotkey = letters < CHOICE_KEYS.length ? { hotkey: CHOICE_KEYS[letters++] } : {};
      keys.push({ slot: "choice", action: { ...a, press }, ...hotkey });
      if (n === lastOption && folded > 0)
        keys.push({
          slot: "allOptions",
          count: r.actions.filter((x) => x.press.action === "answer").length,
          label: ROW_COPY.allOptions(r.actions.filter((x) => x.press.action === "answer").length),
          emphasis: "quiet"
        });
    } else if (a.hotkey && !a.isFooter)
      keys.push({ slot: "action", action: a, hotkey: a.hotkey });
  }
  return keys;
}
function footerActions(r) {
  return r.actions.filter((a) => a.isFooter && a.hotkey).sort((a, b) => FOOTER_ACTIONS.indexOf(a.press.action) - FOOTER_ACTIONS.indexOf(b.press.action)).map((a) => ({ slot: "action", action: a, hotkey: a.hotkey }));
}

// ../hooks/earlier-answers.ts
var STOP_WORDS2 = new Set(`a an the and or of to in on for with at by from into onto is are was were be been being it its this that these
those i you we he she they me my your our their them as if then than so do does did done can could should would will
shall may might must not no yes now still also just again already instead yet any all some each per via up out over
about after before when while which what who whom why how where whether there here let lets get got have has had
pr prs`.split(/\s+/));
var DAY_MS3 = 24 * 60 * 60000;
function agoText(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60)
    return minutes === 1 ? "a minute ago" : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24)
    return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.round(ms / DAY_MS3);
  return days === 1 ? "yesterday" : `${days} days ago`;
}
function earlierLineOf(earlier, now) {
  if (!earlier?.isShown)
    return null;
  const where = earlier.repo ? `, in ${earlier.repo},` : "";
  return {
    lead: "You answered ",
    answer: earlier.answer,
    rest: ` ${agoText(now - earlier.at)}${where} to “${earlier.ask}”`
  };
}
function earlierLineText(line) {
  return `${line.lead}${line.answer}${line.rest}`;
}

// ../hooks/view.ts
var HOLDS_UP_TEXT = "Holds up";
function needsYouOrder(ledger) {
  const newestReplyFirst = (kind) => ledger.items.filter((i) => i.kind === kind).sort((a, b) => b.turn - a.turn);
  return { questions: newestReplyFirst("question"), tasks: newestReplyFirst("task") };
}
function heldSubjectsOf(o, askId) {
  const milestones = o?.goal && !o.goal.isAwaitingMilestones ? o.milestones : [];
  const linkable = [...o?.subjects ?? [], ...milestones];
  return (o?.askSubjects[askId] ?? []).flatMap((id) => linkable.filter((s) => s.id === id && isOpen(s)));
}
function inboxView({
  ledger,
  lastActions,
  notes,
  turns,
  extraSteps,
  settleWindowMs,
  status,
  now,
  replies,
  discarded,
  shownSince,
  lastTypedMessageAt,
  listInput,
  undoShown,
  undoOut = [],
  collapsed = [],
  edited = {}
}) {
  const isFindingId = (id) => ledger.findings.some((f) => f.id === id) || ledger.closedFindings.some((f) => f.id === id);
  const isItemId = (id) => ledger.items.some((i) => i.id === id) || ledger.closed.some((c) => c.id === id);
  const pressOutSinceWhere = (isOnTab) => earliestOf(Object.entries(lastActions).map(([id, last]) => isOnTab(id) ? pressUnderWaySince(feedbackOf(id, last, undefined, turns, now)) : null));
  const placingOn = (pressOutSince) => ({
    shownSince,
    lastTypedMessageAt,
    listInput,
    now,
    settleWindowMs,
    undoShown,
    pressOutSince
  });
  const placingFor = {
    needsYou: placingOn(pressOutSinceWhere(isItemId)),
    findings: placingOn(pressOutSinceWhere(isFindingId))
  };
  const isInPlace = (id, at, canUndo, last) => isSettledInPlace({ at, canUndo, delivery: pendingDeliveryAt(last, now) }, isFindingId(id) ? placingFor.findings : placingFor.needsYou, id);
  const pressedSend = (c) => {
    const last = lastActions[c.id];
    return (c.how === "answered" || c.how === "done") && last?.kind === "mark" && last.at === closedAt(c) ? last : undefined;
  };
  const isOpen = (id) => ledger.items.some((i) => i.id === id) || ledger.findings.some((f) => f.id === id);
  const replyAfter = (c) => {
    const last = lastActions[c.id];
    return last?.action === "type" && last.at >= closedAt(c) && last.delivery?.state !== "failed" && isInPlace(c.id, last.at, false, last) ? last : null;
  };
  const isPressedAnswer = (c) => c.how === "answered" && lastActions[c.id]?.kind === "mark" && lastActions[c.id]?.at === closedAt(c);
  const isOwnClose = (c) => c.how === "done" || c.how === "dismissed" || isPressedAnswer(c);
  const answerUndo = (c) => {
    if (!isPressedAnswer(c))
      return null;
    const last = lastActions[c.id];
    return { undoMs: last.undoMs ?? SETTLED_MS, canUndo: last.delivery?.state === "held" && last.delivery.until > now };
  };
  const isHeld = (c) => {
    const since = replies[c.id];
    return since !== undefined && since <= closedAt(c) && !isOwnClose(c);
  };
  const isDiscarded = (c) => (discarded[c.id] ?? -Infinity) >= closedAt(c);
  const isPlaced = (c) => {
    const at = closedAt(c);
    return replyAfter(c) !== null || !isDiscarded(c) && (isHeld(c) || isInPlace(c.id, at, answerUndo(c)?.canUndo === true || canUndoClose(c, at, now, settleWindowMs), pressedSend(c)));
  };
  const placedItems = new Map(ledger.closed.filter((d) => d.item && !isOpen(d.id) && isPlaced(d)).map((d) => [d.id, d]));
  const isFixSettled = (id) => {
    const last = lastActions[id];
    return isFixSent(last) && !isInPlace(id, last.at, isUndoLeft(last.at, now, settleWindowMs), last);
  };
  const placedFindings = new Map(ledger.closedFindings.filter((f) => !isOpen(f.id) && !isFixSettled(f.id) && isPlaced(f)).map((f) => [f.id, f]));
  const placed = [...placedFindings.keys()].reduce(reopenFinding, [...placedItems.keys()].reduce(reopenItem, ledger));
  const { questions, tasks } = needsYouOrder(placed);
  const numbers = questionNumbers(ledger, ledger.turn + 1);
  const stateOf = (id) => {
    const closed = placedItems.get(id) ?? placedFindings.get(id);
    if (closed) {
      const at = closedAt(closed);
      const reply = replyAfter(closed);
      if (reply)
        return {
          is: "settled",
          label: doneLabel(reply),
          at: reply.at,
          canUndo: false,
          offersUndo: false,
          undoMs: SETTLED_MS,
          delivery: pendingDeliveryAt(reply, now),
          closedAs: closedState(closed),
          ...reply.reply !== undefined ? { reply: reply.reply } : {}
        };
      if (isHeld(closed))
        return { is: "held", label: heldLabel(closed), at };
      return closedRowState(closed, at, now, settleWindowMs, "doneNotification" in closed && closed.doneNotification?.error !== undefined ? { error: closed.doneNotification.error, canUndo: isUndoable(closed) } : pendingDeliveryAt(pressedSend(closed), now), answerUndo(closed));
    }
    const last = lastActions[id];
    const sent = ledger.findings.find((f) => f.id === id);
    if (sent && isFixSent(last))
      return {
        is: "settled",
        label: fixLabel(sent),
        at: last.at,
        canUndo: isUndoLeft(last.at, now, settleWindowMs),
        offersUndo: true,
        undoMs: SETTLED_MS,
        delivery: pendingDeliveryAt(last, now),
        closedAs: "handled"
      };
    if (last?.delivery?.state === "held" && ledger.items.some((i) => i.id === id)) {
      const canUndo = last.delivery.until > now;
      if (!last.undoMs || !isInPlace(id, last.at, canUndo, last))
        return { is: "handedOff" };
      return {
        is: "settled",
        label: last.reply === undefined ? last.text : doneLabel(last),
        at: last.at,
        canUndo,
        offersUndo: true,
        undoMs: last.undoMs,
        delivery: pendingDeliveryAt(last, now),
        closedAs: "handled",
        ...last.reply !== undefined ? { reply: last.reply } : {}
      };
    }
    return isHandedOff(last, turns) ? { is: "handedOff" } : { is: "open" };
  };
  const heldAnswers = heldAnswerCount(lastActions);
  const rowOf = (row) => {
    const state = stateOf(row.id);
    const last = lastActions[row.id];
    const names = edited[row.id] ?? [];
    const feedback = withEdited(feedbackIn(row.id, state, last, notes[row.id], turns, now, row.item?.reportedAt), state, names);
    const actions = actionsOf(row, last, state, pressFeedbackIn(row.id, state, last, turns, now, row.item?.reportedAt), undoOut.includes(row.id), heldAnswers, names.length > 0);
    const held = state.is === "open" ? heldSubjectsOf(ledger.overview, row.id) : [];
    return {
      ...row,
      state,
      feedback,
      actions,
      optionDescriptions: optionDescriptionsOf(row.item, actions),
      holdsUpLine: held.length > 0 ? `${HOLDS_UP_TEXT} ${held.map((s) => s.name).join(", ")}` : null,
      contextLine: state.is === "open" ? row.item?.context ?? row.item?.said ?? null : null,
      earlierLine: state.is === "open" ? earlierLineOf(row.item?.earlier, now) : null
    };
  };
  const itemRow = (item) => {
    const n = numbers.get(item.id);
    return rowOf({
      id: item.id,
      type: item.kind,
      number: n ?? null,
      title: item.ask,
      at: item.at,
      detail: null,
      fileName: null,
      replyKind: item.kind === "question" ? "answer" : "reply",
      item,
      finding: null,
      steps: stepsOf(item, extraSteps[item.id] ?? [])
    });
  };
  const questionRows = questions.map(itemRow);
  const taskRows = tasks.map(itemRow);
  const counted = [...questionRows, ...taskRows].filter(isWaitingRow);
  const kinds = Object.keys(FINDING_GROUPS);
  const byGroup = (a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind);
  const findingRows = [...placed.findings].filter((f) => !isFixSettled(f.id)).reverse().sort(byGroup).map((finding) => rowOf({
    id: finding.id,
    type: "finding",
    number: null,
    title: finding.title,
    at: finding.at,
    detail: finding.detail,
    fileName: finding.path ? baseName(finding.path) : null,
    replyKind: "reply",
    item: null,
    finding,
    steps: []
  }));
  const held = new Set([...questionRows, ...taskRows, ...findingRows].filter((r) => r.state.is === "held").map((r) => r.id));
  const closed = [...ledger.closed].filter((d) => !held.has(d.id)).reverse().map((d) => {
    const delivery = d.doneNotification?.error !== undefined ? { error: d.doneNotification.error, canUndo: isUndoable(d) } : (d.how === "answered" || d.how === "done") && lastActions[d.id]?.kind === "mark" && lastActions[d.id]?.at === d.at ? pendingDeliveryAt(lastActions[d.id], now) : null;
    return { ...d, outcomeLabel: outcomeLabel(d), delivery, mark: closedMark(closedState(d), delivery) };
  });
  const fixesSent = ledger.findings.filter((f) => isFixSent(lastActions[f.id])).map((f) => {
    const outcome = fixLabel(f);
    const delivery = pendingDeliveryAt(lastActions[f.id], now);
    return {
      ...f,
      how: "answered",
      outcome,
      outcomeLabel: outcomeLabel({ ...f, outcome }),
      closedAt: lastActions[f.id].at,
      delivery,
      mark: closedMark(closedState({ how: "answered", outcome }), delivery)
    };
  });
  return {
    needsYou: {
      count: counted.length,
      questions: questionRows,
      tasks: taskRows,
      closed: { questions: closed.filter((d) => d.kind === "question"), tasks: closed.filter((d) => d.kind === "task") },
      pressOutSince: placingFor.needsYou.pressOutSince,
      heldAnswers
    },
    findings: {
      count: findingRows.filter(isWaitingRow).length,
      pressOutSince: placingFor.findings.pressOutSince,
      rows: findingRows,
      closed: [
        ...ledger.closedFindings.filter((f) => !held.has(f.id)).map((f) => ({ ...f, outcomeLabel: outcomeLabel(f), delivery: null, mark: closedMark(closedState(f), null) })),
        ...fixesSent
      ].sort((a, b) => b.closedAt - a.closedAt)
    },
    status,
    collapsed
  };
}
function heldLabel(c) {
  if (c.how === "answered")
    return `Answered: ${c.outcome}`;
  return c.how === "claude" ? capitalized(c.outcome) : `Closed: ${c.outcome}`;
}
var NEXT_TRY = " It tries again after the next reply.";
var FAILED_UPDATE_TEXT = {
  waiting: `The inbox couldn't update from the agent's last reply. Questions, tasks and findings from it may be missing.${NEXT_TRY}`,
  "failed-again": `The inbox couldn't update from the agent's recent replies, even on a retry. Questions, tasks and findings from them may be missing.${NEXT_TRY}`,
  unreadable: `The inbox couldn't read this conversation. Questions, tasks and findings from the agent's last reply may be missing.${NEXT_TRY}`
};
function perTurnStatus(recovery) {
  const error = recovery === "none" || recovery === "retrying" ? null : FAILED_UPDATE_TEXT[recovery];
  return { isRetrying: recovery === "retrying", error };
}

// ../hooks/collapse.ts
var latest = (...times) => Math.max(-Infinity, ...times.filter((t) => typeof t === "number"));
function newsByRow({ ledger, prViews, lastActions }) {
  const pressed = (id) => lastActions[id]?.at;
  const prs = Object.values(prViews.views);
  const timed = (at, untimedUrl = null) => ({ at, untimedUrl, waiting: [] });
  return new Map([
    ...ledger.items.map((i) => [i.id, timed(latest(i.reportedAt, pressed(i.id)))]),
    ...ledger.findings.map((f) => [f.id, timed(latest(f.reopenedAt, pressed(f.id)))]),
    ...prs.flatMap((pr) => waitingThreads(pr).map((t) => {
      const id = prThreadId(pr, t);
      const untimedUrl = t.reply && t.reply.at === null ? t.reply.url : null;
      return [id, timed(latest(t.reply?.at, pressed(id)), untimedUrl)];
    })),
    ...prs.flatMap((pr) => blockingChecks(pr).map((c) => {
      const id = prCheckId(pr, c);
      const untimedUrl = c.finishedAt === undefined ? c.url ?? "" : null;
      return [id, timed(latest(c.finishedAt, pressed(id)), untimedUrl)];
    })),
    ...[...waitingUnderParents(ledger)].map(([id, waiting]) => [id, { at: -Infinity, untimedUrl: null, waiting }])
  ]);
}
var isUnchanged = (news, c) => news !== undefined && news.at <= c.at && news.untimedUrl === (c.untimedUrl ?? null) && news.waiting.every((id) => c.waiting?.includes(id));
function collapsedRows(s) {
  const news = newsByRow(s);
  return Object.entries(s.collapsed ?? {}).flatMap(([id, c]) => isUnchanged(news.get(id), c) ? [id] : []);
}

// ../hooks/status-page.ts
var STATUS_FAILED = "The inbox couldn't update this page from one of the agent's replies. What changed in that reply may be missing. It reads the conversation again after the next reply.";
var OTHER_WORK = "Other work";
var NEW_CLOSED_ROWS = 2;
var STATUS_PLACES = ["held", "working", "waits-on-other", "queued", "closed"];
function statusPage(s, now) {
  const o = s.ledger.overview;
  const look = o?.lastLookAt ?? null;
  const subjects = (o?.subjects ?? []).filter((x) => x.into === null);
  const isNew = (x) => o === null || !isSubjectSeen(o, x);
  const heldIds = new Set(s.ledger.items.flatMap((i) => o?.askSubjects[i.id] ?? []));
  const isHeld = (x) => isOpen(x) && heldIds.has(x.id);
  const oldestAskOf = (x) => isHeld(x) ? oldestAsk(s.ledger.items, o?.askSubjects ?? {}, x.id) : null;
  const placeOf = (x) => isHeld(x) ? "held" : x.status === "done" || x.status === "dropped" ? "closed" : x.status;
  const pageOrder = (x, y) => STATUS_PLACES.indexOf(placeOf(x)) - STATUS_PLACES.indexOf(placeOf(y)) || y.changedAt - x.changedAt;
  const goalParts = goalPage(o, s.ledger.items);
  const milestoneIds = new Set((goalParts.goal?.milestones ?? []).map((m) => m.id));
  const servedBy = (x) => o?.goal ? o.serves[x.id] : undefined;
  const milestoneOf = (x) => {
    const to = servedBy(x);
    return to !== undefined && milestoneIds.has(to) ? to : null;
  };
  const hasMilestones = milestoneIds.size > 0;
  const isUnneeded = (x) => servedBy(x) === "none";
  const isOther = (x) => isUnneeded(x) || hasMilestones && milestoneOf(x) === null;
  const running = (o?.children ?? []).filter((c) => isChildShown(c, now, look)).sort((x, y) => (y.lastActivityAt ?? y.startedAt) - (x.lastActivityAt ?? x.startedAt));
  const hasChildRow = (x) => running.some((c) => c.subjectId === x.id);
  const unseenClosedOf = (part) => part.filter((x) => !isOpen(x) && isNew(x)).sort((x, y) => (y.closedAt ?? 0) - (x.closedAt ?? 0));
  const needed = subjects.filter((x) => !isUnneeded(x));
  const main = needed.filter((x) => !isOther(x));
  const other = subjects.filter(isOther);
  const canFold = (x) => !isHeld(x) && !isNew(x) && !hasChildRow(x);
  const laterIds = new Set((goalParts.goal?.milestones ?? []).filter((m) => m.place === "later").map((m) => m.id));
  const isFoldedUnderLater = (x) => laterIds.has(milestoneOf(x) ?? "") && canFold(x);
  const open = needed.filter((x) => isOpen(x) && !isFoldedUnderLater(x)).sort(pageOrder);
  const foldable = open.filter(canFold);
  const folded = foldable.slice(Math.max(0, OPEN_SUBJECTS - (open.length - foldable.length)));
  const split = (part, isLater = false) => {
    const unseenClosed = unseenClosedOf(part);
    const newClosed = unseenClosed.slice(0, NEW_CLOSED_ROWS);
    const isFoldedOpen = (x) => isOpen(x) && (folded.includes(x) || isLater && canFold(x));
    return {
      shown: [...part.filter((x) => isOpen(x) && !isFoldedOpen(x)), ...newClosed].sort(pageOrder),
      newClosed,
      named: unseenClosed.slice(NEW_CLOSED_ROWS),
      foldedOpen: part.filter(isFoldedOpen),
      foldedDone: part.filter((x) => x.status === "done" && !isNew(x))
    };
  };
  const top = split(main.filter((x) => milestoneOf(x) === null));
  const underMilestones = (goalParts.goal?.milestones ?? []).map((m) => split(main.filter((x) => milestoneOf(x) === m.id), m.place === "later"));
  const otherUnseenClosed = unseenClosedOf(other);
  const otherNewClosed = otherUnseenClosed.slice(0, NEW_CLOSED_ROWS);
  const isOtherFolded = (x) => !isOpen(x) ? x.status === "done" && !isNew(x) : isUnneeded(x) ? !isHeld(x) && !isNew(x) && !hasChildRow(x) : folded.includes(x);
  const otherFolded = other.filter(isOtherFolded);
  const otherShown = [...other.filter((x) => isOpen(x) && !otherFolded.includes(x)), ...otherNewClosed].sort(pageOrder);
  const shownIds = new Set([...top.shown, ...underMilestones.flatMap((p) => p.shown), ...otherShown].map((x) => x.id));
  const ctx = {
    isNew,
    isHeld,
    oldestAskOf,
    items: s.ledger.items,
    running,
    isTurnRunning: s.presence.isTurnRunning,
    now
  };
  const foldCtx = { ...ctx, running: [] };
  const openFold = (prefix, foldedOpen, depth) => foldedOpen.length === 0 ? [] : [
    {
      kind: "fold",
      id: `${prefix}open`,
      depth,
      ...SUBJECT_MARKS.queued,
      text: `${foldedOpen.length} more`,
      subjectIds: []
    }
  ];
  const doneFold = (prefix, done, newClosed, depth, settled) => done.length + settled.length === 0 ? [] : [
    {
      kind: "done-fold",
      id: `${prefix}done`,
      depth,
      text: `${done.length + settled.length}${newClosed.some((x) => x.status === "done") ? " more" : ""} done`,
      rows: [
        ...partRows([...done].sort(pageOrder), foldCtx, depth + 1),
        ...settled.map((c) => childRow(c, null, depth + 1))
      ]
    }
  ];
  const foldedPart = (prefix, p, depth, settled = []) => [
    ...partRows(p.shown, ctx, depth, openFold(prefix, p.foldedOpen, depth), namedFolds(prefix, p.named, depth)),
    ...doneFold(prefix, p.foldedDone, p.newClosed, depth, settled)
  ];
  const settled = (o?.children ?? []).filter((c) => isChildSettled(c, now, look) && !o?.subjects.some((x) => x.id === c.subjectId)).sort((x, y) => (y.endedAt ?? 0) - (x.endedAt ?? 0));
  const loose = running.filter((c) => c.subjectId === null || !shownIds.has(c.subjectId)).map((c) => {
    const x = subjects.find((y) => y.id === c.subjectId);
    return { child: c, milestoneId: x === undefined ? null : milestoneOf(x) };
  });
  const looseRows = (milestoneId, depth) => loose.filter((l) => l.milestoneId === milestoneId).map((l) => childRow(l.child, null, depth));
  const otherCounts = countsByMark(otherFolded.filter((x) => isOpen(x) && isUnneeded(x)));
  const afterOtherOpen = [
    ...openFold("other-", otherFolded.filter((x) => isOpen(x) && !isUnneeded(x)), 0),
    ...otherCounts.length === 0 ? [] : [{ kind: "counts", id: "other-counts", depth: 0, counts: otherCounts }]
  ];
  const otherRows = [
    ...hasMilestones ? looseRows(null, 0) : [],
    ...partRows(otherShown, ctx, 0, afterOtherOpen, namedFolds("other-", otherUnseenClosed.slice(NEW_CLOSED_ROWS), 0)),
    ...doneFold("other-", otherFolded.filter((x) => x.status === "done"), otherNewClosed, 0, hasMilestones ? settled : [])
  ];
  const head = o?.head ? { title: o.head.title, description: o.head.description || null } : null;
  const g = goalParts.goal;
  const isHeadApart = head !== null && (g === null || g.isMet);
  const listRows = [
    ...hasMilestones ? [] : looseRows(null, 0),
    ...foldedPart("", top, 0, hasMilestones ? [] : settled),
    ...otherRows.length > 0 ? [
      { kind: "part", id: "other", depth: 0, text: OTHER_WORK, description: null, isTitle: false },
      ...otherRows
    ] : []
  ];
  const headPart = isHeadApart && head ? [{ kind: "part", id: "head", depth: 0, text: head.title, description: head.description, isTitle: true }] : [];
  const rows = [
    ...headPart,
    ...headPart.length > 0 && listRows[0]?.id === "other" ? listRows.slice(1) : listRows
  ];
  const isWorkClosed = (m, p) => p.foldedOpen.length === 0 && !p.shown.some(isOpen) && !running.some((c) => isChildRunning(c, now) && (p.shown.some((x) => x.id === c.subjectId) || loose.some((l) => l.child === c && l.milestoneId === m.id)));
  const workCount = (p) => p.shown.length + p.named.length + p.foldedOpen.length + p.foldedDone.length;
  const isAllSeen = (m, p) => p.shown.length + p.named.length + p.foldedOpen.length === 0 && !loose.some((l) => l.milestoneId === m.id);
  const withRows = (m, p) => {
    const rows = [...looseRows(m.id, 1), ...foldedPart(`${m.id}-`, p, 1)];
    const changedAt = o?.milestones.find((x) => x.id === m.id)?.changedAt ?? Infinity;
    const isShrunk = m.place === "done" && look !== null && changedAt <= look && isAllSeen(m, p);
    return isShrunk ? {
      ...m,
      text: null,
      isMuted: true,
      foldId: p.foldedDone.length > 0 ? `${m.id}-done` : null,
      rows: partRows([...p.foldedDone].sort(pageOrder), foldCtx, 1)
    } : {
      ...m,
      rows,
      foldCount: rows.length === 0 ? 0 : workCount(p) + loose.filter((l) => l.milestoneId === m.id).length
    };
  };
  const goal = g && {
    ...g,
    milestonesFold: o?.goal ? metMilestonesFold(o.goal, g.milestones, (m) => isWorkClosed(m, underMilestones[g.milestones.indexOf(m)])) : null,
    milestones: g.milestones.map((m, n) => withRows(m, underMilestones[n]))
  };
  return {
    isEmpty: head === null && rows.length === 0 && goal === null && !goalParts.canRestoreGoal,
    head,
    ...goalParts,
    goal,
    rows,
    error: s.overviewFailure ? STATUS_FAILED : null
  };
}

// ../hooks/session-view.ts
var PRESS_TIMEOUT_MS = 60000;
function withoutStaleResult(last, now) {
  if (last.result?.state !== "pending" || now - last.result.at <= PRESS_TIMEOUT_MS)
    return last;
  const { result: _result, ...rest } = last;
  return rest;
}
function withoutStalePending(lastActions, now) {
  return Object.fromEntries(Object.entries(lastActions).map(([id, last]) => [id, withoutStaleResult(last, now)]));
}
function updateRecovery(s) {
  const { presence } = s;
  if (presence.ledgerState !== "failed")
    return "none";
  if (presence.isUpdating)
    return "retrying";
  if (s.pending.length === 0 && presence.isConversationUnreadable)
    return "unreadable";
  return presence.failedAttempts > 1 ? "failed-again" : "waiting";
}
function sessionView(s, now, settleWindowMs, holds = NO_HOLDS, notes = {}) {
  const l = s.ledger;
  const lastActions = withoutStalePending(s.lastActions, now);
  const inbox = inboxView({
    ledger: l,
    lastActions,
    notes,
    turns: s.presence,
    extraSteps: Object.fromEntries(l.items.map((item) => [item.id, itemPrSteps(item, s.prViews, tabPrs(l))])),
    settleWindowMs,
    status: perTurnStatus(updateRecovery(s)),
    now,
    ...holds,
    lastTypedMessageAt: s.presence.lastTypedMessageAt,
    collapsed: collapsedRows(s),
    edited: editedNames(s)
  });
  return {
    ...inbox,
    lastActions,
    turns: { turnsStarted: s.presence.turnsStarted, turnsApplied: s.presence.turnsApplied },
    prs: prTabOf(s, lastActions, now, holds, settleWindowMs),
    statusPage: statusPage(s, now)
  };
}
function prTabOf(s, lastActions, now, { shownSince, listInput, undoShown, undoOut }, settleWindowMs) {
  const pressOutSince = earliestOf(Object.entries(lastActions).map(([id, last]) => isPrRowId(id) ? prTabHoldSince(feedbackOf(id, last, undefined, s.presence, now)) : null));
  const drawn = drawnPrs(s.prViews, s.ledger, lastActions, {
    shownSince,
    lastTypedMessageAt: s.presence.lastTypedMessageAt,
    listInput,
    now,
    settleWindowMs,
    undoShown,
    undoOut,
    pressOutSince
  });
  const isSent = threadSentIn(lastActions);
  return {
    drawn,
    branchRef: s.prViews.branchRef,
    count: drawn.filter((d) => d.state.is === "open" && prNeedsYou(d.pr, isSent)).length,
    olderText: olderPrsText(s.prViews, s.ledger),
    order: prOrderView(s.ledger.prOrder, drawn, { lastActions, turns: { turnsStarted: s.presence.turnsStarted, turnsApplied: s.presence.turnsApplied }, now }, shownSince),
    isGhSignedOut: s.prViews.isGhSignedOut === true,
    failure: s.prViews.failure ?? null,
    refresh: prRefreshView({ ...s.prViews, isGhMissing: s.prViews.isGhMissing === true }, s.ledger, { lastActions, turns: { turnsStarted: s.presence.turnsStarted, turnsApplied: s.presence.turnsApplied }, now }, shownSince),
    clear: prClearActions(s.prViews, s.ledger),
    pressOutSince
  };
}

// ../hooks/all-sessions-view.ts
var oneLine = (text) => text.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
function placeParts(e) {
  const folder = e.session.place?.folder || e.projectFolder || "";
  const folderName = folder.split("/").filter(Boolean).at(-1) ?? "";
  return [folderName, e.session.place?.branch ?? ""].map(oneLine).filter(Boolean);
}
function sessionLabel(e) {
  const title = oneLine(e.session.ledger.overview?.head?.title ?? "");
  const parts = [...placeParts(e), title].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : `${e.agent} session`;
}
function placeLabel(e) {
  const parts = placeParts(e);
  return parts.length > 0 ? parts.join(" · ") : sessionLabel(e);
}
function sessionAbout(e) {
  const head = e.session.ledger.overview?.head;
  const parts = [head?.title, head?.description].map((t) => oneLine(t ?? "")).filter(Boolean);
  return parts.length > 0 ? parts.join(" — ") : null;
}

// ../hooks/others-tab.ts
var ENDED_TITLE = "Ended sessions";
var ENDED_HINT = "No agent runs these now, so only Dismiss is sent. Open session to answer there.";
var othersGroupId = (s) => `${s.host}:${s.sessionId}`;
var TYPE_ORDER = ["question", "task", "finding"];
function withKept(rows, kept) {
  const out = [...rows];
  for (const k of kept) {
    const rank = TYPE_ORDER.indexOf(k.row.type);
    out.splice(out.findLastIndex((x) => TYPE_ORDER.indexOf(x.row.type) <= rank) + 1, 0, k);
  }
  return out;
}
function groupOf(e, input) {
  const { now, opened = {} } = input;
  const running = isRunning(e, input.isAlive);
  const view = sessionView(e.session, now, input.settleWindowMs);
  const own = [...view.needsYou.questions, ...view.needsYou.tasks, ...view.findings.rows].filter((r) => r.state.is !== "settled");
  const presses = input.presses.filter((p) => isSameSession(p, e)).toSorted((a, b) => a.at - b.at);
  const groupId = othersGroupId(e);
  const openSession = running ? null : openSessionEffect(e);
  const othersRow = (id, itemId, row) => ({
    id,
    host: e.host,
    sessionId: e.sessionId,
    itemId,
    isRunning: running,
    row: { ...row, id },
    openSession
  });
  const rows = own.map((r) => {
    const o = othersRow(`${groupId}/${r.id}`, r.id, r);
    const onRow = presses.filter((p) => p.rowId === o.id);
    const last = onRow.at(-1);
    const actions = (running ? r.actions : r.actions.filter((a) => a.press.action === "dismiss")).map((a) => ({
      ...a,
      isOut: a.isOut || onRow.some((p) => p.outcome === null && p.action === actionId(a.press))
    }));
    const feedback = last ? othersFeedback(last, r.feedback, now) : r.feedback;
    return { ...o, row: { ...o.row, feedback, actions, optionDescriptions: running ? r.optionDescriptions : [] } };
  });
  const latest = new Map(presses.filter((p) => !rows.some((r) => r.id === p.rowId)).map((p) => [p.rowId, p]));
  const kept = [...latest.values()].map((p) => {
    const o = othersRow(p.rowId, p.itemId, p.row);
    return { ...o, row: { ...o.row, feedback: othersFeedback(p, null, now), actions: [], optionDescriptions: [] } };
  });
  const all = withKept(rows, kept).map((r) => opened[r.id] ? { ...r, row: { ...r.row, feedback: { is: "local", result: opened[r.id] } } } : r);
  if (all.length === 0)
    return null;
  const at = Math.max(0, ...own.map((r) => r.at ?? 0)) || e.writtenAt;
  const group = {
    id: groupId,
    host: e.host,
    sessionId: e.sessionId,
    label: sessionLabel(e),
    place: placeLabel(e),
    about: sessionAbout(e),
    isRunning: running,
    at
  };
  return { group: { ...group, rows: all }, open: own.length };
}
function othersTab(input) {
  const built = input.envelopes.filter((e) => !isSameSession(e, input.thisSession)).flatMap((e) => groupOf(e, input) ?? []);
  const running = built.filter((b) => b.group.isRunning).toSorted((a, b) => b.group.at - a.group.at);
  const ended = input.envelopes.filter((e) => built.some((b) => !b.group.isRunning && isSameSession(b.group, e))).toSorted((a, b) => b.writtenAt - a.writtenAt).map((e) => built.find((b) => isSameSession(b.group, e)).group);
  return {
    running: running.map((b) => b.group),
    ended: ended.length > 0 ? { title: ENDED_TITLE, hint: ENDED_HINT, count: ended.reduce((n, g) => n + g.rows.length, 0), groups: ended } : null,
    count: running.reduce((n, b) => n + b.open, 0)
  };
}

// src/inbox.ts
var OPENED_SHOWN_MS = 60000;
var pressId = (now, random) => `${now.toString(36)}-${Math.floor(random * 36 ** 6).toString(36)}`;

class PaneInbox {
  home;
  io;
  changed;
  envelopes = [];
  pending = [];
  opened = {};
  rows = new Map;
  constructor(home, io, changed) {
    this.home = home;
    this.io = io;
    this.changed = changed;
  }
  read(envelopes) {
    this.envelopes = envelopes;
    this.pending = settleOthers(this.pending, envelopes, this.io.now());
    this.changed();
  }
  tab() {
    const now = this.io.now();
    this.pending = settleOthers(this.pending, this.envelopes, now);
    this.opened = Object.fromEntries(Object.entries(this.opened).filter(([, r]) => now - r.at < OPENED_SHOWN_MS));
    const tab = othersTab({
      envelopes: this.envelopes,
      thisSession: null,
      isAlive: this.io.isAlive,
      now,
      settleWindowMs: SETTLED_MS,
      presses: this.pending,
      opened: this.opened
    });
    const groups = [...tab.running, ...tab.ended?.groups ?? []];
    this.rows = new Map(groups.flatMap((g) => g.rows.map((r) => [r.id, r])));
    return tab;
  }
  agentOf(ref) {
    return this.envelopeOf(ref)?.agent ?? "";
  }
  envelopeOf(ref) {
    return this.envelopes.find((e) => e.host === ref.host && e.sessionId === ref.sessionId);
  }
  press(rowId, action) {
    const row = this.rows.get(rowId);
    if (!row)
      return false;
    const now = this.io.now();
    const made = pressOthers(this.pending, row, action, now, pressId(now, this.io.random()));
    if (!made)
      return false;
    this.pending = made.pending;
    sendPress(this.io.files, this.home, row, made.file).catch((err) => {
      const why = err instanceof Error ? err.message : String(err);
      this.pending = failOthers(this.pending, made.file.id, why, this.io.now());
    }).finally(this.changed);
    return true;
  }
  reply(rowId, text) {
    const action = this.rows.get(rowId)?.row.actions.find((a) => a.press.action === "type");
    if (!action)
      return false;
    return this.press(rowId, {
      press: { action: "type", id: rowId, text },
      label: actionLabel(action),
      kind: action.kind
    });
  }
  open(rowId) {
    const row = this.rows.get(rowId);
    const e = row?.openSession ? this.envelopeOf(row) : undefined;
    const effect = e ? openSessionElsewhere(e) : null;
    if (!e || effect?.is !== "copy")
      return false;
    this.opened[rowId] = openSessionResult(effect, this.io.now());
    const file = e.reopen?.kind === "omp-session" ? e.reopen.file : null;
    this.io.open({ command: effect.text, folder: e.projectFolder ?? null, sessionId: e.sessionId, file }).catch((err) => ({ error: err instanceof Error ? err.message : String(err) })).then((how) => {
      const now = this.io.now();
      this.opened[rowId] = how === "focused" ? openSessionResult({ is: "switch", file: file ?? "" }, now, null) : openSessionResult(effect, now, how === "copied" ? null : how.error);
      this.changed();
    });
    return true;
  }
}

// ../hooks/client-names.ts
var CLIENT_NAMES = {
  "claude-code": "Claude Code",
  codex: "Codex",
  omp: "omp"
};

// src/screen.ts
var ENDED_FOLD = "ended sessions";
var TITLE = "Inbox · all sessions";
var EMPTY2 = {
  title: "Nothing waits in your sessions",
  hint: "The open questions, tasks and findings of every running session show here, grouped by session."
};
var NEW_UI = {
  selected: null,
  at: 0,
  picked: 0,
  openFolds: [],
  field: null,
  drafts: [],
  optionsShown: [],
  whyShown: []
};
var findingsFold = (groupId) => `findings:${groupId}`;
function selectedAt(ui, id, at) {
  const left = ui.field && ui.field.rowId !== id ? ui.field : null;
  const drafts = left ? [...ui.drafts.filter((d) => d.rowId !== left.rowId), left] : ui.drafts;
  const field = ui.field?.rowId === id ? ui.field : drafts.find((d) => d.rowId === id) ?? null;
  return { ...ui, selected: id, at, picked: 0, field, drafts: drafts.filter((d) => d.rowId !== id) };
}
function foldToggled(ui, id) {
  const isOpen = ui.openFolds.includes(id);
  return { ...ui, openFolds: isOpen ? ui.openFolds.filter((f) => f !== id) : [...ui.openFolds, id] };
}
function plannedButton(row, k, agent) {
  if (k.slot === "allOptions")
    return { label: k.label, hotkey: null, emphasis: k.emphasis, isOut: false, does: { is: "all-options" } };
  if (k.slot === "retry")
    return {
      label: k.label,
      hotkey: null,
      emphasis: k.emphasis,
      isOut: false,
      does: { is: "press", press: k.press, label: k.label, kind: k.kind }
    };
  const { action } = k;
  const does = action.press.action === "type" ? { is: "reply", hint: replyHint(row, agent) } : { is: "press", press: action.press, label: action.label, kind: action.kind };
  return { label: actionLabel(action), hotkey: k.hotkey ?? null, emphasis: action.emphasis, isOut: action.isOut, does };
}
function buttonsOf(r, isAllShown, agent) {
  const planned = rowKeyPlan(r.row, isAllShown).map((k) => plannedButton(r.row, k, agent));
  const open = r.openSession ? [
    {
      label: OPEN_SESSION.label,
      hotkey: OPEN_SESSION.hotkey,
      emphasis: "normal",
      isOut: false,
      does: { is: "open" }
    }
  ] : [];
  return [...planned, ...open];
}
function bodyOf(row, isWhyOpen) {
  const item = row.item;
  const isOpen = row.state.is === "open";
  const hasNotes = !!item?.recReason || Object.keys(item?.optionDescriptions ?? {}).length > 0;
  const options = isOpen && item && row.type === "question" && hasNotes ? item.options : [];
  return {
    why: row.contextLine ? { text: row.contextLine, isQuoted: !item?.context, isOpen: isWhyOpen } : null,
    detail: row.detail,
    options: options.map((label) => {
      const isRec = item.rec === label;
      return {
        label,
        note: item.optionDescriptions?.[label] ?? null,
        isRec,
        reason: isRec ? item.recReason ?? null : null
      };
    }),
    earlier: row.earlierLine,
    holdsUp: row.holdsUpLine
  };
}
function statusOf(row) {
  const text = rowFeedbackText(row, "terminal");
  const f = row.feedback;
  if (text === null || f === null)
    return null;
  const isGood = f.is === "done" || f.is === "local" && f.result.state === "done";
  return { text, tone: isFailure(f) ? "bad" : isGood ? "good" : "muted" };
}
function selectionIn(order, ui, firstWaiting) {
  if (ui.selected !== null && order.includes(ui.selected))
    return ui.selected;
  if (ui.selected === null && firstWaiting !== undefined)
    return firstWaiting;
  return order[Math.min(ui.at, order.length - 1)] ?? null;
}
function paneScreen(tab, ui, agentOf, now) {
  const isOpen = (id) => ui.openFolds.includes(id);
  const isEndedOpen = isOpen(ENDED_FOLD);
  const ended = tab.ended && isEndedOpen ? tab.ended.groups : [];
  const split = (g) => ({
    asks: g.rows.filter((r) => r.row.type !== "finding"),
    finds: g.rows.filter((r) => r.row.type === "finding")
  });
  const orderOf = (groups) => groups.flatMap((g) => {
    const { asks, finds } = split(g);
    const fold = findingsFold(g.id);
    return [...asks.map((r) => r.id), ...finds.length ? [fold] : [], ...isOpen(fold) ? finds.map((r) => r.id) : []];
  });
  const order = [...orderOf(tab.running), ...tab.ended ? [ENDED_FOLD] : [], ...orderOf(ended)];
  const firstWaiting = tab.running.flatMap((g) => split(g).asks).find((r) => r.row.state.is === "open")?.id;
  const selected = selectionIn(order, ui, firstWaiting);
  let buttons = [];
  let footer = [];
  const lines = [];
  const addRow = (r) => {
    const isSelected = r.id === selected;
    const rowButtons = buttonsOf(r, ui.optionsShown.includes(r.id), agentOf(r));
    if (isSelected) {
      buttons = rowButtons;
      footer = footerActions(r.row).map((k) => plannedButton(r.row, k, agentOf(r)));
    }
    const { row } = r;
    lines.push({
      is: "row",
      id: r.id,
      type: row.type,
      title: row.title,
      rec: row.state.is === "open" ? row.item?.rec ?? null : null,
      age: row.at === null ? null : duration(now - row.at),
      body: isSelected ? bodyOf(row, ui.whyShown.includes(r.id)) : null,
      status: statusOf(row),
      isSelected,
      buttons: rowButtons,
      picked: Math.max(0, Math.min(ui.picked, rowButtons.length - 1)),
      field: ui.field?.rowId === r.id ? ui.field : null
    });
  };
  const add = (g) => {
    const count = g.isRunning ? waitingCount(g.rows.map((r) => r.row)) : 0;
    const host = CLIENT_NAMES[g.host];
    lines.push({ is: "group", id: g.id, label: g.place, host, about: g.about, count, isRunning: g.isRunning });
    const { asks, finds } = split(g);
    asks.forEach(addRow);
    if (finds.length === 0)
      return;
    const id = findingsFold(g.id);
    const text = `Findings (${finds.length})`;
    lines.push({ is: "fold", id, text, isOpen: isOpen(id), isSelected: selected === id });
    if (isOpen(id))
      finds.forEach(addRow);
  };
  tab.running.forEach(add);
  if (tab.ended) {
    const text = `${tab.ended.title} (${tab.ended.count})`;
    lines.push({ is: "fold", id: ENDED_FOLD, text, isOpen: isEndedOpen, isSelected: selected === ENDED_FOLD });
    if (isEndedOpen)
      lines.push({ is: "note", text: tab.ended.hint });
    ended.forEach(add);
  }
  const field = ui.field && order.includes(ui.field.rowId) ? ui.field : null;
  return {
    title: TITLE,
    count: tab.count,
    lines,
    empty: order.length === 0 ? EMPTY2 : null,
    order,
    selected,
    buttons,
    picked: Math.max(0, Math.min(ui.picked, buttons.length - 1)),
    field,
    footer: field ? [] : footer
  };
}

// src/keys.ts
function pressed2(ui, rowId, b) {
  const { does } = b;
  switch (does.is) {
    case "press":
      return { ui, effect: { is: "press", rowId, action: does } };
    case "open":
      return { ui, effect: { is: "open", rowId } };
    case "reply":
      return { ui: { ...ui, field: { rowId, text: "", cursor: 0, anchor: 0, hint: does.hint } }, effect: null };
    case "all-options":
      return { ui: { ...ui, optionsShown: [...ui.optionsShown, rowId] }, effect: null };
  }
}
function fieldKeyResult(ui, key) {
  const field = ui.field;
  if (key.name === "escape")
    return { ui: { ...ui, field: null }, effect: null };
  if (key.name === "enter") {
    const text = field.text.trim();
    return text ? { ui: { ...ui, field: null }, effect: { is: "reply", rowId: field.rowId, text } } : { ui, effect: null };
  }
  return { ui: { ...ui, field: fieldKey(field, key) ?? field }, effect: null };
}
function paneKey(ui, screen, key) {
  if (key.ctrl && key.name === "c")
    return { ui, effect: { is: "quit" } };
  const at = screen.selected === null ? 0 : screen.order.indexOf(screen.selected);
  const now = { ...ui, selected: screen.selected, at, picked: screen.picked, field: screen.field };
  if (now.field)
    return fieldKeyResult(now, key);
  if (key.ctrl || key.alt)
    return { ui: now, effect: null };
  const { buttons, selected } = screen;
  const moved = (step) => {
    const next = Math.max(0, Math.min(screen.order.length - 1, at + step));
    const id = screen.order[next];
    return { ui: id === undefined ? now : selectedAt(now, id, next), effect: null };
  };
  const picked = (step) => ({
    ui: { ...now, picked: Math.max(0, Math.min(buttons.length - 1, now.picked + step)) },
    effect: null
  });
  const footerKeyed = key.text === key.name ? screen.footer.find((b) => b.hotkey === key.text) : undefined;
  if (selected !== null && footerKeyed)
    return pressed2(now, selected, footerKeyed);
  const hotkeyed = key.text === key.name ? buttons.findIndex((b) => b.hotkey === key.text) : -1;
  if (selected !== null && hotkeyed >= 0)
    return pressed2({ ...now, picked: hotkeyed }, selected, buttons[hotkeyed]);
  switch (key.name) {
    case "q":
      return { ui: now, effect: { is: "quit" } };
    case "down":
    case "j":
      return moved(1);
    case "up":
    case "k":
      return moved(-1);
    case "left":
    case "h":
      return picked(-1);
    case "right":
    case "l":
      return picked(1);
    case " ":
    case "space":
      return { ui: whyToggled(now, selected), effect: null };
    case "enter": {
      if (screen.lines.some((l) => l.is === "fold" && l.id === selected))
        return { ui: foldToggled(now, selected), effect: null };
      const b = buttons[now.picked];
      return selected !== null && b ? pressed2(now, selected, b) : { ui: now, effect: null };
    }
  }
  return { ui: now, effect: null };
}
function whyToggled(ui, rowId) {
  if (rowId === null)
    return ui;
  const isShown = ui.whyShown.includes(rowId);
  return { ...ui, whyShown: isShown ? ui.whyShown.filter((id) => id !== rowId) : [...ui.whyShown, rowId] };
}
function buttonPress(ui, screen, rowId, index, isFooter = false) {
  const line = screen.lines.find((l) => l.is === "row" && l.id === rowId);
  const own = line?.is === "row" ? line.buttons : [];
  const b = isFooter ? rowId === screen.selected ? screen.footer[index] : undefined : own[index];
  if (!b)
    return { ui, effect: null };
  const at = screen.order.indexOf(rowId);
  return pressed2({ ...ui, selected: rowId, at, picked: isFooter ? ui.picked : index, field: screen.field }, rowId, b);
}

// src/app.ts
var TICK_MS = 1000;
function startPane(home, io, front) {
  let ui = NEW_UI;
  let screen;
  const redraw = () => {
    screen = paneScreen(inbox.tab(), ui, (ref) => inbox.agentOf(ref), io.now());
    front.draw(screen);
  };
  const inbox = new PaneInbox(home, io, redraw);
  const run = (effect) => {
    if (effect.is === "press")
      inbox.press(effect.rowId, effect.action);
    else if (effect.is === "reply")
      inbox.reply(effect.rowId, effect.text);
    else if (effect.is === "open")
      inbox.open(effect.rowId);
    else
      front.quit();
  };
  const apply = (result) => {
    ui = result.ui;
    if (result.effect)
      run(result.effect);
    redraw();
  };
  redraw();
  const stopFollowing = io.follow((envelopes) => inbox.read(envelopes));
  const tick = setInterval(redraw, TICK_MS);
  return {
    key: (key) => apply(paneKey(ui, screen, key)),
    press: (rowId, index, isFooter) => apply(buttonPress(ui, screen, rowId, index, isFooter)),
    select(rowId) {
      const at = screen.order.indexOf(rowId);
      if (at >= 0)
        apply({ ui: selectedAt({ ...ui, field: screen.field }, rowId, at), effect: null });
    },
    toggleWhy: (rowId) => apply({ ui: whyToggled(ui, rowId), effect: null }),
    fold(id) {
      const at = screen.order.indexOf(id);
      const toggled = foldToggled(ui, id);
      apply({ ui: at >= 0 ? selectedAt({ ...toggled, field: screen.field }, id, at) : toggled, effect: null });
    },
    edit(edit) {
      if (screen.field)
        apply({ ui: { ...ui, field: fieldEdit(screen.field, edit) }, effect: null });
    },
    redraw,
    stop() {
      clearInterval(tick);
      stopFollowing();
    }
  };
}

// src/files.ts
import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
var POLL_MS = 1e4;
async function privateFolder(home, folder) {
  await mkdir(folder, { recursive: true, mode: 448 });
  const top = `${home}/inbox`;
  for (let f = folder;f === top || f.startsWith(`${top}/`); f = dirname(f)) {
    await chmod(f, 448);
    if (f === top)
      break;
  }
}
var privateFiles = (home) => ({
  write: async (path, text) => {
    await privateFolder(home, dirname(path));
    await writeFile(path, text, { mode: 384 });
  },
  move: (from, to) => rename(from, to),
  remove: (path) => rm(path, { force: true })
});
function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}
function followSessions(home, show) {
  const folder = publishedSessionsFolder(home);
  const known = new Map;
  let reading = null;
  let isAgain = false;
  let isStopped = false;
  async function readOnce() {
    const names = (await readdir(folder).catch(() => [])).filter(isSharedFile);
    const times = await Promise.all(names.map((n) => stat(`${folder}/${n}`).then((s) => s.mtimeMs, () => null)));
    for (const name of known.keys())
      if (!names.includes(name))
        known.delete(name);
    const changed = names.filter((n, i) => times[i] !== null && known.get(n)?.changedAt !== times[i]);
    const read = await sharedSessions({ list: async () => changed, read: (path) => readFile(path, "utf8") }, home);
    for (const name of changed)
      known.set(name, { changedAt: times[names.indexOf(name)], envelope: envelopeIn(read, name) });
    if (!isStopped)
      show([...known.values()].flatMap((k) => k.envelope ? [k.envelope] : []));
  }
  function wake() {
    if (reading) {
      isAgain = true;
      return;
    }
    reading = readOnce().catch(() => {
      return;
    }).finally(() => {
      reading = null;
      if (isAgain && !isStopped) {
        isAgain = false;
        wake();
      }
    });
  }
  let watcher = null;
  privateFolder(home, folder).then(() => {
    if (isStopped)
      return;
    watcher = watch(folder, () => wake());
    watcher.on("error", () => watcher?.close());
    wake();
  }).catch(() => {
    return;
  });
  const timer = setInterval(wake, POLL_MS);
  wake();
  return () => {
    isStopped = true;
    clearInterval(timer);
    watcher?.close();
  };
}
async function copyText(text) {
  const tools = process.platform === "darwin" ? [["pbcopy"]] : [["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]];
  for (const [command, ...args] of tools) {
    const { promise, resolve } = Promise.withResolvers();
    const child = spawn(command, args, { stdio: ["pipe", "ignore", "ignore"] });
    child.on("error", () => resolve(null));
    child.on("close", resolve);
    child.stdin.end(text);
    if (await promise === 0)
      return null;
  }
  return `no clipboard tool ran (tried ${tools.map((t) => t[0]).join(", ")})`;
}

// src/tern-view.ts
var FIELD_ID = "field";
var FOLD_ACT = "fold:";
var SELECT_ACT = "select:";
var ROW_KIND = { question: "Question", task: "Task", finding: "Finding" };
var TONE = { muted: "muted", good: "success", bad: "error" };
var VARIANT = { primary: "primary", normal: "default", quiet: "quiet" };
var span = (t, s) => s ? { t, s } : { t };
var text2 = (...spans) => ({ k: "text", p: { spans } });
var node = (k, p, c) => c ? { k, p, c } : { k, p };
var pressAct = (index, rowId) => `press:${index}:${rowId}`;
var footerAct = (index, rowId) => `footer:${index}:${rowId}`;
function button(b, index, click, isPicked) {
  return node("button", {
    key: `b${index}`,
    text: b.label,
    size: "sm",
    variant: VARIANT[b.emphasis],
    ...b.hotkey && { keys: [b.hotkey] },
    ...isPicked && { on: true },
    ...b.isOut && { disabled: "Sending…" },
    actions: { click }
  });
}
function field(f) {
  const editor = node("editor", {
    key: FIELD_ID,
    id: FIELD_ID,
    text: f.text,
    cursor: f.cursor,
    anchor: f.anchor,
    maxLines: 6,
    ...f.text === "" && { ghost: f.hint }
  });
  const send = node("button", {
    key: "send",
    text: "Send",
    size: "sm",
    variant: "primary",
    keys: ["Enter"],
    actions: { click: "send" }
  });
  const cancel = node("button", {
    key: "cancel",
    text: "Cancel",
    size: "sm",
    variant: "quiet",
    keys: ["Esc"],
    actions: { click: "cancel" }
  });
  return [editor, node("row", { key: "field-buttons", gap: "sm" }, [send, cancel])];
}
var WHY_CHARS = 320;
var line = (key, ...spans) => node("text", { key, spans });
function rowBody(l) {
  const b = l.body;
  if (!b)
    return [];
  const why = b.why;
  const isClamped = !!why && !why.isOpen && why.text.length > WHY_CHARS;
  const whyText = why && isClamped ? `${why.text.slice(0, why.text.lastIndexOf(" ", WHY_CHARS))}…` : why?.text;
  const more = node("button", {
    key: "more",
    text: why?.isOpen ? "Less" : "More",
    size: "sm",
    variant: "quiet",
    keys: ["space"],
    actions: { click: `more:${l.id}` }
  });
  const options = b.options.map((o, i) => line(`o${i}`, span(`${o.isRec ? "★" : "•"} ${o.label}`, o.isRec ? "strong" : undefined), ...o.note ? [span(` — ${o.note}`, "muted")] : [], ...o.reason ? [span(` · Recommended: ${o.reason}`, "muted")] : []));
  return [
    ...why && whyText ? [line("why", span(why.isQuoted ? `“${whyText}”` : whyText, "muted"))] : [],
    ...why && (isClamped || why.isOpen) && why.text.length > WHY_CHARS ? [more] : [],
    ...b.detail ? [line("detail", span(b.detail, "muted"))] : [],
    ...options.length > 0 ? [node("col", { key: "options", gap: "xs" }, options)] : [],
    ...b.earlier ? [
      line("earlier", span(b.earlier.lead, "muted"), span(b.earlier.answer, "strong"), span(b.earlier.rest, "muted"))
    ] : [],
    ...b.holdsUp ? [line("holds-up", span(b.holdsUp, "muted"))] : []
  ];
}
function rowCard(l) {
  const status = l.status ? [node("text", { key: "status", spans: [span(l.status.text, TONE[l.status.tone])] })] : [];
  const meta = [l.rec ? `→ ${l.rec}` : ROW_KIND[l.type], l.age].filter(Boolean).join(" · ");
  if (!l.isSelected)
    return node("card", {
      key: l.id,
      head: [span(l.title)],
      meta,
      title: "Open",
      actions: { click: `${SELECT_ACT}${l.id}` }
    });
  const body = [
    ...rowBody(l),
    ...status,
    node("row", { key: "buttons", gap: "sm", wrap: true }, l.buttons.map((b, i) => button(b, i, pressAct(i, l.id), i === l.picked))),
    ...l.field ? field(l.field) : []
  ];
  return node("card", { key: l.id, head: [span(l.title, "strong")], meta, tone: "accent" }, body);
}
function groupHead(l) {
  const count = l.count > 0 ? [span(`  ${l.count} waiting`, "muted")] : [];
  const head = line(`head:${l.id}`, span(l.label, "strong"), span(`  ${l.host}`, "muted"), ...count);
  return l.about ? node("col", { key: `heads:${l.id}`, gap: "xs" }, [head, line(`about:${l.id}`, span(l.about, "muted"))]) : head;
}
function foldLine(l) {
  return node("row", {
    key: l.id,
    gap: "xs",
    align: "center",
    title: l.isOpen ? "Close" : "Open",
    actions: { click: `${FOLD_ACT}${l.id}` },
    ...l.isSelected && { tone: "accent" }
  }, [node("icon", { name: l.isOpen ? "chev" : "chev-r" }), text2(span(l.text, l.isSelected ? "strong" : "muted"))]);
}
function linesOf(lines) {
  const out = [];
  let group = null;
  for (const l of lines) {
    if (l.is === "group") {
      group = [groupHead(l)];
      out.push(node("col", { key: l.id, gap: "sm" }, group));
    } else if (l.is === "row")
      (group ?? out).push(rowCard(l));
    else if (l.is === "fold" && l.id === ENDED_FOLD) {
      group = null;
      out.push(foldLine(l));
    } else if (l.is === "fold")
      (group ?? out).push(foldLine(l));
    else
      out.push(node("text", { key: "ended-note", spans: [span(l.text, "muted")] }));
  }
  return out;
}
function ternView(screen) {
  const count = screen.count > 0 ? [node("badge", { key: "count", text: `${screen.count} waiting`, tone: "accent" })] : [];
  const head = node("row", { key: "title", gap: "md" }, [text2(span(screen.title, "strong")), ...count]);
  if (screen.empty)
    return node("col", { gap: "md" }, [
      head,
      node("col", { key: "empty", gap: "xs" }, [
        text2(span(screen.empty.title, "strong")),
        text2(span(screen.empty.hint, "muted"))
      ])
    ]);
  const selected = screen.selected;
  const footer = selected && screen.footer.length > 0 ? [
    node("row", { key: "footer", gap: "sm", wrap: true }, screen.footer.map((b, i) => button(b, i, footerAct(i, selected), false)))
  ] : [];
  return node("col", { gap: "md" }, [head, ...linesOf(screen.lines), ...footer]);
}

// src/tern.ts
function ternEvent(pane, ev) {
  switch (ev.ev) {
    case "key": {
      const { name, text, ctrl, alt, shift, meta } = ev.key;
      if (!meta)
        pane.key({ name, ...text !== undefined && { text }, ctrl, alt, shift });
      return;
    }
    case "action": {
      const pressed = /^(press|footer):(\d+):(.+)$/.exec(ev.act ?? "");
      if (pressed)
        pane.press(pressed[3], Number(pressed[2]), pressed[1] === "footer");
      else if (ev.act === "send")
        pane.key({ name: "enter" });
      else if (ev.act === "cancel")
        pane.key({ name: "escape" });
      else if (ev.act?.startsWith("more:"))
        pane.toggleWhy(ev.act.slice("more:".length));
      else if (ev.act?.startsWith(SELECT_ACT))
        pane.select(ev.act.slice(SELECT_ACT.length));
      else if (ev.act?.startsWith(FOLD_ACT))
        pane.fold(ev.act.slice(FOLD_ACT.length));
      return;
    }
    case "edit":
      pane.edit(ev);
      return;
    case "resize":
      pane.redraw();
  }
}
function runTern(home) {
  const write = (message) => process.stdout.write(`${JSON.stringify(message)}
`);
  const opening = new Map;
  let opens = 0;
  let shown = "";
  let screen = null;
  const open = (request) => new Promise((resolve) => {
    const id = String(++opens);
    opening.set(id, resolve);
    write({ open: { id, ...request } });
  });
  const draw = (s) => {
    screen = s;
    const line = JSON.stringify({ view: ternView(s), waiting: s.count });
    if (line !== shown)
      process.stdout.write(`${line}
`);
    shown = line;
  };
  const pane = startPane(home, {
    files: privateFiles(home),
    isAlive,
    open,
    now: Date.now,
    random: Math.random,
    follow: (show) => followSessions(home, show)
  }, { draw, quit: () => write({ quit: true }) });
  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      return;
    }
    if (ev.ev === "opened") {
      opening.get(ev.id)?.(ev.how === "failed" ? { error: ev.error ?? "it failed" } : ev.how);
      opening.delete(ev.id);
    } else if (screen)
      ternEvent(pane, ev);
  });
  lines.on("close", () => {
    pane.stop();
    process.exit(0);
  });
}

// src/input.ts
var CSI_KEYS = {
  A: "up",
  B: "down",
  C: "right",
  D: "left",
  H: "home",
  F: "end",
  "1~": "home",
  "7~": "home",
  "4~": "end",
  "8~": "end",
  "3~": "delete"
};
var PASTE_START = "\x1B[200~";
var PASTE_END = "\x1B[201~";
function withModifier(name, modifier) {
  const bits = modifier - 1;
  return { name, shift: (bits & 1) !== 0, alt: (bits & 2) !== 0, ctrl: (bits & 4) !== 0 };
}
function controlKey(code) {
  if (code === 13 || code === 10)
    return { name: "enter" };
  if (code === 9)
    return { name: "tab" };
  if (code === 127 || code === 8)
    return { name: "backspace" };
  return { name: String.fromCharCode(code + 96), ctrl: true };
}
function parseKeys(input) {
  const keys = [];
  let i = 0;
  while (i < input.length) {
    if (input.startsWith(PASTE_START, i)) {
      const end = input.indexOf(PASTE_END, i);
      const text = input.slice(i + PASTE_START.length, end < 0 ? input.length : end);
      keys.push({ name: "paste", text: text.replace(/\r\n?/g, `
`) });
      i = end < 0 ? input.length : end + PASTE_END.length;
      continue;
    }
    const char = input[i];
    if (char === "\x1B") {
      const sequence = /^\x1b[[O](?:(\d+)(?:;(\d+))?)?([A-Za-z~])/.exec(input.slice(i));
      if (sequence) {
        const [all, first, modifier, final] = sequence;
        const name = CSI_KEYS[final === "~" ? `${first}~` : final];
        if (name)
          keys.push(withModifier(name, Number(modifier ?? 1)));
        i += all.length;
        continue;
      }
      const next = input[i + 1];
      if (next === undefined || next === "\x1B") {
        keys.push({ name: "escape" });
        i += 1;
        continue;
      }
      if (next === "b" || next === "f")
        keys.push({ name: next === "b" ? "left" : "right", alt: true });
      else if (next === "")
        keys.push({ name: "backspace", alt: true });
      else
        keys.push({ name: next, text: next, alt: true });
      i += 2;
      continue;
    }
    const code = char.charCodeAt(0);
    if (code < 32 || code === 127) {
      keys.push(controlKey(code));
      i += 1;
      continue;
    }
    const typed = String.fromCodePoint(input.codePointAt(i));
    keys.push({ name: typed, text: typed });
    i += typed.length;
  }
  return keys;
}

// ../hooks/tones.ts
var DARK_ORANGE = "#ffae42";
var DARK_TONES = {
  needsYou: DARK_ORANGE,
  issue: "#ff6b80",
  findings: "#cab0ff",
  tasks: "#b48cff",
  prs: "#8cc8c0",
  done: "#82c1ff",
  success: "#7ecd8f",
  opportunity: "#7ecd8f",
  working: "#ffffff",
  error: "#ffa3b0",
  errorMark: "#ff6b80",
  key: "#b1b9f9"
};
var LIGHT_ORANGE = "#844100";
var LIGHT_TONES = {
  needsYou: LIGHT_ORANGE,
  issue: "#a5293d",
  findings: "#7b00e8",
  tasks: "#6a14d9",
  prs: "#006363",
  done: "#0a54a0",
  success: "#25652f",
  opportunity: "#25652f",
  working: "#1a1a1a",
  error: "#a5293d",
  errorMark: "#a5293d",
  key: "#243bf5"
};

// src/paint.ts
var rgb = (hex) => `38;2;${[1, 3, 5].map((n) => parseInt(hex.slice(n, n + 2), 16)).join(";")}`;
function paletteOf(bg) {
  const plain = { plain: "", bold: "1", muted: "2", picked: "7" };
  if (bg === null)
    return { ...plain, good: "32", bad: "31", key: "36", count: "33", question: "33", task: "35", finding: "34" };
  const t = bg === "dark" ? DARK_TONES : LIGHT_TONES;
  return {
    ...plain,
    good: rgb(t.success),
    bad: rgb(t.error),
    key: rgb(t.key),
    count: rgb(t.needsYou),
    question: rgb(t.needsYou),
    task: rgb(t.tasks),
    finding: rgb(t.findings)
  };
}
var WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1f64f}\u{1f900}-\u{1f9ff}\u{20000}-\u{3fffd}]/u;
var ZERO_WIDTH = /[\p{M}\u200b-\u200f\ufe0f]/u;
var cells = (char) => ZERO_WIDTH.test(char) ? 0 : WIDE.test(char) ? 2 : 1;
var widthOf = (text) => [...text].reduce((n, c) => n + cells(c), 0);
function clipped(line, width) {
  const total = line.reduce((n, [text]) => n + widthOf(text), 0);
  if (total <= width)
    return line;
  const out = [];
  let room = width - 1;
  for (const [text, style] of line) {
    let kept = "";
    for (const c of text) {
      if (cells(c) > room)
        break;
      kept += c;
      room -= cells(c);
    }
    out.push([kept, style]);
    if (kept.length < text.length)
      break;
  }
  return [...out, ["…", "muted"]];
}
function wrapped(text, width) {
  const lines = [];
  let line = "";
  for (const word of text.replace(/\s+/g, " ").trim().split(" ")) {
    const joined = line ? `${line} ${word}` : word;
    if (widthOf(joined) <= width)
      line = joined;
    else {
      if (line)
        lines.push(line);
      line = word;
      while (widthOf(line) > width) {
        const cut = [...line].slice(0, width).join("");
        lines.push(cut);
        line = line.slice(cut.length);
      }
    }
  }
  return line || lines.length === 0 ? [...lines, line] : lines;
}
var INDENT = "    ";
function buttonSegs(b, isPicked) {
  const style = isPicked ? "picked" : b.isOut ? "muted" : b.emphasis === "primary" ? "bold" : "plain";
  const key = b.hotkey ? [[`[${b.hotkey}] `, isPicked ? "picked" : "key"]] : [];
  return [...key, [b.label, style]];
}
function buttonLines(buttons, picked, width) {
  const lines = [];
  let line = [];
  let used = 0;
  buttons.forEach((b, n) => {
    const segs = buttonSegs(b, n === picked);
    const size = segs.reduce((sum, [text]) => sum + widthOf(text), 0);
    if (used > 0 && used + 2 + size > width) {
      lines.push(line);
      line = [];
      used = 0;
    }
    line = [...line, ...used > 0 ? [["  ", "plain"]] : [], ...segs];
    used += (used > 0 ? 2 : 0) + size;
  });
  return line.length > 0 ? [...lines, line] : lines;
}
function fieldLine(f, width) {
  const text = f.text.replace(/\n/g, " ");
  const room = Math.max(1, width - 2);
  const start = Math.max(0, f.cursor - room + 1);
  const [from, to] = selection(f);
  const lit = from < to ? text.slice(Math.max(from, start), to) : text[f.cursor] ?? " ";
  const end = from < to ? to : f.cursor + 1;
  const hint = text === "" ? [[f.hint, "muted"]] : [];
  return [
    ["› ", "key"],
    [text.slice(start, Math.max(from, start)), "plain"],
    [lit, "picked"],
    [text.slice(end), "plain"],
    ...hint
  ];
}
var ROW_MARK = { question: "?", task: "□", finding: "◆" };
function linesOf2(l, width) {
  const lead = (isSelected) => [isSelected ? "▌ " : "  ", "key"];
  switch (l.is) {
    case "group": {
      const count = l.count > 0 ? [[`  ${l.count} waiting`, "count"]] : [];
      const about = l.about ? wrapped(l.about, width - 2).map((t) => [[t, "muted"]]) : [];
      return {
        lines: [[], [[l.label, l.isRunning ? "bold" : "muted"], [`  ${l.host}`, "muted"], ...count], ...about],
        isSelected: false
      };
    }
    case "note":
      return {
        lines: wrapped(l.text, width - 2).map((t) => [
          ["  ", "plain"],
          [t, "muted"]
        ]),
        isSelected: false
      };
    case "fold":
      return {
        lines: [[], [lead(l.isSelected), [`${foldGlyph(l.isOpen)} ${l.text}`, "bold"]]],
        isSelected: l.isSelected
      };
    case "row": {
      const mark = [`${ROW_MARK[l.type]} `, l.type];
      const status = l.status ? [
        [
          [INDENT, "plain"],
          [l.status.text, l.status.tone]
        ]
      ] : [];
      if (!l.isSelected) {
        const age = l.age ?? "";
        const room = Math.max(1, width - 5 - widthOf(age));
        const head = clipped([[l.title, "plain"], ...l.rec ? [[`  → ${l.rec}`, "muted"]] : []], room);
        const gap = " ".repeat(Math.max(1, room + 1 - head.reduce((n, [t]) => n + widthOf(t), 0)));
        return { lines: [[lead(false), mark, ...head, [gap, "plain"], [age, "muted"]], ...status], isSelected: false };
      }
      const room = width - INDENT.length;
      const sub = (text, style, pre = "") => wrapped(text, room - pre.length).map((t) => [lead(true), ["  ", "plain"], [pre, "muted"], [t, style]]);
      const title = wrapped(l.title, room).map((t, n) => n === 0 ? [lead(true), mark, [t, "bold"]] : [lead(true), ["  ", "plain"], [t, "bold"]]);
      const b = l.body;
      const why = b?.why ? sub(b.why.text, "muted", b.why.isQuoted ? "│ " : "") : [];
      const isClamped = !!b?.why && !b.why.isOpen && why.length > WHY_LINES;
      const whyShown = isClamped ? [...why.slice(0, WHY_LINES), ...sub("… Space more", "key", "  ")] : why;
      const options = (b?.options ?? []).flatMap((o) => [
        ...sub(`${o.isRec ? "★" : "•"} ${o.label}`, o.isRec ? "bold" : "plain"),
        ...o.note ? sub(o.note, "muted", "  ") : [],
        ...o.reason ? sub(`Recommended: ${o.reason}`, "muted", "  ") : []
      ]);
      const body = [
        ...whyShown,
        ...b?.detail ? sub(b.detail, "muted") : [],
        ...options,
        ...b?.earlier ? sub(earlierLineText(b.earlier), "muted") : [],
        ...b?.holdsUp ? sub(b.holdsUp, "muted") : []
      ];
      const buttons = buttonLines(l.buttons, l.picked, room).map((x) => [lead(true), ["  ", "plain"], ...x]);
      const field = l.field ? [[lead(true), ["  ", "plain"], ...fieldLine(l.field, room)]] : [];
      const marked = status.map((s) => [lead(true), ["  ", "plain"], ...s.slice(1)]);
      return { lines: [...title, ...body, ...marked, ...buttons, ...field], isSelected: true };
    }
  }
}
var WHY_LINES = 4;
var HELP = "j k move · ← → pick · Enter or a letter press · Space more · q quit";
var FIELD_HELP = "Enter send · Esc cancel · ← → move the caret";
var CONTROLS = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-_])|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;
function paint(screen, size, bg, top) {
  const palette = paletteOf(bg);
  const { columns: width } = size;
  const footer = buttonLines(screen.footer, -1, width);
  const height = Math.max(1, size.rows - 3 - footer.length);
  const count = screen.count > 0 ? [[`  ${screen.count} waiting`, "count"]] : [];
  const head = [[[screen.title, "bold"], ...count], [["─".repeat(width), "muted"]]];
  const body = [];
  let selection = null;
  if (screen.empty)
    body.push([], [
      ["  ", "plain"],
      [screen.empty.title, "bold"]
    ], ...wrapped(screen.empty.hint, width - 2).map((t) => [
      ["  ", "plain"],
      [t, "muted"]
    ]));
  for (const l of screen.lines) {
    const { lines, isSelected } = linesOf2(l, width);
    const first = body.length === 0 && lines[0]?.length === 0 ? lines.slice(1) : lines;
    if (isSelected)
      selection = [body.length + (first[0]?.length === 0 ? 1 : 0), body.length + first.length - 1];
    body.push(...first);
  }
  let start = Math.max(0, Math.min(top, body.length - height));
  if (selection) {
    const [from, to] = selection;
    if (to >= start + height)
      start = to - height + 1;
    if (from < start)
      start = from;
  }
  const shown = body.slice(start, start + height);
  const help = [[screen.field ? FIELD_HELP : HELP, "muted"]];
  const frame = [...head, ...shown, ...Array.from({ length: height - shown.length }, () => []), ...footer, help];
  const safe = (line) => line.map(([text, style]) => [text.replace(CONTROLS, "").replace(/\s/g, " "), style]);
  const ansi = (line) => clipped(safe(line), width).map(([text, style]) => palette[style] ? `\x1B[${palette[style]}m${text}\x1B[0m` : text).join("");
  return { lines: frame.map(ansi), top: start };
}

// src/theme.ts
var QUERY_MS = 300;
function backgroundOfRgb(reply) {
  const rgb = /\x1b\]11;rgb:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})/i.exec(reply);
  if (!rgb)
    return null;
  const [r, g, b] = rgb.slice(1).map((hex) => parseInt(hex, 16) / (16 ** hex.length - 1));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 ? "light" : "dark";
}
function backgroundOfColorFgBg(value) {
  const bg = Number(value?.split(";").at(-1) ?? "none");
  if (!Number.isInteger(bg))
    return null;
  return bg === 7 || bg >= 9 && bg <= 15 ? "light" : "dark";
}
function queryBackground(input, output) {
  const { promise, resolve } = Promise.withResolvers();
  let replies = "";
  const done = (bg) => {
    clearTimeout(timer);
    input.off("data", heard);
    resolve(bg);
  };
  const heard = (chunk) => {
    replies += chunk.toString();
    const bg = backgroundOfRgb(replies);
    if (bg)
      done(bg);
    else if (/\x1b\[\?[\d;]*c/.test(replies))
      done(null);
  };
  const timer = setTimeout(() => done(null), QUERY_MS);
  input.on("data", heard);
  output.write("\x1B]11;?\x1B\\\x1B[c");
  return promise;
}
async function terminalBackground(input, output, env) {
  return await queryBackground(input, output) ?? backgroundOfColorFgBg(env.COLORFGBG);
}

// src/terminal.ts
var ENTER = "\x1B[?1049h\x1B[?25l\x1B[?2004h";
var LEAVE = "\x1B[?2004l\x1B[?25h\x1B[?1049l";
async function runTerminal(home) {
  const { stdin, stdout } = process;
  stdin.setRawMode(true);
  stdin.resume();
  const bg = await terminalBackground(stdin, stdout, process.env);
  stdout.write(ENTER);
  let top = 0;
  let shown = [];
  const draw = (screen) => {
    const frame = paint(screen, { columns: stdout.columns || 80, rows: stdout.rows || 24 }, bg, top);
    top = frame.top;
    const changed = frame.lines.flatMap((line, n) => line === shown[n] ? [] : [`\x1B[${n + 1};1H${line}\x1B[K`]);
    if (changed.length > 0)
      stdout.write(changed.join(""));
    shown = frame.lines;
  };
  const leave = () => {
    pane.stop();
    stdout.write(LEAVE);
    stdin.setRawMode(false);
    process.exit(0);
  };
  const pane = startPane(home, {
    files: privateFiles(home),
    isAlive,
    open: ({ command }) => copyText(command).then((error) => error === null ? "copied" : { error }),
    now: Date.now,
    random: Math.random,
    follow: (show) => followSessions(home, show)
  }, { draw, quit: leave });
  stdin.on("data", (chunk) => {
    for (const key of parseKeys(chunk.toString("utf8")))
      pane.key(key);
  });
  stdout.on("resize", () => {
    shown = [];
    stdout.write("\x1B[2J");
    pane.redraw();
  });
  for (const signal of ["SIGTERM", "SIGHUP"])
    process.on(signal, leave);
}

// src/main.ts
var USAGE = "Usage: node pane/dist/inbox-pane.js [--tern]";
var home = sharedHome(process.env);
var args = process.argv.slice(2);
var isTern = args[0] === "--tern";
var unknown = args.find((a) => a !== "--tern") ?? (args.length > 1 ? args[1] : undefined);
if (unknown !== undefined) {
  console.error(`inbox-pane: unknown argument ${unknown}. ${USAGE}`);
  process.exit(2);
}
if (home === null) {
  console.error("inbox-pane: no state folder. Set HOME, or XDG_STATE_HOME to an absolute path.");
  process.exit(1);
}
if (isTern)
  runTern(home);
else if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error(`inbox-pane: runs in a terminal, or behind the Tern plugin with --tern. ${USAGE}`);
  process.exit(1);
} else
  await runTerminal(home);
