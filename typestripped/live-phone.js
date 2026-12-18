// Phone alerts through Telegram, for the hosted copy of this page (see server/wf-alerts.js). Only shows up where the
// server answers /api/me, so it stays hidden anywhere else (e.g. a local dev server).
//
// The "Phone alerts" panel at the top of the Alert rules menu connects a Telegram chat, and this browser's alert
// settings (rules, ticked-off events, starred syndicates, time zone) are copied to the server whenever they change,
// so it can send matches while no tab is open.
const PHONE_SYNCED_KEYS = ["live.alerts.config", "oids_completed", "live.standing.starred", "live.cryobells"];
let phoneMe;
let phoneLastSynced = "";
let phoneWaitingForLink = 0;
async function phoneApi(method, path, body) {
    const res = await fetch("/api/" + path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
        credentials: "same-origin",
    });
    const json = await res.json().catch(() => ({ error: "HTTP " + res.status }));
    if (!res.ok) {
        throw new Error(json.error ?? "HTTP " + res.status);
    }
    return json;
}
function phoneSettingsSnapshot() {
    return JSON.stringify({
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        settings: Object.fromEntries(PHONE_SYNCED_KEYS.map(key => [key, localStorage.getItem(key)])),
    });
}
// Copies the settings to the server if they changed since the last copy. Not while the alert rules are open for
// editing, so the server doesn't alert on a rule that's still being narrowed down; closing the editor copies them.
async function phoneSync() {
    const snapshot = phoneSettingsSnapshot();
    if (!phoneMe || snapshot == phoneLastSynced || document.getElementById("alert-rules-modal")?.classList.contains("show")) {
        return;
    }
    try {
        phoneMe = await phoneApi("PUT", "settings", JSON.parse(snapshot));
        phoneLastSynced = snapshot;
    }
    catch (e) {
        console.error("Couldn't copy alert settings to the server:", e);
    }
}
function phoneRender(message) {
    const root = document.getElementById("phone-alerts");
    if (!root || !phoneMe) {
        return;
    }
    root.classList.remove("d-none");
    root.innerHTML = "";
    const title = document.createElement("div");
    title.className = "fw-bold mb-1";
    title.textContent = "📱 Phone alerts (Telegram)";
    const text = document.createElement("div");
    text.className = "small text-secondary mb-2";
    const buttons = document.createElement("div");
    buttons.className = "d-flex flex-wrap gap-2";
    const button = (label, style, onclick) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm " + style;
        b.textContent = label;
        b.onclick = async () => {
            b.disabled = true;
            try {
                await onclick();
            }
            catch (e) {
                phoneRender("⚠️ " + e.message);
            }
            finally {
                b.disabled = false;
            }
        };
        buttons.appendChild(b);
    };
    if (phoneMe.telegram) {
        text.textContent = "Connected" + (phoneMe.telegram.name ? " to " + phoneMe.telegram.name + "'s Telegram" : "")
            + " as " + phoneMe.email + ". The rules below are sent to your phone by the server, following their schedules, even with this page closed. "
            + "Rules set to \"Highlight only\" stay on the page.";
        button("Send a test message", "btn-outline-primary", async () => {
            await phoneApi("POST", "telegram/test");
            phoneRender("✅ Test message sent.");
        });
        button("Disconnect", "btn-outline-danger", async () => {
            phoneMe = await phoneApi("POST", "telegram/unlink");
            phoneRender();
        });
    }
    else {
        text.textContent = "Get the rules below on your phone through Telegram, even with this page closed (signed in as " + phoneMe.email + ").";
        button("Connect Telegram", "btn-primary", async () => {
            // Open the tab first: browsers block windows opened after an await
            const tab = window.open("about:blank", "_blank");
            try {
                const { url } = await phoneApi("POST", "telegram/link");
                if (tab) {
                    tab.location.href = url;
                }
                else {
                    location.href = url;
                }
                phoneWaitingForLink = Date.now() + 15 * 60_000;
                phoneRender("Tap Start in Telegram to finish connecting. This updates by itself.");
            }
            catch (e) {
                tab?.close();
                throw e;
            }
        });
    }
    root.append(title, text, buttons);
    if (message) {
        const note = document.createElement("div");
        note.className = "small mt-2";
        note.textContent = message;
        root.appendChild(note);
    }
}
(async () => {
    try {
        phoneMe = await phoneApi("GET", "me");
    }
    catch (e) {
        return; // not the hosted site
    }
    phoneRender();
    await phoneSync();
    setInterval(phoneSync, 5000);
    document.addEventListener("visibilitychange", () => phoneSync());
    document.getElementById("alert-rules-modal")?.addEventListener("hidden.bs.modal", () => phoneSync());
    // While a link is pending, and whenever the menu is opened, pick up the connection made in Telegram
    setInterval(async () => {
        if (phoneWaitingForLink > Date.now() && !phoneMe?.telegram) {
            try {
                phoneMe = await phoneApi("GET", "me");
                if (phoneMe.telegram) {
                    phoneWaitingForLink = 0;
                    phoneRender("✅ Connected.");
                }
            }
            catch (e) {
                console.error(e);
            }
        }
    }, 3000);
    document.getElementById("alert-rules-modal")?.addEventListener("show.bs.modal", async () => {
        try {
            phoneMe = await phoneApi("GET", "me");
            phoneRender();
        }
        catch (e) {
            console.error(e);
        }
    });
})();
//# sourceMappingURL=live-phone.js.map