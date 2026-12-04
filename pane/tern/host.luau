--!strict
-- Host half: the Inbox block. It runs the all-sessions inbox, inbox-pane.js in this folder, on Node in its --tern
-- mode; draws the view trees the program writes as JSON lines; and writes the block's keys and events to it as JSON
-- lines. While anything waits on the person, the block says it is blocked on a question, so the tab and Tern's inbox
-- show it.

local ui = tern.ui

local PROGRAM = tern.plugin.dir .. "/inbox-pane.js"
local PATH_MARK = "__inbox_path__"
local NO_NODE = "It runs on Node 22 or later, which isn't on your PATH. Install Node, or run “Inbox: set the Node path” "
	.. "in the palette and enter where it is."
-- How long Open session waits for the window half to find the session's pane before it copies the command instead.
local OPEN_WAIT_MS = 2000
-- How often a running program checks that its block is still open.
local WATCH_MS = 5000

type State = {
	cx: any,
	child: any?,
	-- Counts the programs started, so a stopped one's late output and exit are ignored.
	run: number,
	view: any?,
	waiting: number,
	problem: string?,
	stderr: { string },
	opens: { [string]: string },
}

-- Every program running, stopped when the plugin unloads.
local running: { [any]: boolean } = {}

local function send(state: State, message: any)
	local child = state.child
	if child then
		pcall(function()
			child:write(tern.json.encode(message) .. "\n")
		end)
	end
end

local function set_waiting(state: State, n: number)
	if n == state.waiting then
		return
	end
	state.waiting = n
	if n > 0 then
		state.cx:status("blocked", { kind = "question", msg = if n == 1 then "1 waits on you" else `{n} wait on you` })
	else
		state.cx:status(nil)
	end
end

local function stop(state: State)
	local child = state.child
	state.child = nil
	state.run += 1
	if child then
		running[child] = nil
		child:kill()
	end
end

local function encode(s: string): string
	return (string.gsub(s, "[^%w%-%._~/]", function(c: string)
		return string.format("%%%02X", string.byte(c))
	end))
end

-- Open session's answer to the program: the session's pane focused, else the command copied here.
local function opened(state: State, id: string, how: string)
	local command = state.opens[id]
	if not command then
		return
	end
	state.opens[id] = nil
	if how == "focused" then
		send(state, { ev = "opened", id = id, how = "focused" })
		return
	end
	local ok, err = pcall(function()
		state.cx:copy(command)
	end)
	send(state, { ev = "opened", id = id, how = if ok then "copied" else "failed", error = if ok then nil else tostring(err) })
end

-- Asks the window half, by an inbox:open link it catches, to focus the session's agent pane; without an answer in
-- time (no window half, as in another Tern), copies the command that resumes the session.
local function open_session(state: State, request: any)
	local id = tostring(request.id)
	state.opens[id] = request.command
	local q = `inbox:open?id={encode(id)}&folder={encode(request.folder or "")}`
		.. `&session={encode(request.sessionId or "")}&file={encode(request.file or "")}`
	pcall(function()
		state.cx:open(q)
	end)
	tern.timer(OPEN_WAIT_MS, function()
		opened(state, id, "copy")
	end)
end

local function on_line(state: State, run: number, line: string)
	if run ~= state.run then
		return
	end
	local ok, message = pcall(tern.json.decode, line)
	if not ok or type(message) ~= "table" then
		return
	end
	if message.view then
		state.view = message.view
		set_waiting(state, tonumber(message.waiting) or 0)
		state.cx:render()
	elseif message.open then
		open_session(state, message.open)
	elseif message.quit then
		stop(state)
		state.cx:exit(0)
	end
end

-- Stops the program once its block is gone: blocks have no close hook.
local function watch(state: State, run: number)
	tern.timer(WATCH_MS, function()
		if run ~= state.run then
			return
		end
		for _, p in tern.pane.list() do
			if p.pane == state.cx.pane then
				watch(state, run)
				return
			end
		end
		stop(state)
	end)
end

local function spawn(state: State, node: string, path: string)
	local run = state.run
	state.stderr = {}
	local ok, child = pcall(tern.process.spawn, { node, PROGRAM, "--tern" }, {
		cwd = tern.plugin.dir,
		env = { PATH = path },
		stdout = function(line: string)
			on_line(state, run, line)
		end,
		stderr = function(line: string)
			table.insert(state.stderr, line)
			if #state.stderr > 4 then
				table.remove(state.stderr, 1)
			end
		end,
		exit = function(result)
			if run ~= state.run then
				return
			end
			running[state.child] = nil
			state.child = nil
			state.run += 1
			state.problem = `The inbox program stopped (exit {result.status}).`
				.. (if #state.stderr > 0 then "\n" .. table.concat(state.stderr, "\n") else "")
			set_waiting(state, 0)
			state.cx:render()
		end,
	})
	if not ok then
		state.problem = `Node didn't start: {child}. {NO_NODE}`
		state.cx:render()
		return
	end
	state.child = child
	running[child] = true
	watch(state, run)
end

-- Starts the program on the Node the person set, else the one their login shell finds, with that shell's PATH:
-- Tern's own PATH may lack the folder Node is in.
local function start(state: State)
	stop(state)
	state.problem = nil
	state.view = nil
	local run = state.run
	local shell = tern.getenv("SHELL") or "/bin/zsh"
	local script = `printf '\\n{PATH_MARK}%s\\n' "$PATH"; command -v node`
	tern.process.run({ shell, "-lic", script }, { timeout_ms = 5000 }, function(result)
		if run ~= state.run then
			return
		end
		local path = string.match(result.stdout, PATH_MARK .. "([^\n]*)") or tern.getenv("PATH") or ""
		local found = string.match(result.stdout, PATH_MARK .. "[^\n]*\n([^\n]+)")
		local override = tern.kv.get("node")
		local node = if type(override) == "string" and override ~= "" then override else found
		if not node then
			state.problem = NO_NODE
			state.cx:render()
			return
		end
		spawn(state, node, path)
	end)
end

local function problem_view(text: string)
	local lines = { ui.text({ ui.span("The inbox can't run", "strong") }) }
	for line in string.gmatch(text, "[^\n]+") do
		table.insert(lines, ui.text({ ui.span(line) }))
	end
	table.insert(
		lines,
		ui.row({ ui.button("Try again", { variant = "primary", size = "sm", keys = { "Enter" }, actions = { click = "restart" } }) })
	)
	return ui.col(lines)
end

tern.block.define("inbox", {
	font = "sans",
	features = { "edit" },
	init = function(cx, _args, _saved): State
		local state: State = { cx = cx, child = nil, run = 0, view = nil, waiting = 0, problem = nil, stderr = {}, opens = {} }
		start(state)
		return state
	end,
	title = function(state: State)
		return if state.waiting > 0 then `Inbox · {state.waiting} waiting` else "Inbox"
	end,
	view = function(state: State, _cx)
		if state.problem then
			return { main = problem_view(state.problem) }
		end
		return { main = state.view or ui.col({ ui.text({ ui.span("Starting the inbox…", "muted") }) }) }
	end,
	key = function(state: State, key, _cx)
		if state.problem then
			if key.name == "enter" then
				start(state)
				return true
			end
			return false
		end
		send(state, { ev = "key", key = key })
		return false
	end,
	event = function(state: State, ev, _cx)
		local act = if type(ev.act) == "string" then ev.act else ""
		if act == "restart" then
			start(state)
		elseif string.sub(act, 1, 12) == "inbox-opened" then
			-- The window half's answer to an inbox:open link: focused/<id> or copy/<id>.
			local how, id = string.match(ev.value or string.match(act, "=(.*)$") or "", "^(%a+)/(.+)$")
			if how and id then
				opened(state, id, how)
			end
		else
			send(state, ev)
		end
	end,
	resize = function(state: State, cols: number, rows: number, _cx)
		send(state, { ev = "resize", cols = cols, rows = rows })
	end,
})

tern.on("unload", function()
	for child in running do
		pcall(function()
			child:kill()
		end)
	end
	table.clear(running)
end)
