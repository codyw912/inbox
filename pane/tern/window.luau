--!strict
-- Window half: the palette commands that open the Inbox block and set the Node it runs on, and Open session.
--
-- The block runs in the session daemon, where agent panes can't be listed or focused. Its Open session opens an
-- inbox:open link with the session's folder, id and file, which the route below catches here. When an agent pane
-- runs that session, the route focuses it; either way it answers the block, which copies the command that resumes
-- the session when no pane was focused.

local KIND = "inbox.inbox"

tern.command({
	id = "open",
	title = "Inbox: all sessions",
	run = function(cx)
		for _, p in cx.session:panes() do
			if p.block == KIND then
				if p.parked then
					cx.layout:unpark(p.pane, { focus = true })
				else
					cx.layout:focus(p.pane)
				end
				return
			end
		end
		if not cx:new_block(KIND, {}, "beside", { dir = "right" }) then
			cx:toast("error", "Inbox", "The Inbox block can't open on this pane's host")
		end
	end,
})

tern.command({
	id = "node",
	title = "Inbox: set the Node path",
	run = function(cx)
		local current = tern.kv.get("node")
		cx:prompt({
			value = if type(current) == "string" then current else "",
			placeholder = "Where Node is, as /opt/homebrew/bin/node. Empty finds it on your PATH",
			action = "save",
		}):next(function(value, _err, cx2)
			if value == nil then
				return
			end
			tern.kv.set("node", if value == "" then nil else value)
			if cx2 then
				local note = if value == "" then "Finds Node on your PATH" else "Runs " .. value
				cx2:toast("info", "Inbox", note, "Open the Inbox again, or press Try again, to use it")
			end
		end)
	end,
})

local function decode(s: string): string
	return (string.gsub(s, "%%(%x%x)", function(h: string)
		return string.char(tonumber(h, 16) :: number)
	end))
end

local function query(url: string): { [string]: string }
	local out = {}
	for k, v in string.gmatch(string.match(url, "%?(.*)$") or "", "([^&=]+)=([^&]*)") do
		out[k] = decode(v)
	end
	return out
end

-- The agent pane running the session: one whose command names the session's file or id, else the only agent still
-- running in the session's folder.
local function agent_for(cx, q: { [string]: string }): number?
	local file, session, folder = q.file or "", q.session or "", q.folder or ""
	local in_folder = {}
	for _, a in cx.agents:list() do
		if a.state ~= "exited" then
			local command = if type(a.command) == "string" then a.command else ""
			local names = (file ~= "" and string.find(command, file, 1, true) ~= nil)
				or (session ~= "" and string.find(command, session, 1, true) ~= nil)
			if names then
				return a.pane
			end
			if folder ~= "" and a.cwd == folder then
				table.insert(in_folder, a.pane)
			end
		end
	end
	return if #in_folder == 1 then in_folder[1] else nil
end

tern.route.link(function(link, cx)
	if string.sub(link.url, 1, 11) ~= "inbox:open?" then
		return nil
	end
	-- Only an Inbox block's link is answered; focusing a pane is all any link here can do.
	local info = cx.session:pane(link.pane)
	if not info or info.block ~= KIND then
		return { handled = true }
	end
	local q = query(link.url)
	local pane = agent_for(cx, q)
	if pane then
		cx.layout:focus(pane)
	end
	local how = if pane then "focused" else "copy"
	cx.session:event(link.pane, { ev = "action", act = `inbox-opened={how}/{q.id or ""}` })
	return { handled = true }
end)
