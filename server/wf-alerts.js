// Phone alerts for the hosted live page (wf.thoth19.com): runs everyone's alert rules on the server and sends matches
// to Telegram, so they arrive with no tab open. No dependencies beyond Node itself.
//
// - HTTP API on 127.0.0.1 (Caddy forwards /api/* to it). Every request must carry Cloudflare Access's signed token
//   (Cf-Access-Jwt-Assertion), which is checked here, so the user is the email Access signed them in with.
// - Telegram: the bot's updates are read by long polling (nothing has to reach this server from Telegram). "/start <code>"
//   links a chat to the account that asked for the code on the page.
// - Rules: the page sends its alert settings (rules, ticked-off events, starred syndicates, time zone) here when they
//   change. Each user gets a sandbox running the page's own live-alerts.js on shared game data; whatever it would have
//   shown as a notification is sent to their chat instead.
// - Game data: world state, bounty cycle and invasions from oracle.browse.wf, refetched when something in them expires
//   (like the page does), plus a check of the tiny /min summary every minute for things no timer predicts.
//
// Environment: TELEGRAM_BOT_TOKEN, ACCESS_TEAM_DOMAIN (e.g. team.cloudflareaccess.com), ACCESS_AUD (the Access
// application's audience tag), PORT (default 8791), STATE_DIRECTORY (systemd sets it), SITE_URL.
"use strict";
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const PORT = parseInt(process.env.PORT || "8791");
const STATE_DIR = process.env.STATE_DIRECTORY || path.join(__dirname, "state");
const STATE_FILE = path.join(STATE_DIR, "state.json");
const TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const ACCESS_TEAM_DOMAIN = process.env.ACCESS_TEAM_DOMAIN || "";
const ACCESS_AUD = process.env.ACCESS_AUD || "";
const SITE_URL = process.env.SITE_URL || "https://wf.thoth19.com/";
// TELEGRAM_POLL=0: send only, never read the bot's messages. For a bot another program already reads (Telegram lets only
// one reader poll): linked chats keep working, but linking a new chat and /stop need polling back on for a while.
const TELEGRAM_POLL = process.env.TELEGRAM_POLL != "0";
const TELEGRAM_API = process.env.TELEGRAM_API || "https://api.telegram.org"; // overridable for tests
const DEV_EMAIL = !ACCESS_AUD && process.env.DEV_EMAIL; // local testing only: never applies once Access is configured
const SYNCED_KEYS = ["live.alerts.config", "live.alerts.sent", "oids_completed", "live.standing.starred", "live.cryobells"];
const LINK_CODE_TTL = 15 * 60 * 1000;
const MAX_BODY = 512 * 1024;

const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---- State: users by email ----
// { users: { [email]: { chatId?, chatName?, timeZone?, settings: { [key]: string }, syncedAt? } } }
let state = { users: {} };
try
{
	state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
}
catch (e)
{
	if (e.code != "ENOENT") throw e;
}
let saveTimer;
function saveState()
{
	clearTimeout(saveTimer);
	saveTimer = setTimeout(() =>
	{
		fs.mkdirSync(STATE_DIR, { recursive: true });
		fs.writeFileSync(STATE_FILE + ".tmp", JSON.stringify(state), { mode: 0o600 });
		fs.renameSync(STATE_FILE + ".tmp", STATE_FILE);
	}, 500);
}
function user(email)
{
	return state.users[email] ??= { settings: {} };
}
const linkCodes = new Map(); // code -> { email, expires }

// ---- Cloudflare Access token ----
let accessKeys = {};
let accessKeysAt = 0;
async function accessKey(kid)
{
	if (!accessKeys[kid] && Date.now() - accessKeysAt > 60_000)
	{
		accessKeysAt = Date.now();
		const res = await fetch("https://" + ACCESS_TEAM_DOMAIN + "/cdn-cgi/access/certs").then(r => r.json());
		accessKeys = Object.fromEntries(res.keys.map(k => [k.kid, crypto.createPublicKey({ key: k, format: "jwk" })]));
	}
	return accessKeys[kid];
}
async function accessEmail(req)
{
	if (DEV_EMAIL)
	{
		return DEV_EMAIL;
	}
	const token = req.headers["cf-access-jwt-assertion"];
	if (!token || !ACCESS_TEAM_DOMAIN || !ACCESS_AUD)
	{
		return undefined;
	}
	const [h, p, s] = String(token).split(".");
	const header = JSON.parse(Buffer.from(h, "base64url"));
	const payload = JSON.parse(Buffer.from(p, "base64url"));
	const key = header.alg == "RS256" && await accessKey(header.kid);
	if (!key || !crypto.verify("RSA-SHA256", Buffer.from(h + "." + p), key, Buffer.from(s, "base64url")))
	{
		return undefined;
	}
	const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
	if (!aud.includes(ACCESS_AUD) || !(payload.exp * 1000 > Date.now()) || payload.iss != "https://" + ACCESS_TEAM_DOMAIN || !payload.email)
	{
		return undefined;
	}
	return String(payload.email).toLowerCase();
}

// ---- Telegram ----
async function tg(method, body)
{
	const res = await fetch(TELEGRAM_API + "/bot" + TOKEN + "/" + method, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body ?? {}),
		signal: AbortSignal.timeout(70_000),
	}).then(r => r.json());
	if (!res.ok)
	{
		throw new Error("Telegram " + method + ": " + res.description);
	}
	return res.result;
}
let botUsername = "";
async function send(chatId, text, silent = false)
{
	try
	{
		await tg("sendMessage", { chat_id: chatId, text: text.slice(0, 4000), disable_notification: silent, link_preview_options: { is_disabled: true } });
		return true;
	}
	catch (e)
	{
		log("send to", chatId, "failed:", e.message);
		return false;
	}
}
async function pollTelegram()
{
	let offset = 0;
	for (;;)
	{
		try
		{
			if (!botUsername)
			{
				botUsername = (await tg("getMe")).username;
				log("bot @" + botUsername);
			}
			if (!TELEGRAM_POLL)
			{
				log("TELEGRAM_POLL=0: sending only, not reading the bot's messages");
				return;
			}
			const updates = await tg("getUpdates", { offset, timeout: 50, allowed_updates: ["message"] });
			for (const u of updates)
			{
				offset = u.update_id + 1;
				const msg = u.message;
				if (msg?.text && msg.chat?.type == "private")
				{
					await onBotMessage(msg);
				}
			}
		}
		catch (e)
		{
			log("telegram poll:", e.message);
			await new Promise(r => setTimeout(r, 10_000));
		}
	}
}
async function onBotMessage(msg)
{
	const chatId = msg.chat.id;
	const [command, arg] = msg.text.trim().split(/\s+/, 2);
	const owner = Object.entries(state.users).find(([, u]) => u.chatId == chatId)?.[0];
	if (command == "/start" && arg)
	{
		const link = linkCodes.get(arg);
		if (!link || link.expires < Date.now())
		{
			await send(chatId, "That link has expired. Open " + SITE_URL + " → Alert rules → Connect Telegram to get a new one.");
			return;
		}
		linkCodes.delete(arg);
		for (const u of Object.values(state.users))
		{
			if (u.chatId == chatId)
			{
				delete u.chatId; // one account per chat
			}
		}
		const u = user(link.email);
		u.chatId = chatId;
		u.chatName = [msg.chat.first_name, msg.chat.last_name].filter(x => x).join(" ") || msg.chat.username || "";
		saveState();
		log("linked", link.email);
		await send(chatId, "Connected to " + link.email + ". Your Warframe alert rules will be sent here, following their schedules. Send /stop to disconnect.");
	}
	else if (command == "/stop")
	{
		if (owner)
		{
			delete state.users[owner].chatId;
			saveState();
			log("unlinked", owner, "from Telegram");
		}
		await send(chatId, "Disconnected: no more Warframe alerts will be sent here.");
	}
	else
	{
		await send(chatId, owner
			? "This chat gets Warframe alerts for " + owner + ". Change the rules at " + SITE_URL + ", or send /stop to disconnect."
			: "To get Warframe alerts here, open " + SITE_URL + " → Alert rules → Connect Telegram.");
	}
}

// ---- Game data ----
const data = {
	dict: undefined, osdict: undefined, ExportRegions: undefined, ExportChallenges: undefined, ExportMissionTypes: undefined,
	ExportFactions: undefined, incursions: undefined, worldState: undefined, bountyCycle: undefined, invasions: undefined,
};
const itemNames = {}; // uniqueName -> promise of its display name, as the page's getItemNamePromise works it out
function itemName(uniqueName)
{
	return itemNames[uniqueName] ??= (async () =>
	{
		try
		{
			const item = await getJson("https://browse.wf" + uniqueName.split("/Lotus/StoreItems/").join("/Lotus/"));
			if (item.resultType)
			{
				return data.dict["/Lotus/Language/Items/BlueprintAndItem"].split("|ITEM|").join(await itemName(item.resultType));
			}
			if (item.category && item.era)
			{
				return data.dict["/Lotus/Language/Relics/VoidProjectionName"].split("|ERA|").join(item.era).split("|CATEGORY|").join(item.category);
			}
			return data.dict[item.name] ?? item.name;
		}
		catch (e)
		{
			delete itemNames[uniqueName]; // try again next time
			return uniqueName.split("/").pop();
		}
	})();
}
const timers = { worldState: 0, bountyCycle: 0, invasions: 0, statics: 0, min: 0 };
let lastMin;
const getJson = url => fetch(url, { signal: AbortSignal.timeout(60_000) }).then(r =>
{
	if (!r.ok) throw new Error(url + ": HTTP " + r.status);
	return r.json();
});

async function loadStatics()
{
	const base = "https://browse.wf/warframe-public-export-plus/";
	const [dict, osdict, regions, challenges, missionTypes, factions, incursions] = await Promise.all([
		getJson(base + "dict.en.json"), getJson("https://oracle.browse.wf/dicts/en.json"), getJson(base + "ExportRegions.json"),
		getJson(base + "ExportChallenges.json"), getJson(base + "ExportMissionTypes.json"), getJson(base + "ExportFactions.json"),
		fetch("https://browse.wf/sp-incursions.txt").then(r => r.text()),
	]);
	Object.assign(data, { dict, osdict, ExportRegions: regions, ExportChallenges: challenges, ExportMissionTypes: missionTypes, ExportFactions: factions });
	data.incursions = incursions.split("\n").map(line => line.split(";")).filter(a => a.length == 2).map(a => [parseInt(a[0]), a[1]]);
	log("loaded game data:", Object.keys(regions).length, "nodes");
}

// The next time anything in the world state starts or ends: its dates are { $date: { $numberLong } }.
function nextWorldStateChange(ws, now)
{
	let next = Infinity;
	const walk = x =>
	{
		if (x && typeof x == "object")
		{
			if (x.$date?.$numberLong)
			{
				const t = parseInt(x.$date.$numberLong);
				if (t > now && t < next) next = t;
				return;
			}
			for (const v of Object.values(x)) walk(v);
		}
	};
	walk(ws);
	return next;
}

async function refreshData()
{
	const now = Date.now();
	let changed = false;
	try
	{
		if (now >= timers.statics)
		{
			await loadStatics();
			timers.statics = now + 6 * 3600_000;
			changed = true;
		}
		// Things no timer predicts (new fissures, invasions, alerts, events): the page checks this tiny summary each minute too.
		if (now >= timers.min && data.worldState)
		{
			timers.min = now + 60_000;
			const min = await getJson("https://oracle.browse.wf/min");
			if (lastMin && (min.latestEvent != lastMin.latestEvent || min.alerts != lastMin.alerts || min.goals != lastMin.goals || min.fissures != lastMin.fissures))
			{
				timers.worldState = 0;
			}
			if (lastMin && min.invasions != lastMin.invasions)
			{
				timers.invasions = 0;
			}
			lastMin = min;
		}
		if (now >= timers.worldState)
		{
			data.worldState = await getJson("https://oracle.browse.wf/worldState.min.json");
			// a few seconds after the next start/end, so the oracle has caught up; at most an hour
			timers.worldState = Math.min(nextWorldStateChange(data.worldState, now) + 5_000, now + 3600_000);
			timers.min = Math.max(timers.min, now + 60_000);
			changed = true;
		}
		if (now >= timers.bountyCycle)
		{
			data.bountyCycle = await getJson("https://oracle.browse.wf/bounty-cycle");
			timers.bountyCycle = data.bountyCycle.expiry > now ? data.bountyCycle.expiry + 5_000 : now + 60_000;
			changed = true;
		}
		if (now >= timers.invasions)
		{
			const res = await getJson("https://oracle.browse.wf/invasions");
			data.invasions = res.invasions;
			timers.invasions = Math.max(res.expiry * 1000, now + 60_000);
			changed = true;
		}
	}
	catch (e)
	{
		log("data refresh:", e.message);
		for (const k of Object.keys(timers))
		{
			if (timers[k] <= now) timers[k] = now + 60_000;
		}
	}
	return changed;
}

// ---- Per-user rule engine: the page's own live-alerts.js in a sandbox ----
const alertsScript = new vm.Script(fs.readFileSync(path.join(__dirname, "live-alerts.js"), "utf8"), { filename: "live-alerts.js" });
const pageConstants = fs.readFileSync(path.join(__dirname, "page-constants.js"), "utf8");
const tauNodesSource = fs.readFileSync(path.join(__dirname, "tauNodes.js"), "utf8");

// A Date whose local-time getters use the user's time zone, so schedules ("6pm-midnight on weekdays") mean their time.
function zonedDate(timeZone)
{
	let fmt;
	try
	{
		fmt = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", weekday: "short", hour: "numeric", minute: "numeric" });
	}
	catch (e)
	{
		fmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hourCycle: "h23", weekday: "short", hour: "numeric", minute: "numeric" });
	}
	const part = (d, type) => fmt.formatToParts(d).find(x => x.type == type).value;
	return class extends Date
	{
		getDay() { return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(part(this, "weekday")); }
		getHours() { return parseInt(part(this, "hour")); }
		getMinutes() { return parseInt(part(this, "minute")); }
	};
}

const sandboxes = new Map(); // email -> { ctx, sent: [] }
function sandbox(email)
{
	const u = state.users[email];
	let box = sandboxes.get(email);
	if (!box || box.timeZone != u.timeZone)
	{
		const sent = [];
		const el = () => ({ addEventListener() {}, appendChild() {}, append() {}, setAttribute() {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, style: {}, textContent: "", innerHTML: "" });
		const ctx = {
			console: { log() {}, warn() {}, error: (...a) => log("[" + email + "]", ...a), trace() {} },
			Date: zonedDate(u.timeZone || "UTC"),
			localStorage: {
				getItem: k => u.settings[k] ?? null,
				setItem: (k, v) =>
				{
					if (u.settings[k] !== String(v))
					{
						u.settings[k] = String(v);
						saveState();
					}
				},
				removeItem: k => { delete u.settings[k]; saveState(); },
			},
			document: { getElementById: el, querySelectorAll: () => [], querySelector: () => null, createElement: el, addEventListener() {} },
			Notification: { permission: "granted", requestPermission: () => Promise.resolve("granted") },
			setInterval() {}, setTimeout() {}, structuredClone,
			__sent: sent,
		};
		ctx.window = ctx;
		vm.createContext(ctx);
		vm.runInContext(pageConstants + "\n" + tauNodesSource + `
const dicts_promise = Promise.resolve(), ExportRegions_promise = Promise.resolve(), ExportChallenges_promise = Promise.resolve(),
	ExportMissionTypes_promise = Promise.resolve(), ExportFactions_promise = Promise.resolve();
function toTitleCase(str) { return str.replace(/[^\\s\\-]+/g, w => w.charAt(0).toUpperCase() + w.substr(1).toLowerCase()); }
function sendNotification(text) { __sent.push(String(text)); }
function isOidMarkedAsCompleted(oid) { return JSON.parse(localStorage.getItem("oids_completed") ?? "[]").includes(oid); }
function getStarredStandingCaps() { try { return JSON.parse(localStorage.getItem("live.standing.starred")) ?? []; } catch (e) { return []; } }
function createCompletionToggle(oid) { return document.createElement("a"); }
function createExpiryBadge(expiry) { return document.createElement("span"); }
function getItemNamePromise(uniqueName) { return __itemName(uniqueName); }
`, ctx, { filename: "page-shims.js" });
		ctx.__itemName = itemName;
		box = { ctx, sent, timeZone: u.timeZone };
		sandboxes.set(email, box);
		setData(ctx);
		alertsScript.runInContext(ctx);
	}
	return box;
}
function setData(ctx)
{
	Object.assign(ctx, {
		dict: data.dict, osdict: data.osdict, ExportRegions: data.ExportRegions, ExportChallenges: data.ExportChallenges,
		ExportMissionTypes: data.ExportMissionTypes, ExportFactions: data.ExportFactions,
		worldState: data.worldState, bountyCycle: data.bountyCycle, invasions: data.invasions,
	});
	if (data.incursions?.length)
	{
		const today = Math.trunc(Date.now() / 86400000) * 86400;
		const row = data.incursions[(today - data.incursions[0][0]) / 86400];
		if (row)
		{
			ctx.incursions_today = row[1].split(",");
			ctx.incursions_expiry = (today + 86400) * 1000;
		}
	}
}

async function evaluateAll()
{
	if (!data.dict || !data.worldState)
	{
		return;
	}
	for (const [email, u] of Object.entries(state.users))
	{
		if (!u.chatId || !u.settings["live.alerts.config"])
		{
			continue;
		}
		try
		{
			const box = sandbox(email);
			setData(box.ctx);
			// invasion reward names come from per-item lookups, loaded first like the page's own 30-second tick does
			await vm.runInContext("alertLoadRewardNames()", box.ctx, { timeout: 5000 });
			vm.runInContext("alertConfig = alertLoadConfig(); evaluateAlertRules();", box.ctx, { timeout: 5000 });
			for (const text of box.sent.splice(0))
			{
				await send(u.chatId, "🔔 " + text);
			}
		}
		catch (e)
		{
			log("rules for", email, "failed:", e.stack || e.message);
			sandboxes.delete(email);
		}
	}
}

// ---- HTTP API ----
function reply(res, status, body)
{
	res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
	res.end(JSON.stringify(body));
}
function readBody(req)
{
	return new Promise((resolve, reject) =>
	{
		let size = 0;
		const chunks = [];
		req.on("data", c =>
		{
			size += c.length;
			if (size > MAX_BODY)
			{
				reject(new Error("too large"));
				req.destroy();
			}
			chunks.push(c);
		});
		req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
		req.on("error", reject);
	});
}
function me(email)
{
	const u = state.users[email];
	return { email, bot: botUsername, telegram: u?.chatId ? { name: u.chatName ?? "" } : null, syncedAt: u?.syncedAt ?? null };
}

http.createServer(async (req, res) =>
{
	try
	{
		const email = await accessEmail(req);
		if (!email)
		{
			return reply(res, 401, { error: "not signed in through Cloudflare Access" });
		}
		const route = req.method + " " + req.url.split("?")[0];
		if (route == "GET /api/me")
		{
			return reply(res, 200, me(email));
		}
		if (route == "POST /api/telegram/link")
		{
			if (!botUsername) return reply(res, 503, { error: "the bot isn't ready yet; try again in a minute" });
			const code = crypto.randomBytes(16).toString("base64url");
			linkCodes.set(code, { email, expires: Date.now() + LINK_CODE_TTL });
			for (const [c, l] of linkCodes) if (l.expires < Date.now()) linkCodes.delete(c);
			return reply(res, 200, { url: "https://t.me/" + botUsername + "?start=" + code });
		}
		if (route == "POST /api/telegram/test")
		{
			const u = state.users[email];
			if (!u?.chatId) return reply(res, 400, { error: "Telegram isn't connected" });
			const ok = await send(u.chatId, "🔔 Test alert from " + SITE_URL + " — phone alerts are working.");
			return reply(res, ok ? 200 : 502, ok ? { ok } : { error: "Telegram didn't accept the message" });
		}
		if (route == "POST /api/telegram/unlink")
		{
			const u = state.users[email];
			if (u?.chatId)
			{
				await send(u.chatId, "Disconnected from " + SITE_URL + ": no more Warframe alerts will be sent here.");
				delete u.chatId;
				saveState();
			}
			return reply(res, 200, me(email));
		}
		if (route == "PUT /api/settings")
		{
			const body = JSON.parse(await readBody(req));
			const u = user(email);
			for (const key of SYNCED_KEYS)
			{
				if (key == "live.alerts.sent") continue; // the server keeps its own record of what it sent
				if (typeof body.settings?.[key] == "string") u.settings[key] = body.settings[key];
				else if (body.settings && body.settings[key] === null) delete u.settings[key];
			}
			if (typeof body.timeZone == "string" && body.timeZone.length < 64) u.timeZone = body.timeZone;
			u.syncedAt = Date.now();
			saveState();
			return reply(res, 200, me(email));
		}
		return reply(res, 404, { error: "no such endpoint" });
	}
	catch (e)
	{
		log("request failed:", e.message);
		return reply(res, 500, { error: "server error" });
	}
}).listen(PORT, "127.0.0.1", () => log("listening on 127.0.0.1:" + PORT));

// ---- Main loop ----
if (TOKEN)
{
	pollTelegram();
}
else
{
	log("no TELEGRAM_BOT_TOKEN: not reading or sending Telegram messages");
}
(async function tick()
{
	await refreshData();
	await evaluateAll();
	setTimeout(tick, 30_000);
})();
