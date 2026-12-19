const ALERT_CONFIG_KEY = "live.alerts.config";
const ALERT_SENT_KEY = "live.alerts.sent";
const ALERT_NO_EXPIRY = Number.MAX_SAFE_INTEGER;
const ALERT_SENT_MAX_AGE = 14 * 24 * 60 * 60 * 1000; // how long to remember alerts for events without an expiry
const alertKindNames = {
    fissure: "Void Fissure",
    sortie: "Sortie",
    archonhunt: "Archon Hunt",
    bounty: "Bounty",
    invasion: "Invasion",
    incursion: "Steel Path Incursion",
    circuit: "Circuit",
    vendor: "Vendor Restock",
    archimedea: "Elite Archimedea",
    netracell: "Netracells",
    standing: "Daily Standing",
    cryobell: "Cryobells",
};
const alertFieldNames = {
    fissureVariant: "Fissure type",
    era: "Relic era",
    board: "Bounty board",
    tier: "Bounty tier",
    objective: "Bonus objective",
    reward: "Reward",
    circuitReward: "Circuit reward",
    vendor: "Vendor",
    archimedea: "Archimedea",
    deviation: "Deviation",
    risk: "Risk",
    personalModifier: "Personal modifier",
    archon: "Archon",
    missionType: "Mission type",
    node: "Node",
    faction: "Faction",
    modifier: "Sortie modifier",
};
const alertKindFields = {
    fissure: ["fissureVariant", "era", "missionType", "node", "faction"],
    sortie: ["missionType", "node", "faction", "modifier"],
    archonhunt: ["archon", "missionType", "node"],
    bounty: ["board", "tier", "objective", "missionType", "node", "faction"],
    invasion: ["reward", "missionType", "node", "faction"],
    incursion: ["missionType", "node", "faction"],
    circuit: ["circuitReward"],
    vendor: ["vendor"],
    archimedea: ["archimedea", "missionType", "faction", "deviation", "risk", "personalModifier"],
    netracell: [],
    standing: [],
    cryobell: [],
};
const alertAllFields = ["fissureVariant", "era", "board", "tier", "objective", "reward", "circuitReward", "vendor", "archimedea", "deviation", "risk", "personalModifier", "archon", "missionType", "node", "faction", "modifier"];
// The Archon Hunt's boss decides which colour of Archon Shard it drops.
const alertArchons = {
    SORTIE_BOSS_AMAR: "Amar (Crimson shard)",
    SORTIE_BOSS_NIRA: "Nira (Amber shard)",
    SORTIE_BOSS_BOREAL: "Boreal (Azure shard)",
};
const alertVendors = {
    yonta: { name: "Archimedean Yonta: Voidplume Trades", period: "8h" },
    garvon: { name: "Garvon: Portau Cards", period: "8h" },
    acrithisdaily: { name: "Acrithis: Arcane & Captura", period: "daily" },
    tickercrew: { name: "Ticker: Railjack Crew", period: "daily" },
    teshin: { name: "Teshin: Steel Path Honors", period: "weekly" },
    ironwake: { name: "Palladino: Riven Slivers", period: "weekly" },
    bird3shard: { name: "Bird 3: Archon Shard", period: "weekly" },
    yontakuva: { name: "Archimedean Yonta: 35,000 Kuva", period: "weekly" },
    acrithiskuva: { name: "Acrithis: Kuva for Scuttler Husks", period: "weekly" },
    catulastaya: { name: "Catulast: Aya for Distilled Lashali", period: "weekly" },
    natahgasa: { name: "Natahgasa", period: "weekly" },
};
const alertVendorPeriodNames = { "8h": "8-hour", daily: "Daily", weekly: "Weekly" };
const ALERT_WEEK_EPOCH = 1736121600_000; // a Monday 00:00 UTC
// The current restock window of a vendor period, and the id suffix the page's completion toggle uses for it.
function alertVendorCycle(period, now) {
    if (period == "weekly") {
        const week = Math.trunc((now - ALERT_WEEK_EPOCH) / 604800_000);
        return { suffix: week.toString(), start: ALERT_WEEK_EPOCH + week * 604800_000, end: ALERT_WEEK_EPOCH + (week + 1) * 604800_000 };
    }
    const length = (period == "8h" ? 8 : 24) * 3600_000;
    const cycle = Math.trunc(now / length);
    return { suffix: (period == "8h" ? "8h" : "") + cycle, start: cycle * length, end: (cycle + 1) * length };
}
// Cryobells (The Icebind): three form each week (weekly reset) at the ice pillar atop Yuvan Peak and wait there until
// picked up, or until the next reset, when they're lost. At most six can be held (the pillar's three don't count until
// picked up, so you can hold six with three more waiting); each Icebind run uses one. The game doesn't tell the page how
// many someone holds, so the Cryobells card keeps a hand-entered count in live.cryobells: { held, threshold }, where
// threshold is the count to be reminded to spend down from.
const CRYOBELL_WEEKLY = 3;
const CRYOBELL_CAP = 6;
const CRYOBELL_DEFAULT_THRESHOLD = 4; // from 4 held, next week's three no longer all fit
const CRYOBELL_LAST_CALL = 36 * 3600_000; // before the weekly reset
function getCryobellState() {
    let saved = null;
    try {
        saved = JSON.parse(localStorage.getItem("live.cryobells"));
    }
    catch (e) { }
    const clamp = (x, min, fallback) => { const n = Math.trunc(Number(x)); return Number.isFinite(n) ? Math.max(min, Math.min(CRYOBELL_CAP, n)) : fallback; };
    return { held: clamp(saved?.held, 0, 0), threshold: clamp(saved?.threshold, 1, CRYOBELL_DEFAULT_THRESHOLD) };
}
function setCryobellState(state) {
    localStorage.setItem("live.cryobells", JSON.stringify(state));
}
// What's due this week. The pillar's three are lost at the reset unless picked up, and only all fit if at most three are
// held then: mustSpend is how many to use before picking up.
function getCryobellDue(now = Date.now()) {
    const state = getCryobellState();
    const week = Math.trunc((now - ALERT_WEEK_EPOCH) / 604800_000);
    const weekStart = ALERT_WEEK_EPOCH + week * 604800_000;
    const pickupId = "cryobellpickup" + week;
    const pickedUp = isOidMarkedAsCompleted(pickupId);
    return {
        ...state,
        week,
        weekStart,
        weekEnd: weekStart + 604800_000,
        pickupId,
        pickedUp,
        mustSpend: pickedUp ? 0 : Math.max(0, state.held + CRYOBELL_WEEKLY - CRYOBELL_CAP),
        overThreshold: state.held >= state.threshold,
    };
}
// Elite Deep Archimedea (CT_LAB) & Elite Temporal Archimedea (CT_HEX). A few world-state tags are named differently
// in the dictionary (same mapping as conquestRiskTagToLoc & conquestVariableTagToLoc in live.ts).
const alertArchimedeaTypes = {
    CT_LAB: { name: "Elite Deep Archimedea", completionPrefix: "labconquest-", variantPrefix: "LabConquest_" },
    CT_HEX: { name: "Elite Temporal Archimedea", completionPrefix: "hexconquest-", variantPrefix: "HexConquest_" },
};
// The OS dictionary arrives after the page starts (live.ts sets window.osdict); until then this is undefined. A bare
// `osdict` would throw a ReferenceError instead.
function alertOsdict() {
    return window.osdict;
}
const alertConquestRiskLoc = { EMPBlackHole: "MagneticHounds" };
const alertConquestVariableLoc = { DullBlades: "ComboCountChance", Undersupplied: "MaxAmmo" };
// Options for a conquest field: every name the dictionary has under the prefix, keyed by world-state tag, plus any tag
// in this week's conquests that the dictionary doesn't know.
function alertConquestOptions(prefix, tagToLoc, current, label) {
    const locToTag = Object.fromEntries(Object.entries(tagToLoc).map(([tag, loc]) => [loc, tag]));
    const tags = new Set(current);
    for (const key of Object.keys(alertOsdict() ?? {})) {
        if (key.startsWith(prefix) && !key.includes("_Desc")) {
            const loc = key.substring(prefix.length);
            tags.add(locToTag[loc] ?? loc);
        }
    }
    return [...tags].map(tag => [tag, label(tag)]).sort((a, b) => a[1].localeCompare(b[1]));
}
function alertConquestRiskName(tag) {
    return alertOsdict()?.["/Lotus/Language/Conquest/Condition_" + (alertConquestRiskLoc[tag] ?? tag)] ?? tag;
}
function alertConquestVariableName(tag) {
    return alertOsdict()?.["/Lotus/Language/Conquest/PersonalMod_" + (alertConquestVariableLoc[tag] ?? tag)] ?? tag;
}
// Deviations are keyed "LabConquest_X" / "HexConquest_X", as the same name can be a deviation in both.
function alertConquestDeviationName(key) {
    return (key.startsWith("Lab") ? "EDA: " : "ETA: ") + (alertOsdict()?.["/Lotus/Language/Conquest/MissionVariant_" + key] ?? key.split("_").pop());
}
// Invasion rewards, filtered by group: a weapon's blueprint and its parts share one group, so a rule can ask for
// "Karak Wraith" without listing every part. Each group names the item used for its label.
const alertInvasionRewards = [
    { group: "/Lotus/Types/Recipes/Components/OrokinCatalystBlueprint", nameFrom: "/Lotus/Types/Recipes/Components/OrokinCatalystBlueprint" },
    { group: "/Lotus/Types/Recipes/Components/OrokinReactorBlueprint", nameFrom: "/Lotus/Types/Recipes/Components/OrokinReactorBlueprint" },
    { group: "/Lotus/Types/Recipes/Components/UtilityUnlockerBlueprint", nameFrom: "/Lotus/Types/Recipes/Components/UtilityUnlockerBlueprint" },
    { group: "/Lotus/Types/Recipes/Components/WeaponUtilityUnlockerBlueprint", nameFrom: "/Lotus/Types/Recipes/Components/WeaponUtilityUnlockerBlueprint" },
    { group: "weapon:DeraVandal", nameFrom: "/Lotus/Weapons/ClanTech/Energy/DeraVandal", suffix: " (blueprint or part)" },
    { group: "weapon:KarakWraith", nameFrom: "/Lotus/Weapons/Grineer/LongGuns/GrineerM16Homage/KarakWraith", suffix: " (blueprint or part)" },
    { group: "weapon:LatronWraith", nameFrom: "/Lotus/Weapons/Tenno/LongGuns/WraithLatron/WraithLatron", suffix: " (blueprint or part)" },
    { group: "weapon:SnipetronVandal", nameFrom: "/Lotus/Weapons/Tenno/Rifle/VandalSniperRifle", suffix: " (blueprint or part)" },
    { group: "weapon:StrunWraith", nameFrom: "/Lotus/Weapons/Tenno/Shotgun/ShotgunVandal", suffix: " (blueprint or part)" },
    { group: "weapon:TwinVipersWraith", nameFrom: "/Lotus/Weapons/Grineer/Pistols/WraithTwinVipers/WraithTwinVipers", suffix: " (blueprint or part)" },
    { group: "weapon:GrineerCombatKnife", nameFrom: "/Lotus/Weapons/Grineer/Melee/GrineerCombatKnife/GrineerCombatKnife", suffix: " (blueprint)" },
    { group: "/Lotus/Types/Items/Research/EnergyComponent", nameFrom: "/Lotus/Types/Items/Research/EnergyComponent" },
    { group: "/Lotus/Types/Items/Research/ChemComponent", nameFrom: "/Lotus/Types/Items/Research/ChemComponent" },
    { group: "/Lotus/Types/Items/Research/BioComponent", nameFrom: "/Lotus/Types/Items/Research/BioComponent" },
    { group: "/Lotus/Types/Items/MiscItems/InfestedAladCoordinate", nameFrom: "/Lotus/Types/Items/MiscItems/InfestedAladCoordinate" },
];
function alertInvasionRewardGroup(itemType) {
    const match = itemType.match(/\/Recipes\/Weapons\/(?:WeaponParts\/)?([^/]+)$/);
    if (match) {
        const weapon = alertInvasionRewards.find(x => x.group.startsWith("weapon:") && match[1].startsWith(x.group.substring(7)));
        if (weapon) {
            return weapon.group;
        }
    }
    return itemType;
}
// Item names come from per-item lookups, so they're loaded ahead of time and cached here.
const alertItemNames = {};
function alertLoadItemNames(uniqueNames) {
    return Promise.all(uniqueNames.filter(x => !(x in alertItemNames)).map(x => getItemNamePromise(x).then(name => {
        alertItemNames[x] = name;
    }))).then(() => { });
}
function alertItemName(uniqueName) {
    return alertItemNames[uniqueName] ?? uniqueName.split("/").pop();
}
// Invasion mission types as the oracle reports them.
const alertInvasionMissionTypes = {
    Exterminate: "MT_EXTERMINATION",
    Sabotage: "MT_SABOTAGE",
    Capture: "MT_CAPTURE",
    Territory: "MT_TERRITORY",
    Survival: "MT_SURVIVAL",
    MobileDefense: "MT_MOBILE_DEFENSE",
    Defense: "MT_DEFENSE",
    Spy: "MT_INTEL",
    Rescue: "MT_RESCUE",
    Assassination: "MT_ASSASSINATION",
};
// Enemy levels & rewards per bounty tier, as shown in the bounty table on live.php.
const alertBountyTiers = {
    ZarimanSyndicate: [
        ["50-55", "1/2 Voidplume Quills"],
        ["60-65", "2/3 Voidplume Quills"],
        ["70-75", "3/5 Voidplume Quills"],
        ["90-95", "4/6 Voidplume Quills"],
        ["110-115", "5/8 Voidplume Quills"],
    ],
    EntratiLabSyndicate: [
        ["55-60", "1000/1500 standing"],
        ["65-70", "2000/3000 standing"],
        ["75-80", "3000/4500 standing"],
        ["95-100", "4000/6000 standing"],
        ["115-120", "5000/7500 standing"],
    ],
    HexSyndicate: [
        ["65-70", "1000/1500 standing"],
        ["75-80", "2000/3000 standing"],
        ["85-90", "3000/4500 standing"],
        ["95-100", "4000/6000 standing"],
        ["105-110", "5000/7500 standing"],
        ["115-120", "6000/9000 standing"],
        ["125-130", "7500/11250 standing"],
    ],
};
const alertBoards = {
    ZarimanSyndicate: { name: "/Lotus/Language/Syndicates/ZarimanName", challengePrefix: "/Lotus/Types/Challenges/Zariman/" },
    EntratiLabSyndicate: { name: "/Lotus/Language/EntratiLab/EntratiGeneral/EntratiLabSyndicateName", challengePrefix: "/Lotus/Types/Challenges/EntratiLab/" },
    HexSyndicate: { name: "/Lotus/Language/1999/MessengerHexName", challengePrefix: "/Lotus/Types/Challenges/Vania/" },
};
const alertFissureVariants = {
    normal: "Normal",
    hard: "Steel Path",
    storm: "Void Storm (Railjack)",
};
const alertDefaultWindow = { days: [true, true, true, true, true, true, true], start: "00:00", end: "00:00" };
const alertDefaultSchedule = { windows: [alertDefaultWindow] };
// Schedules used to be a single window; accept those (e.g. from an older export) as a one-window schedule.
function alertNormaliseSchedule(schedule) {
    if (!schedule) {
        return undefined;
    }
    if (Array.isArray(schedule.windows)) {
        return schedule;
    }
    return { windows: [{ days: schedule.days, start: schedule.start, end: schedule.end }] };
}
// ---- Config storage ----
function alertNewId() {
    return Date.now().toString(36) + Math.trunc(Math.random() * 1e9).toString(36);
}
function alertLoadConfig() {
    try {
        const config = JSON.parse(localStorage.getItem(ALERT_CONFIG_KEY));
        if (config && config.defaults && Array.isArray(config.rules)) {
            config.defaults.filters ??= {};
            config.defaults.schedule = alertNormaliseSchedule(config.defaults.schedule);
            for (const rule of config.rules) {
                rule.filters ??= {};
                rule.schedule = alertNormaliseSchedule(rule.schedule);
                if (!rule.schedule) {
                    delete rule.schedule;
                }
            }
            return config;
        }
    }
    catch (e) {
        console.error(e);
    }
    return { enabled: false, defaults: { schedule: structuredClone(alertDefaultSchedule), filters: {} }, rules: [] };
}
let alertConfig = alertLoadConfig();
function alertSaveConfig() {
    localStorage.setItem(ALERT_CONFIG_KEY, JSON.stringify(alertConfig));
}
// ---- Matching ----
function alertTimeToMinutes(time) {
    const [h, m] = time.split(":").map(x => parseInt(x));
    return (h || 0) * 60 + (m || 0);
}
function alertIsInWindow(win, date) {
    const start = alertTimeToMinutes(win.start);
    const end = alertTimeToMinutes(win.end);
    const now = date.getHours() * 60 + date.getMinutes();
    const day = date.getDay();
    if (start == end) {
        return win.days[day];
    }
    if (start < end) {
        return win.days[day] && now >= start && now < end;
    }
    // Window wraps past midnight; the early-morning part belongs to the previous day's window.
    if (now >= start) {
        return win.days[day];
    }
    if (now < end) {
        return win.days[(day + 6) % 7];
    }
    return false;
}
function alertIsInSchedule(schedule, date) {
    return schedule.windows.some(x => alertIsInWindow(x, date));
}
function alertEffectiveSchedule(rule) {
    return rule.schedule ?? alertConfig.defaults.schedule ?? alertDefaultSchedule;
}
function alertEffectiveField(rule, field) {
    return rule.filters[field] ?? alertConfig.defaults.filters[field] ?? { allow: [], deny: [] };
}
// Returns why the event was rejected, or undefined if it passes all filters. Events with several values for a
// field (e.g. the 3 missions of a sortie) are rejected if any value is denied and pass if any value is allowed.
function alertRejectDetail(rule, event) {
    for (const field of alertKindFields[rule.kind]) {
        const values = event.attrs[field];
        if (!values) {
            continue;
        }
        const config = alertEffectiveField(rule, field);
        const denied = values.filter(x => config.deny.includes(x));
        if (denied.length != 0) {
            return { field, values: denied, text: alertFieldNames[field] + " is denied: " + alertValueNames(field, denied) };
        }
        if (config.allow.length != 0 && !config.allow.some(x => values.includes(x))) {
            return { field, values, text: alertFieldNames[field] + " is not allowed: " + alertValueNames(field, values) };
        }
    }
    return undefined;
}
function alertRejectReason(rule, event) {
    return alertRejectDetail(rule, event)?.text;
}
function alertValueNames(field, values) {
    const options = alertGetOptions()[field];
    return [...new Set(values)].map(x => options.find(o => o[0] == x)?.[1] ?? x).join(", ");
}
// ---- Events ----
function alertNormaliseChallenge(uniqueName) {
    // Same as getNormalisedChallengeName in wf.browse.oracle: groups the Easy/Hard/VeryHard variants of a challenge.
    let name = uniqueName.split("/").pop();
    const i = ["Easy", "VeryHard", "Hard", "Challenge"].map(x => name.indexOf(x)).find(x => x != -1);
    if (i !== undefined) {
        name = name.substring(0, i);
    }
    return name;
}
// The description says what to do ("Kill 20 enemies as Operator"); the name is flavour text. Without a count
// (for the option list, where Easy/Hard variants are merged) the number is shown as "#".
function alertChallengeText(challenge, withCount) {
    const text = (dict[challenge.description] ?? dict[challenge.name] ?? "").split("\r\n").pop();
    return text.split("|COUNT|").join(withCount ? challenge.requiredCount.toString() : "#").replace(/\|[A-Z_]+\|/g, "").trim();
}
// Nodes newer than the export data, from supplemental-data/tauNodes.js if the page loaded it
function alertSupplementalNode(id) {
    return window.tauNodes?.[id];
}
// Mission types the export data doesn't have yet (Tau's Mayhem, Racket, Harvest...) have internal names we can't know
// until a fissure shows one, so they're also matched by the name tauNodes.js gives their node: "name:Mayhem".
const ALERT_MISSION_NAME_PREFIX = "name:";
// Mission names of supplemental nodes that no export mission type has, as [value, label] options.
function alertSupplementalMissionOptions() {
    const known = new Set(Object.values(ExportMissionTypes).map(x => toTitleCase(dict[x.name] ?? "").toLowerCase()));
    const names = new Set(Object.values(window.tauNodes ?? {}).map((x) => x.missionName));
    return [...names].filter(x => !known.has(x.toLowerCase())).map(x => [ALERT_MISSION_NAME_PREFIX + x, x + " (Tau)"]);
}
function alertMissionTypeName(missionType) {
    if (missionType.startsWith(ALERT_MISSION_NAME_PREFIX)) {
        return missionType.substring(ALERT_MISSION_NAME_PREFIX.length);
    }
    return toTitleCase(dict[ExportMissionTypes[missionType]?.name] ?? missionType.replace(/^MT_/, "").split("_").join(" "));
}
function alertNodeLocation(node) {
    return dict[node.name] + ", " + dict[node.systemName];
}
// The game shows one fissure per Tau node, the one that started last, while the world state can list two there
// (one normal, one Steel Path) for a while; the older one isn't playable, so it gets no event.
function alertIsOlderTauFissure(fissure, all) {
    if (!fissure.Node.startsWith("TauNode")) {
        return false;
    }
    const start = (x) => parseInt(x.Activation.$date.$numberLong);
    return all.some(x => x !== fissure && x.Node == fissure.Node && start(x) > start(fissure) && start(x) <= Date.now());
}
const ALERT_TAU_INCURSION_NODE = "TauIncursion";
function alertCollectEvents() {
    const events = [];
    const worldState = window.worldState;
    if (worldState) {
        for (const fissure of worldState.ActiveMissions ?? []) {
            if (alertIsOlderTauFissure(fissure, worldState.ActiveMissions)) {
                continue;
            }
            // A node newer than the export data (e.g. Tau, until it's added) still gets an event, from what the world
            // state says: its mission type, which the game may show under another name, and no faction.
            const node = ExportRegions[fissure.Node];
            const extra = node ? undefined : alertSupplementalNode(fissure.Node);
            const variant = fissure.Hard ? "hard" : "normal";
            events.push({
                id: fissure._id.$oid,
                kind: "fissure",
                activation: parseInt(fissure.Activation.$date.$numberLong),
                expiry: parseInt(fissure.Expiry.$date.$numberLong),
                label: (fissureTiers[fissure.Modifier] ?? fissure.Modifier) + " "
                    + (node ? toTitleCase(dict[node.missionName]) : extra ? extra.missionName : alertMissionTypeName(fissure.MissionType))
                    + (fissure.Hard ? " (Steel Path)" : "")
                    + (node ? " - " + toTitleCase(dict[ExportFactions[node.faction]?.name] ?? "") : extra ? " - " + extra.faction : "")
                    + " @ " + (node ? alertNodeLocation(node) : extra ? extra.name + ", " + extra.systemName : fissure.Node),
                attrs: {
                    fissureVariant: [variant],
                    era: [fissure.Modifier],
                    missionType: [node?.missionType ?? fissure.MissionType, ...(extra ? [ALERT_MISSION_NAME_PREFIX + extra.missionName] : [])],
                    node: [fissure.Node],
                    faction: node ? [node.faction] : [], // unknown: passes deny lists, fails allow lists
                },
            });
        }
        for (const storm of worldState.VoidStorms ?? []) {
            const node = ExportRegions[storm.Node];
            if (!node) {
                continue;
            }
            events.push({
                id: storm._id.$oid,
                kind: "fissure",
                activation: parseInt(storm.Activation.$date.$numberLong),
                expiry: parseInt(storm.Expiry.$date.$numberLong),
                label: (fissureTiers[storm.ActiveMissionTier] ?? storm.ActiveMissionTier) + " Void Storm - " + toTitleCase(dict[node.missionName]) + " @ " + alertNodeLocation(node),
                attrs: {
                    fissureVariant: ["storm"],
                    era: [storm.ActiveMissionTier],
                    missionType: [node.missionType],
                    node: [storm.Node],
                    faction: [node.faction],
                },
            });
        }
        for (const sortie of worldState.Sorties ?? []) {
            const nodes = sortie.Variants.map(x => ExportRegions[x.node]).filter(x => x);
            events.push({
                id: sortie._id.$oid,
                kind: "sortie",
                activation: parseInt(sortie.Activation.$date.$numberLong),
                expiry: parseInt(sortie.Expiry.$date.$numberLong),
                label: "Sortie: " + sortie.Variants.map(x => toTitleCase(dict[ExportMissionTypes[x.missionType]?.name] ?? x.missionType) + " (" + (sortieModifiers[x.modifierType] ?? x.modifierType) + ")").join(", "),
                attrs: {
                    missionType: sortie.Variants.map(x => x.missionType),
                    node: sortie.Variants.map(x => x.node),
                    faction: nodes.map(x => x.faction),
                    modifier: sortie.Variants.map(x => x.modifierType),
                },
            });
        }
    }
    if (worldState) {
        for (const hunt of worldState.LiteSorties ?? []) {
            events.push({
                id: hunt._id.$oid, // the Archon Hunt card's completion toggle
                kind: "archonhunt",
                activation: parseInt(hunt.Activation.$date.$numberLong),
                expiry: parseInt(hunt.Expiry.$date.$numberLong),
                label: "Archon Hunt: " + (alertArchons[hunt.Boss] ?? hunt.Boss) + ": "
                    + hunt.Missions.map(x => toTitleCase(dict[ExportMissionTypes[x.missionType]?.name] ?? x.missionType)).join(", "),
                attrs: {
                    archon: [hunt.Boss],
                    missionType: hunt.Missions.map(x => x.missionType),
                    node: hunt.Missions.map(x => x.node),
                },
            });
        }
    }
    const bountyCycle = window.bountyCycle;
    if (bountyCycle) {
        for (const [board, bounties] of Object.entries(bountyCycle.bounties)) {
            if (!alertBoards[board]) {
                continue;
            }
            bounties.forEach((bounty, i) => {
                const node = ExportRegions[bounty.node];
                const challenge = ExportChallenges[bounty.challenge];
                const faction = (board == "ZarimanSyndicate" ? bountyCycle.zarimanFaction : node?.faction);
                events.push({
                    id: "bounty:" + bountyCycle.expiry + ":" + board + ":" + i,
                    kind: "bounty",
                    activation: 0, // the oracle only reports bounties for the current cycle
                    expiry: bountyCycle.expiry,
                    label: dict[alertBoards[board].name] + " bounty " + (i + 1) + ": "
                        + (node ? toTitleCase(dict[node.missionName]) + " @ " + dict[node.name] : bounty.node)
                        + " - " + (challenge ? alertChallengeText(challenge, true) : bounty.challenge),
                    attrs: {
                        board: [board],
                        tier: [board + ":" + i],
                        objective: [alertNormaliseChallenge(bounty.challenge)],
                        missionType: node ? [node.missionType] : [],
                        node: [bounty.node],
                        faction: faction ? [faction] : [],
                    },
                });
            });
        }
    }
    const invasions = window.invasions;
    if (invasions) {
        for (const invasion of invasions) {
            const node = ExportRegions[invasion.node];
            const reward = invasion.allyPay[0];
            if (!reward) {
                continue;
            }
            // Each side of an invasion is its own event, as each has its own reward. Infested invasions only have one
            // side; otherwise the enemy is whoever is on the other side.
            const other = invasions.find(x => x.id == invasion.id && x.ally != invasion.ally);
            const enemy = other ? other.ally : "FC_INFESTATION";
            const missionType = alertInvasionMissionTypes[invasion.missions[0]];
            events.push({
                id: "invasion:" + invasion.id + ":" + invasion.ally,
                completionId: invasion.id,
                kind: "invasion",
                activation: 0, // the oracle only reports invasions that are still running
                expiry: ALERT_NO_EXPIRY,
                label: "Invasion: " + reward.ItemCount + "x " + alertItemName(reward.ItemType) + " - "
                    + toTitleCase(dict[ExportMissionTypes[missionType]?.name] ?? invasion.missions[0])
                    + " vs " + toTitleCase(dict[ExportFactions[enemy]?.name] ?? enemy)
                    + " @ " + (node ? alertNodeLocation(node) : invasion.node),
                attrs: {
                    reward: [alertInvasionRewardGroup(reward.ItemType)],
                    missionType: missionType ? [missionType] : [],
                    node: [invasion.node],
                    faction: [enemy],
                },
            });
        }
    }
    const incursions = window.incursions_today;
    if (incursions) {
        incursions.forEach((nodeName, i) => {
            const node = ExportRegions[nodeName];
            if (!node) {
                return;
            }
            events.push({
                id: "incursion:" + window.incursions_expiry + ":" + i,
                kind: "incursion",
                activation: window.incursions_expiry - 86400000,
                expiry: window.incursions_expiry,
                label: "Steel Path Incursion: " + toTitleCase(dict[node.missionName]) + " - " + toTitleCase(dict[ExportFactions[node.faction]?.name] ?? "")
                    + " @ " + alertNodeLocation(node),
                attrs: {
                    missionType: [node.missionType],
                    node: [nodeName],
                    faction: [node.faction],
                },
            });
        });
        // Tau's daily Steel Path incursion isn't in any data we have, so it's one event with no mission, under a stand-in
        // node (ALERT_TAU_INCURSION_NODE) that a rule can allow, so it can at least be highlighted every day.
        events.push({
            id: "incursion:" + window.incursions_expiry + ":tau",
            kind: "incursion",
            activation: window.incursions_expiry - 86400000,
            expiry: window.incursions_expiry,
            label: "Steel Path Incursion: Tau (check the star chart for its mission)",
            attrs: {
                missionType: [],
                node: [ALERT_TAU_INCURSION_NODE],
                faction: [],
            },
        });
    }
    // The Circuit's weekly choices: Warframes in normal mode, Incarnon Genesis adapters in Steel Path. Each mode is one
    // event; a rule matches if any of its choices is allowed.
    if (window.dict && typeof frameChoices != "undefined") {
        const week = Math.trunc((Date.now() - CIRCUIT_EPOCH) / 604800000);
        const weekStart = CIRCUIT_EPOCH + week * 604800000;
        for (const [mode, name, choices] of [["normal", "Normal", frameChoices], ["hard", "Steel Path", weaponChoices]]) {
            const rewards = choices[week % choices.length];
            events.push({
                id: "circuit-" + mode + "-" + week,
                kind: "circuit",
                activation: weekStart,
                expiry: weekStart + 604800000,
                label: "The Circuit (" + name + "): " + rewards.map(x => dict[x] ?? x).join(" · "),
                attrs: {
                    circuitReward: rewards,
                },
            });
        }
    }
    // Elite Archimedea: one event per type per week, with the elite (CD_HARD) risks.
    for (const conquest of window.worldState?.Conquests ?? []) {
        const type = alertArchimedeaTypes[conquest.Type];
        if (!type) {
            continue;
        }
        const expiry = parseInt(conquest.Expiry.$date.$numberLong);
        events.push({
            id: "archimedea:" + conquest.Type + ":" + expiry,
            completionId: type.completionPrefix + expiry,
            kind: "archimedea",
            activation: parseInt(conquest.Activation.$date.$numberLong),
            expiry: expiry,
            label: type.name + ": " + conquest.Missions.map(x => alertMissionTypeName(x.missionType)).join(" · "),
            attrs: {
                archimedea: [conquest.Type],
                missionType: conquest.Missions.map(x => x.missionType),
                faction: conquest.Missions.map(x => x.faction),
                deviation: conquest.Missions.map(x => type.variantPrefix + x.difficulties[0].deviation),
                risk: conquest.Missions.flatMap(x => (x.difficulties[1] ?? x.difficulties[0]).risks),
                personalModifier: conquest.Variables,
            },
        });
    }
    // Netracells: 5 runs a week on the Circuit's weekly reset. Done once the 5th box is ticked.
    if (typeof CIRCUIT_EPOCH != "undefined") {
        const week = Math.trunc((Date.now() - CIRCUIT_EPOCH) / 604800000);
        const weekStart = CIRCUIT_EPOCH + week * 604800000;
        const done = [1, 2, 3, 4, 5].filter(i => isOidMarkedAsCompleted("netracell" + i + "-" + week)).length;
        events.push({
            id: "netracell-" + week,
            completionId: "netracell5-" + week,
            kind: "netracell",
            activation: weekStart,
            expiry: weekStart + 604800000,
            label: "Netracells (" + done + "/5 done this week)",
            attrs: {},
        });
    }
    // Daily standing: one event per starred cap (stars are set on the Daily Standing card), until ticked as capped.
    if (typeof standingCaps != "undefined" && typeof getStarredStandingCaps == "function") {
        const day = Math.trunc(Date.now() / 86400000);
        const starred = getStarredStandingCaps();
        for (const [bin, names] of standingCaps) {
            if (starred.includes(bin)) {
                events.push({
                    id: "standing-" + bin + "-" + day,
                    kind: "standing",
                    activation: day * 86400000,
                    expiry: (day + 1) * 86400000,
                    label: names.map(x => dict[x] ?? x).join(" · "),
                    attrs: {},
                });
            }
        }
    }
    // Cryobells, from the count on the Cryobells card: pick up this week's (and a last call before the reset), and spend
    // down when holding at least the card's threshold.
    {
        const due = getCryobellDue();
        const spendFirst = due.mustSpend > 0 ? "; use " + due.mustSpend + " first so they all fit" : "";
        if (!due.pickedUp) {
            events.push({
                id: due.pickupId,
                kind: "cryobell",
                period: "weekly",
                activation: due.weekStart,
                expiry: due.weekEnd,
                label: "Cryobells: pick up this week's " + CRYOBELL_WEEKLY + " at Yuvan Peak (holding " + due.held + ")" + spendFirst,
                attrs: {},
            });
            events.push({
                id: "cryobelllastcall" + due.week,
                kind: "cryobell",
                period: "weekly",
                activation: due.weekEnd - CRYOBELL_LAST_CALL,
                expiry: due.weekEnd,
                label: "Cryobells: pick up this week's " + CRYOBELL_WEEKLY + " at Yuvan Peak before the weekly reset, or they're lost" + spendFirst,
                attrs: {},
            });
        }
        if (due.overThreshold) {
            // Once a week while over (the label follows the count)
            events.push({
                id: "cryobellover" + due.week,
                kind: "cryobell",
                period: "weekly",
                activation: due.weekStart,
                expiry: due.weekEnd,
                label: "Cryobells: holding " + due.held + " (reminder at " + due.threshold + "+): run The Icebind to spend some",
                attrs: {},
            });
        }
    }
    // Vendor restocks: each vendor offer is one event per restock.
    for (const [vendor, info] of Object.entries(alertVendors)) {
        const cycle = alertVendorCycle(info.period, Date.now());
        events.push({
            id: vendor + cycle.suffix,
            kind: "vendor",
            activation: cycle.start,
            expiry: cycle.end,
            label: "Restocked: " + info.name,
            period: info.period,
            attrs: {
                vendor: [vendor],
            },
        });
    }
    return events;
}
function alertIsCompleted(event) {
    return isOidMarkedAsCompleted(event.completionId ?? event.id);
}
function alertIsActive(event, now) {
    return now >= event.activation && now < event.expiry;
}
// ---- Evaluation ----
function alertLoadSent() {
    try {
        return JSON.parse(localStorage.getItem(ALERT_SENT_KEY)) ?? {};
    }
    catch (e) {
        return {};
    }
}
// While the rules are open for editing nothing is sent: a rule that's still being narrowed down would fire for
// everything it matches so far. Closing the editor checks again with the finished rules.
let alertEditing = false;
function evaluateAlertRules() {
    if (alertEditing) {
        return;
    }
    if (!alertConfig.enabled || !window.ExportRegions || !window.dict) {
        return;
    }
    const now = Date.now();
    const date = new Date(now);
    const sent = alertLoadSent();
    for (const [id, expiry] of Object.entries(sent)) {
        if (expiry < now) {
            delete sent[id];
        }
    }
    const messages = [];
    for (const event of alertCollectEvents()) {
        if (sent[event.id] || !alertIsActive(event, now) || alertIsCompleted(event)) {
            continue;
        }
        const rules = alertConfig.rules.filter(rule => rule.enabled
            && rule.mode != "highlight"
            && rule.kind == event.kind
            && alertIsInSchedule(alertEffectiveSchedule(rule), date)
            && alertRejectReason(rule, event) === undefined);
        if (rules.length != 0) {
            sent[event.id] = Math.min(event.expiry, now + ALERT_SENT_MAX_AGE);
            messages.push(event.label + " [" + rules.map(x => x.name).join(", ") + "]");
        }
    }
    localStorage.setItem(ALERT_SENT_KEY, JSON.stringify(sent));
    if (messages.length > 3) {
        sendNotification(messages.length + " events match your alert rules:\n" + messages.join("\n"));
    }
    else {
        messages.forEach(x => sendNotification(x));
    }
}
// ---- Highlighting on the page ----
// Marks rows (tagged with data-alert-id by live.ts) green when their event currently passes an enabled rule's
// filters, whatever the schedule says. The schedule only decides notifications: the marker is 🔔 if a matching
// rule's schedule is open right now and 🔕 if not.
function highlightAlertMatches() {
    if (!window.ExportRegions || !window.dict || !window.ExportChallenges) {
        return;
    }
    const now = Date.now();
    const date = new Date(now);
    const matches = {};
    // For events no rule matches: why each rule of that kind turned it down
    const rejects = {};
    const activeEvents = alertCollectEvents();
    for (const event of activeEvents) {
        if (!alertIsActive(event, now)) {
            continue;
        }
        const eventRejects = [];
        for (const rule of alertConfig.rules) {
            if (!rule.enabled || rule.kind != event.kind) {
                continue;
            }
            const reject = alertRejectDetail(rule, event);
            if (reject === undefined) {
                matches[event.id] ??= { open: [], closed: [], highlight: [] };
                matches[event.id][rule.mode == "highlight" ? "highlight" : alertIsInSchedule(alertEffectiveSchedule(rule), date) ? "open" : "closed"].push(rule.name);
            }
            else {
                eventRejects.push({ rule, reject });
            }
        }
        if (!matches[event.id] && eventRejects.length) {
            rejects[event.id] = eventRejects;
        }
    }
    const rejectMarked = new Set();
    document.querySelectorAll("[data-alert-id]").forEach(elm => {
        const id = elm.getAttribute("data-alert-id");
        elm.classList.remove("alert-match");
        elm.querySelector(".alert-match-marker")?.remove();
        elm.querySelectorAll(".alert-reject").forEach(x => {
            x.classList.remove("alert-reject");
            x.removeAttribute("title");
        });
        if (rejects[id]) {
            alertMarkRejects(elm, rejects[id], !rejectMarked.has(id));
            rejectMarked.add(id);
        }
        const match = matches[id];
        if (!match) {
            return;
        }
        elm.classList.add("alert-match");
        const marker = alertEl("span", "alert-match-marker", alertMatchIcon(match) + " ");
        marker.title = alertDescribeMatch(match);
        elm.firstElementChild?.prepend(marker);
    });
    const green = activeEvents.filter(x => matches[x.id]);
    renderAlertMatchesCard(green.filter(x => !alertIsCompleted(x)).map(x => ({ event: x, match: matches[x.id] })), green.filter(x => alertIsCompleted(x)));
}
// Only on parts of the page tagged with data-alert-field / data-alert-value (sorties, Steel Path incursions, the Circuit):
// the values that kept the event out of the green section turn red, and the first row of the event gets a
// marker explaining every rule's reason.
function alertMarkRejects(elm, rejects, withMarker) {
    const parts = elm.querySelectorAll("[data-alert-field]");
    if (parts.length == 0) {
        return;
    }
    parts.forEach(part => {
        const reasons = rejects.filter(x => (x.reject.field == part.getAttribute("data-alert-field") && x.reject.values.includes(part.getAttribute("data-alert-value")))
            || (x.reject.field == "node" && x.reject.values.includes(part.getAttribute("data-alert-node"))));
        if (reasons.length) {
            part.classList.add("alert-reject");
            part.title = reasons.map(x => x.rule.name + ": " + x.reject.text).join("\n");
        }
    });
    if (withMarker) {
        const marker = alertEl("span", "alert-match-marker", "🚫 ");
        marker.title = "No alert rule matches:\n" + rejects.map(x => x.rule.name + ": " + x.reject.text).join("\n");
        elm.firstElementChild?.prepend(marker);
    }
}
// 🔔 = will notify, 🔕 = would notify but it's outside the schedule, ✨ = highlight-only rules
function alertMatchIcon(match) {
    return match.open.length ? "🔔" : match.closed.length ? "🔕" : "✨";
}
function alertDescribeMatch(match) {
    const lines = [];
    if (match.open.length) {
        lines.push("Alerting: " + match.open.join(", "));
    }
    if (match.closed.length) {
        lines.push("Matches, but outside the schedule so no alert right now: " + match.closed.join(", "));
    }
    if (match.highlight.length) {
        lines.push("Highlighted (no notifications): " + match.highlight.join(", "));
    }
    return lines.join("\n");
}
// The summary card at the top of the page: everything currently highlighted green and not marked as completed,
// soonest to expire first.
let alertCompletedListOpen = false;
function alertEventPeriod(event) {
    if (event.period) {
        return event.period;
    }
    if (event.expiry == ALERT_NO_EXPIRY) {
        return undefined;
    }
    if (event.activation <= 0) {
        return event.kind == "bounty" ? "short" : undefined;
    }
    const hours = (event.expiry - event.activation) / 3600_000;
    return hours >= 6 * 24 ? "weekly" : hours >= 20 ? "daily" : hours >= 7 ? "8h" : "short";
}
function renderAlertMatchesCard(open, completed) {
    const card = document.getElementById("alert-matches-card");
    if (!card) {
        return;
    }
    card.classList.toggle("d-none", !alertConfig.rules.some(x => x.enabled));
    document.getElementById("alert-matches-count").textContent = open.length ? "(" + open.length + ")" : "";
    const body = document.getElementById("alert-matches-body");
    // The checkboxes carry Bootstrap tooltips, which would stay on screen if their element went away under the mouse
    body.querySelectorAll("[data-bs-toggle=tooltip]").forEach(x => window.bootstrap.Tooltip.getInstance(x)?.dispose());
    body.innerHTML = "";
    if (open.length == 0) {
        body.appendChild(alertEl("span", "text-secondary", "Nothing matches your alert rules right now."));
    }
    else {
        const table = alertEl("table", "table table-sm table-hover table-borderless mb-0");
        const tbody = alertEl("tbody");
        for (const { event, match } of open.sort((a, b) => a.event.expiry - b.event.expiry)) {
            const period = alertEventPeriod(event);
            const tr = alertEl("tr", "alert-match" + (period ? " alert-period-" + period : ""));
            const kind = alertEl("th", "text-nowrap", alertMatchIcon(match) + " " + alertKindNames[event.kind]);
            if (period) {
                kind.append(" ", alertEl("span", "alert-period-tag", period == "short" ? "<8h" : period));
            }
            kind.title = alertDescribeMatch(match);
            tr.appendChild(kind);
            const td = alertEl("td");
            td.append(event.label + " ");
            if (event.expiry != ALERT_NO_EXPIRY) {
                td.appendChild(createExpiryBadge(event.expiry));
                td.append(" ");
            }
            td.appendChild(createCompletionToggle(event.completionId ?? event.id));
            tr.appendChild(td);
            tr.appendChild(alertEl("td", "text-secondary small text-end", [...match.open, ...match.closed, ...match.highlight].join(", ")));
            tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        body.appendChild(table);
    }
    if (completed.length) {
        // Listed so they can be unmarked here too: fissures, bounties and incursions have no checkbox elsewhere
        const details = alertEl("details", "small text-secondary mt-1");
        details.open = alertCompletedListOpen;
        details.addEventListener("toggle", () => alertCompletedListOpen = details.open);
        details.appendChild(alertEl("summary", undefined, "✓ " + completed.length + " more marked as completed"));
        for (const event of completed.sort((a, b) => a.expiry - b.expiry)) {
            const div = alertEl("div", undefined, alertKindNames[event.kind] + ": " + event.label + " ");
            div.appendChild(createCompletionToggle(event.completionId ?? event.id));
            details.appendChild(div);
        }
        body.appendChild(details);
    }
    const notes = [];
    if (open.some(x => alertMatchIcon(x.match) == "🔕")) {
        notes.push("🔕 = outside your schedule, so no notification right now.");
    }
    if (open.some(x => alertMatchIcon(x.match) == "✨")) {
        notes.push("✨ = highlight-only rule, never notifies.");
    }
    if (notes.length) {
        body.appendChild(alertEl("div", "small text-secondary mt-1", notes.join(" ")));
    }
}
// ---- Settings UI ----
let alertOptionsCache;
let alertOptionsCacheSources = ""; // which late-loading data the cache was built with: rebuild once more has arrived
// The OS dictionary and tauNodes.js both arrive after the page starts, and both add options.
function alertOptionsSources() {
    return (alertOsdict() ? "osdict " : "") + (window.tauNodes ? "tauNodes" : "");
}
function alertGetOptions() {
    if (alertOptionsCache && alertOptionsCacheSources == alertOptionsSources()) {
        return alertOptionsCache;
    }
    const byLabel = (a, b) => a[1].localeCompare(b[1]);
    const objectives = [];
    for (const [board, info] of Object.entries(alertBoards)) {
        const seen = new Set();
        const boardObjectives = [];
        for (const [uniqueName, challenge] of Object.entries(ExportChallenges)) {
            if (uniqueName.startsWith(info.challengePrefix)) {
                const normalised = alertNormaliseChallenge(uniqueName);
                if (!seen.has(normalised)) {
                    seen.add(normalised);
                    boardObjectives.push([normalised, dict[alertBoards[board].name] + ": " + (alertChallengeText(challenge, false) || normalised)]);
                }
            }
        }
        objectives.push(...boardObjectives.sort(byLabel));
    }
    alertOptionsCacheSources = alertOptionsSources();
    alertOptionsCache = {
        fissureVariant: Object.entries(alertFissureVariants),
        era: Object.entries(fissureTiers),
        board: Object.entries(alertBoards).map(([tag, info]) => [tag, dict[info.name] ?? tag]),
        tier: Object.entries(alertBountyTiers).flatMap(([tag, tiers]) => tiers.map(([levels, reward], i) => [tag + ":" + i, (dict[alertBoards[tag].name] ?? tag) + " tier " + (i + 1) + " · level " + levels + " · " + reward])),
        objective: objectives,
        reward: alertRewardOptions(),
        circuitReward: [
            ...[...new Set(weaponChoices.flat())].map(x => [x, "Steel Path: " + (dict[x] ?? x)]).sort(byLabel),
            ...[...new Set(frameChoices.flat())].map(x => [x, "Normal: " + (dict[x] ?? x)]).sort(byLabel),
        ],
        archon: Object.entries(alertArchons),
        archimedea: Object.entries(alertArchimedeaTypes).map(([key, info]) => [key, info.name]),
        deviation: alertConquestOptions("/Lotus/Language/Conquest/MissionVariant_", {}, (window.worldState?.Conquests ?? []).flatMap(c => c.Missions.map(m => (alertArchimedeaTypes[c.Type]?.variantPrefix ?? "") + m.difficulties[0].deviation)), alertConquestDeviationName),
        risk: alertConquestOptions("/Lotus/Language/Conquest/Condition_", alertConquestRiskLoc, (window.worldState?.Conquests ?? []).flatMap(c => c.Missions.flatMap(m => m.difficulties.flatMap(d => d.risks))), alertConquestRiskName),
        personalModifier: alertConquestOptions("/Lotus/Language/Conquest/PersonalMod_", alertConquestVariableLoc, (window.worldState?.Conquests ?? []).flatMap(c => c.Variables), alertConquestVariableName),
        vendor: Object.entries(alertVendors).map(([key, info]) => [key, alertVendorPeriodNames[info.period] + ": " + info.name]),
        missionType: [
            ...Object.entries(ExportMissionTypes).map(([key, value]) => [key, toTitleCase(dict[value.name] ?? key)]),
            // Tau mission types, by name (see ALERT_MISSION_NAME_PREFIX), always offered
            ...alertSupplementalMissionOptions(),
            // Mission types of fissures up right now that the export data doesn't have yet and that aren't on a Tau node
            ...[...new Set((window.worldState?.ActiveMissions ?? []).filter(x => !alertSupplementalNode(x.Node)).map(x => x.MissionType).filter(x => x && !ExportMissionTypes[x]))]
                .map(x => [x, alertMissionTypeName(x)]),
        ].sort(byLabel),
        node: [
            ...Object.entries(ExportRegions).map(([key, node]) => [key, alertNodeLocation(node) + " (" + toTitleCase(dict[node.missionName] ?? node.missionType) + ")"]).sort(byLabel),
            // Nodes the export data doesn't have yet: every one in tauNodes.js, and any other with a fissure up right now
            ...[...new Set([...Object.keys(window.tauNodes ?? {}), ...(window.worldState?.ActiveMissions ?? []).map(x => x.Node)])]
                .filter(x => !ExportRegions[x])
                .map(x => {
                const extra = alertSupplementalNode(x);
                return [x, extra ? extra.name + ", " + extra.systemName + " (" + extra.missionName + ")" : x + " (not in browse.wf's data yet)"];
            })
                .sort((a, b) => a[1].localeCompare(b[1])),
            [ALERT_TAU_INCURSION_NODE, "Tau Steel Path incursion (node unknown)"],
        ],
        faction: Object.entries(ExportFactions).map(([key, value]) => [key, toTitleCase(dict[value.name] ?? key)]).sort(byLabel),
        modifier: Object.entries(sortieModifiers).filter(([key]) => key != "SORTIE_MODIFIER_POISON").map(([key, value]) => [key, value]).sort(byLabel),
    };
    return alertOptionsCache;
}
// Known invasion rewards, plus any reward currently on offer that isn't in that list.
function alertRewardOptions() {
    const options = alertInvasionRewards.map(x => [x.group, alertItemName(x.nameFrom) + (x.suffix ?? "")]);
    for (const invasion of window.invasions ?? []) {
        for (const reward of invasion.allyPay) {
            const group = alertInvasionRewardGroup(reward.ItemType);
            if (!options.some(x => x[0] == group)) {
                options.push([group, alertItemName(reward.ItemType)]);
            }
        }
    }
    return options;
}
function alertEl(tag, className, text) {
    const elm = document.createElement(tag);
    if (className) {
        elm.className = className;
    }
    if (text !== undefined) {
        elm.textContent = text;
    }
    return elm;
}
function alertChanged(rerender) {
    alertSaveConfig();
    highlightAlertMatches();
    if (rerender) {
        renderAlertSettings();
    }
    else {
        renderAlertPreviews();
    }
}
let alertDatalistCount = 0;
function alertRenderValueList(field, values, variant, placeholder) {
    const options = alertGetOptions()[field];
    const labelOf = (value) => options.find(x => x[0] == value)?.[1] ?? value;
    const container = alertEl("div", "d-flex flex-wrap align-items-center gap-1");
    for (const value of values) {
        const chip = alertEl("span", "badge text-bg-" + variant + " d-inline-flex align-items-center", labelOf(value));
        const remove = alertEl("button", "btn-close btn-close-white ms-1");
        remove.style.fontSize = ".5rem";
        remove.title = "Remove";
        remove.onclick = () => {
            values.splice(values.indexOf(value), 1);
            alertChanged(true);
        };
        chip.appendChild(remove);
        container.appendChild(chip);
    }
    if (options.length > 100) {
        // Too many to scroll through (nodes): type to search instead
        const input = alertEl("input", "form-control form-control-sm w-auto");
        input.placeholder = placeholder + " (type to search)";
        const list = alertEl("datalist");
        list.id = "alert-options-" + (++alertDatalistCount);
        input.setAttribute("list", list.id);
        for (const [value, label] of options) {
            if (!values.includes(value)) {
                const option = alertEl("option");
                option.value = label;
                list.appendChild(option);
            }
        }
        input.onchange = () => {
            const option = options.find(x => x[1] == input.value);
            if (option) {
                values.push(option[0]);
                alertChanged(true);
            }
        };
        container.append(input, list);
        return container;
    }
    const select = alertEl("select", "form-select form-select-sm w-auto");
    select.appendChild(alertEl("option", undefined, placeholder));
    for (const [value, label] of options) {
        if (!values.includes(value)) {
            const option = alertEl("option", undefined, label);
            option.value = value;
            select.appendChild(option);
        }
    }
    select.onchange = () => {
        if (select.value && select.selectedIndex != 0) {
            values.push(select.value);
            alertChanged(true);
        }
    };
    container.appendChild(select);
    return container;
}
function alertRenderField(field, owner, isRule) {
    const row = alertEl("div", "row g-2 mb-2 align-items-start");
    const label = alertEl("div", "col-md-3 col-form-label-sm fw-semibold", alertFieldNames[field]);
    row.appendChild(label);
    const body = alertEl("div", "col-md-9");
    row.appendChild(body);
    if (isRule) {
        const mode = alertEl("select", "form-select form-select-sm w-auto mb-1");
        mode.appendChild(alertEl("option", undefined, "Use default"));
        mode.appendChild(alertEl("option", undefined, "Custom"));
        mode.selectedIndex = owner.filters[field] ? 1 : 0;
        mode.onchange = () => {
            if (mode.selectedIndex == 1) {
                owner.filters[field] = structuredClone(alertConfig.defaults.filters[field] ?? { allow: [], deny: [] });
            }
            else {
                delete owner.filters[field];
            }
            alertChanged(true);
        };
        body.appendChild(mode);
        if (!owner.filters[field]) {
            const inherited = alertConfig.defaults.filters[field];
            body.appendChild(alertEl("div", "small text-secondary", inherited && (inherited.allow.length || inherited.deny.length)
                ? "Default: " + alertDescribeField(field, inherited)
                : "Default: anything"));
            return row;
        }
    }
    owner.filters[field] ??= { allow: [], deny: [] };
    const config = owner.filters[field];
    body.appendChild(alertRenderValueList(field, config.allow, "success", "Allow… (empty = anything)"));
    const deny = alertRenderValueList(field, config.deny, "danger", "Deny…");
    deny.classList.add("mt-1");
    body.appendChild(deny);
    return row;
}
function alertDescribeField(field, config) {
    const options = alertGetOptions()[field];
    const labelOf = (value) => options.find(x => x[0] == value)?.[1] ?? value;
    const parts = [];
    if (config.allow.length) {
        parts.push("only " + config.allow.map(labelOf).join(", "));
    }
    if (config.deny.length) {
        parts.push("not " + config.deny.map(labelOf).join(", "));
    }
    return parts.join("; ");
}
const alertDayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function alertRenderSchedule(owner, isRule) {
    const row = alertEl("div", "row g-2 mb-2 align-items-start");
    row.appendChild(alertEl("div", "col-md-3 col-form-label-sm fw-semibold", "Schedule"));
    const body = alertEl("div", "col-md-9");
    row.appendChild(body);
    if (isRule) {
        const mode = alertEl("select", "form-select form-select-sm w-auto mb-1");
        mode.appendChild(alertEl("option", undefined, "Use default"));
        mode.appendChild(alertEl("option", undefined, "Custom"));
        mode.selectedIndex = owner.schedule ? 1 : 0;
        mode.onchange = () => {
            if (mode.selectedIndex == 1) {
                owner.schedule = structuredClone(alertConfig.defaults.schedule ?? alertDefaultSchedule);
            }
            else {
                delete owner.schedule;
            }
            alertChanged(true);
        };
        body.appendChild(mode);
        if (!owner.schedule) {
            body.appendChild(alertEl("div", "small text-secondary", "Default: " + alertDescribeSchedule(alertConfig.defaults.schedule ?? alertDefaultSchedule)));
            return row;
        }
    }
    owner.schedule ??= structuredClone(alertDefaultSchedule);
    const schedule = owner.schedule;
    schedule.windows.forEach((win, index) => {
        const line = alertEl("div", "d-flex flex-wrap align-items-center gap-1 mb-1");
        const days = alertEl("div", "btn-group btn-group-sm me-1");
        alertDayNames.forEach((name, i) => {
            const button = alertEl("button", "btn " + (win.days[i] ? "btn-primary" : "btn-outline-secondary"), name);
            button.type = "button";
            button.onclick = () => {
                win.days[i] = !win.days[i];
                alertChanged(true);
            };
            days.appendChild(button);
        });
        line.appendChild(days);
        const start = alertEl("input", "form-control form-control-sm w-auto");
        start.type = "time";
        start.value = win.start;
        start.onchange = () => {
            win.start = start.value || "00:00";
            alertChanged(false);
        };
        const end = alertEl("input", "form-control form-control-sm w-auto");
        end.type = "time";
        end.value = win.end;
        end.onchange = () => {
            win.end = end.value || "00:00";
            alertChanged(false);
        };
        line.append(alertEl("span", "small", "from"), start, alertEl("span", "small", "to"), end);
        if (schedule.windows.length > 1) {
            const remove = alertEl("button", "btn btn-sm btn-outline-danger ms-1", "Remove");
            remove.type = "button";
            remove.onclick = () => {
                schedule.windows.splice(index, 1);
                alertChanged(true);
            };
            line.appendChild(remove);
        }
        body.appendChild(line);
    });
    const add = alertEl("button", "btn btn-sm btn-outline-secondary mb-1", "+ Add time window");
    add.type = "button";
    add.onclick = () => {
        schedule.windows.push({ days: [false, false, false, false, false, false, false], start: "18:00", end: "23:00" });
        alertChanged(true);
    };
    body.appendChild(add);
    body.appendChild(alertEl("div", "small text-secondary", "Alerts can fire whenever any window is open, so you can give different days different times."
        + " Same start and end time = all day. An end time before the start time runs past midnight."));
    return row;
}
function alertDescribeWindow(win) {
    const days = win.days.every(x => x) ? "every day" : (alertDayNames.filter((_, i) => win.days[i]).join(", ") || "never");
    return days + (win.start == win.end ? ", all day" : ", " + win.start + "–" + win.end);
}
function alertDescribeSchedule(schedule) {
    return schedule.windows.map(alertDescribeWindow).join("; ") || "never";
}
function renderAlertPreviews() {
    const now = Date.now();
    const date = new Date(now);
    const events = alertCollectEvents().filter(x => alertIsActive(x, now));
    document.querySelectorAll("[data-alert-preview]").forEach(elm => {
        const rule = alertConfig.rules.find(x => x.id == elm.getAttribute("data-alert-preview"));
        if (!rule) {
            return;
        }
        const matching = events.filter(x => x.kind == rule.kind && alertRejectReason(rule, x) === undefined);
        const inSchedule = alertIsInSchedule(alertEffectiveSchedule(rule), date);
        elm.innerHTML = "";
        elm.appendChild(alertEl("div", "fw-semibold", matching.length + " active " + (matching.length == 1 ? "event matches" : "events match") + " right now"
            + (matching.length && !inSchedule && rule.mode != "highlight" ? " (highlighted, but outside this rule's schedule, so no alert yet)" : "")));
        for (const event of matching) {
            elm.appendChild(alertEl("div", undefined, "• " + event.label));
        }
        const rejected = events.filter(x => x.kind == rule.kind && !matching.includes(x));
        if (rejected.length) {
            const details = alertEl("details", "mt-1 text-secondary");
            details.appendChild(alertEl("summary", undefined, "Why don't the other " + rejected.length + " match?"));
            for (const event of rejected) {
                details.appendChild(alertEl("div", undefined, "• " + event.label + " — " + alertRejectReason(rule, event)));
            }
            elm.appendChild(details);
        }
    });
}
function renderAlertSettings() {
    const root = document.getElementById("alert-rules-body");
    root.innerHTML = "";
    // Master switch
    {
        const div = alertEl("div", "form-check form-switch mb-3");
        const input = alertEl("input", "form-check-input");
        input.type = "checkbox";
        input.id = "alert-rules-enabled";
        input.checked = alertConfig.enabled;
        input.onchange = () => {
            alertConfig.enabled = input.checked;
            if (input.checked && Notification.permission != "granted") {
                Notification.requestPermission();
            }
            alertChanged(false);
            updateAlertRulesButton();
            evaluateAlertRules();
        };
        const label = alertEl("label", "form-check-label", "Send notifications for events matching these rules (only while this page is open)");
        label.htmlFor = input.id;
        div.append(input, label);
        root.appendChild(div);
    }
    // New rules: at the top so they're reachable without scrolling past every rule. The new rule is added at the end of
    // the list, scrolled to, and its name selected for typing.
    {
        const div = alertEl("div", "d-flex flex-wrap gap-2 mb-3");
        for (const kind of Object.keys(alertKindNames)) {
            const add = alertEl("button", "btn btn-sm btn-primary", "+ " + alertKindNames[kind] + " rule");
            add.onclick = () => {
                const id = alertNewId();
                alertConfig.rules.push({ id, name: "New " + alertKindNames[kind].toLowerCase() + " rule", enabled: true, kind, filters: {} });
                alertChanged(true);
                const card = document.querySelector("[data-alert-rule=\"" + id + "\"]");
                card?.scrollIntoView({ block: "start" });
                const name = card?.querySelector("input.form-control");
                name?.focus();
                name?.select();
            };
            div.appendChild(add);
        }
        root.appendChild(div);
    }
    // Defaults
    {
        const card = alertEl("div", "card mb-3");
        card.appendChild(alertEl("div", "card-header fw-semibold", "Defaults (used by every rule unless the rule overrides them)"));
        const body = alertEl("div", "card-body");
        body.appendChild(alertRenderSchedule(alertConfig.defaults, false));
        for (const field of alertAllFields) {
            body.appendChild(alertRenderField(field, alertConfig.defaults, false));
        }
        card.appendChild(body);
        root.appendChild(card);
    }
    // Rules
    alertConfig.rules.forEach((rule, index) => {
        const card = alertEl("div", "card mb-3" + (rule.enabled ? "" : " opacity-75"));
        card.setAttribute("data-alert-rule", rule.id);
        const header = alertEl("div", "card-header d-flex align-items-center gap-2");
        const enabled = alertEl("input", "form-check-input mt-0");
        enabled.type = "checkbox";
        enabled.checked = rule.enabled;
        enabled.title = "Enabled";
        enabled.onchange = () => {
            rule.enabled = enabled.checked;
            alertChanged(true);
        };
        const name = alertEl("input", "form-control form-control-sm");
        name.value = rule.name;
        name.onchange = () => {
            rule.name = name.value;
            alertChanged(false);
        };
        const kind = alertEl("select", "form-select form-select-sm w-auto");
        for (const [key, label] of Object.entries(alertKindNames)) {
            const option = alertEl("option", undefined, label);
            option.value = key;
            kind.appendChild(option);
        }
        kind.value = rule.kind;
        kind.onchange = () => {
            rule.kind = kind.value;
            alertChanged(true);
        };
        const duplicate = alertEl("button", "btn btn-sm btn-outline-secondary", "Copy");
        duplicate.onclick = () => {
            const copy = structuredClone(rule);
            copy.id = alertNewId();
            copy.name += " (copy)";
            alertConfig.rules.splice(index + 1, 0, copy);
            alertChanged(true);
        };
        const remove = alertEl("button", "btn btn-sm btn-outline-danger", "Delete");
        remove.onclick = () => {
            if (confirm("Delete the rule \"" + rule.name + "\"?")) {
                alertConfig.rules.splice(index, 1);
                alertChanged(true);
            }
        };
        const mode = alertEl("select", "form-select form-select-sm w-auto");
        mode.title = "Alert: green box + notifications (phone, etc.). Highlight: green box only, never notifies.";
        for (const [value, label] of [["alert", "🔔 Alert"], ["highlight", "✨ Highlight only"]]) {
            const option = alertEl("option", undefined, label);
            option.value = value;
            mode.appendChild(option);
        }
        mode.value = rule.mode ?? "alert";
        mode.onchange = () => {
            if (mode.value == "highlight") {
                rule.mode = "highlight";
            }
            else {
                delete rule.mode;
            }
            alertChanged(true);
        };
        header.append(enabled, name, kind, mode, duplicate, remove);
        card.appendChild(header);
        const body = alertEl("div", "card-body");
        if (rule.mode == "highlight") {
            body.appendChild(alertEl("div", "small text-secondary mb-2", "Highlight only: matches show in the green box and are highlighted on the page, but never send a notification, so no schedule is needed."));
        }
        else {
            body.appendChild(alertRenderSchedule(rule, true));
        }
        if (rule.kind == "cryobell") {
            body.appendChild(alertEl("div", "small text-secondary mb-2", "Uses the count on the Cryobells card: picking up this week's three (with a last call 36 hours before the weekly reset), and spending down when holding at least the card's reminder threshold."));
        }
        if (rule.kind == "standing") {
            body.appendChild(alertEl("div", "small text-secondary mb-2", "Matches the syndicates you star (★) on the Daily Standing card, until you tick them as capped for the day."));
        }
        for (const field of alertKindFields[rule.kind]) {
            body.appendChild(alertRenderField(field, rule, true));
        }
        const preview = alertEl("div", "small border-top pt-2");
        preview.setAttribute("data-alert-preview", rule.id);
        body.appendChild(preview);
        card.appendChild(body);
        root.appendChild(card);
    });
    // Actions
    {
        const div = alertEl("div", "d-flex flex-wrap gap-2 mb-3");
        const test = alertEl("button", "btn btn-sm btn-outline-secondary ms-auto", "Send test notification");
        test.onclick = () => {
            if (Notification.permission != "granted") {
                Notification.requestPermission().then(() => sendNotification("This is an example notification."));
            }
            else {
                sendNotification("This is an example notification.");
            }
        };
        const reset = alertEl("button", "btn btn-sm btn-outline-secondary", "Forget sent alerts");
        reset.title = "Lets events that already alerted alert again";
        reset.onclick = () => {
            localStorage.removeItem(ALERT_SENT_KEY);
            evaluateAlertRules();
        };
        div.append(test, reset);
        root.appendChild(div);
    }
    // Import / export
    {
        const details = alertEl("details");
        details.appendChild(alertEl("summary", "small text-secondary", "Import / export rules"));
        const textarea = alertEl("textarea", "form-control form-control-sm font-monospace mt-2");
        textarea.rows = 6;
        textarea.value = JSON.stringify(alertConfig, undefined, "\t");
        const apply = alertEl("button", "btn btn-sm btn-outline-primary mt-2", "Replace my rules with this");
        apply.onclick = () => {
            try {
                const config = JSON.parse(textarea.value);
                if (!config || !config.defaults || !Array.isArray(config.rules)) {
                    throw new Error("Missing defaults or rules");
                }
                localStorage.setItem(ALERT_CONFIG_KEY, JSON.stringify(config));
                alertConfig = alertLoadConfig();
                alertChanged(true);
                updateAlertRulesButton();
            }
            catch (e) {
                alert("That doesn't look like a valid rules export: " + e.message);
            }
        };
        details.append(textarea, apply);
        root.appendChild(details);
    }
    renderAlertPreviews();
}
function updateAlertRulesButton() {
    const button = document.getElementById("alert-rules-button");
    const count = alertConfig.rules.filter(x => x.enabled).length;
    button.textContent = (alertConfig.enabled ? "🔔" : "🔕") + " Alert rules" + (count ? " (" + count + ")" : "");
}
updateAlertRulesButton();
document.getElementById("alert-rules-modal").addEventListener("show.bs.modal", async () => {
    alertEditing = true;
    document.getElementById("alert-rules-body").textContent = "Loading...";
    await dicts_promise;
    await Promise.all([ExportRegions_promise, ExportChallenges_promise, ExportMissionTypes_promise, ExportFactions_promise]);
    await alertLoadRewardNames();
    alertOptionsCache = undefined; // reward options depend on the invasions currently running
    alertConfig = alertLoadConfig(); // pick up changes made in another tab
    renderAlertSettings();
});
document.getElementById("alert-rules-modal").addEventListener("hidden.bs.modal", () => {
    alertEditing = false;
    alertLoadRewardNames().then(() => evaluateAlertRules());
});
function alertLoadRewardNames() {
    return alertLoadItemNames([
        ...alertInvasionRewards.map(x => x.nameFrom),
        ...(window.invasions ?? []).flatMap(x => x.allyPay.map(y => y.ItemType)),
    ]).catch(e => console.error(e));
}
// Check every 30 seconds, so a schedule window opening fires alerts for events that are already running.
Promise.all([dicts_promise, ExportRegions_promise, ExportChallenges_promise, ExportMissionTypes_promise, ExportFactions_promise]).then(() => {
    const tick = async () => {
        await alertLoadRewardNames();
        evaluateAlertRules();
        highlightAlertMatches();
    };
    setInterval(tick, 30_000);
    setTimeout(tick, 5_000);
});
//# sourceMappingURL=live-alerts.js.map