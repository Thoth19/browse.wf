// Starting settings for a browser's first visit to this site (live.alerts.config, live.standing.starred, live.collapse.*,
// live.notif.*): each key the browser doesn't already have is written once, then live.defaults.applied records that, so
// anything the visitor changes or turns off afterwards stays that way. Bump the version to offer keys added later.
// addRules: alert rules appended (once, with that version) to a browser's rules unless it has one with the same id.
window.liveDefaultSettings = {
	version: 3,
	addRules: [
		{ id: "cryobells-default", name: "Cryobells: pick up & spend down", enabled: true, kind: "cryobell", filters: {} },
		{ id: "tau-incursion-default", name: "Tau Steel Path incursion (check in game)", enabled: true, kind: "incursion", filters: { node: { allow: ["TauIncursion"], deny: [] } }, mode: "highlight" },
	],
	// Exported from Thoth19's own browser on 2026-12-15 (the layout lives in liveLayout.js)
	settings: {
		"live.alerts.config": "{\"enabled\":true,\"defaults\":{\"schedule\":{\"windows\":[{\"days\":[true,false,false,false,false,false,true],\"start\":\"08:00\",\"end\":\"23:59\"},{\"days\":[false,true,true,true,true,true,false],\"start\":\"18:00\",\"end\":\"23:59\"},{\"days\":[true,true,true,true,true,true,true],\"start\":\"00:00\",\"end\":\"01:00\"}]},\"filters\":{\"fissureVariant\":{\"allow\":[],\"deny\":[]},\"era\":{\"allow\":[],\"deny\":[]},\"board\":{\"allow\":[],\"deny\":[]},\"objective\":{\"allow\":[],\"deny\":[]},\"missionType\":{\"allow\":[],\"deny\":[]},\"faction\":{\"allow\":[],\"deny\":[]},\"modifier\":{\"allow\":[],\"deny\":[]},\"tier\":{\"allow\":[],\"deny\":[]},\"reward\":{\"allow\":[],\"deny\":[]},\"circuitReward\":{\"allow\":[],\"deny\":[]},\"node\":{\"allow\":[],\"deny\":[]},\"vendor\":{\"allow\":[],\"deny\":[]},\"archimedea\":{\"allow\":[],\"deny\":[]},\"deviation\":{\"allow\":[],\"deny\":[]},\"risk\":{\"allow\":[],\"deny\":[]},\"personalModifier\":{\"allow\":[],\"deny\":[]}}},\"rules\":[{\"id\":\"mx9bf8gw3gbav7\",\"name\":\"Excavation & Capture fissures\",\"enabled\":true,\"kind\":\"fissure\",\"filters\":{\"missionType\":{\"allow\":[\"MT_EXCAVATE\",\"MT_CAPTURE\"],\"deny\":[]}}},{\"id\":\"mx9bfxdje9v84m\",\"name\":\"Sortie (no Evacuation, Spy or Hades)\",\"enabled\":true,\"kind\":\"sortie\",\"filters\":{\"missionType\":{\"allow\":[],\"deny\":[\"MT_EVACUATION\",\"MT_INTEL\"]},\"node\":{\"allow\":[],\"deny\":[\"SolNode51\"]}},\"mode\":\"highlight\"},{\"id\":\"mx9bgjhs42aetj\",\"name\":\"Zariman bounties: Void Angel or fast Exterminate\",\"enabled\":true,\"kind\":\"bounty\",\"filters\":{\"board\":{\"allow\":[\"ZarimanSyndicate\"],\"deny\":[]},\"objective\":{\"allow\":[\"ZarimanDefeatVoidAngel\",\"ZarimanExterminateFastComplete\"],\"deny\":[]},\"missionType\":{\"allow\":[\"MT_EXTERMINATION\",\"MT_CAPTURE\"],\"deny\":[]},\"tier\":{\"allow\":[\"ZarimanSyndicate:4\",\"ZarimanSyndicate:3\"],\"deny\":[]}}},{\"id\":\"mx9bhx74dadrd0\",\"name\":\"Albrecht's Laboratories bounties: Exterminate\",\"enabled\":true,\"kind\":\"bounty\",\"filters\":{\"board\":{\"allow\":[\"EntratiLabSyndicate\"],\"deny\":[]},\"objective\":{\"allow\":[],\"deny\":[\"EntratiLabKillVoidRig\"]},\"missionType\":{\"allow\":[\"MT_EXTERMINATION\"],\"deny\":[]},\"tier\":{\"allow\":[\"EntratiLabSyndicate:4\",\"EntratiLabSyndicate:3\"],\"deny\":[]}}},{\"id\":\"mxegv7005t16m2\",\"name\":\"Invasions: Catalyst, Reactor or Exilus\",\"enabled\":true,\"kind\":\"invasion\",\"filters\":{\"reward\":{\"allow\":[\"/Lotus/Types/Recipes/Components/OrokinCatalystBlueprint\",\"/Lotus/Types/Recipes/Components/OrokinReactorBlueprint\",\"/Lotus/Types/Recipes/Components/UtilityUnlockerBlueprint\",\"/Lotus/Types/Recipes/Components/WeaponUtilityUnlockerBlueprint\"],\"deny\":[]}}},{\"id\":\"mxkxzfa5a6ljq8\",\"name\":\"Steel Path incursions\",\"enabled\":true,\"kind\":\"incursion\",\"filters\":{\"missionType\":{\"allow\":[\"MT_CAPTURE\",\"MT_RETRIEVAL\",\"MT_HIVE\",\"MT_EXTERMINATION\",\"MT_DEFENSE\",\"MT_RESCUE\"],\"deny\":[]}},\"mode\":\"highlight\"},{\"id\":\"mxky0bir3okr2r\",\"name\":\"Circuit weapons\",\"enabled\":true,\"kind\":\"circuit\",\"filters\":{\"circuitReward\":{\"allow\":[\"/Lotus/Language/Items/BoltoRifleName\",\"/Lotus/Language/Items/TennoRevolverName\",\"/Lotus/Language/Items/EnergyRifleName\",\"/Lotus/Language/Items/TennoLeverActionRifleName\",\"/Lotus/Language/Items/TnoRapierName\"],\"deny\":[]}},\"mode\":\"highlight\"},{\"id\":\"mxo1lvrzbl0sbb\",\"name\":\"Weekly vendors\",\"enabled\":true,\"kind\":\"vendor\",\"filters\":{\"vendor\":{\"allow\":[\"teshin\",\"ironwake\",\"bird3shard\",\"yontakuva\",\"acrithiskuva\",\"catulastaya\",\"natahgasa\"],\"deny\":[]}},\"mode\":\"highlight\"},{\"id\":\"mxo1tfp349y262\",\"name\":\"Elite Archimedea\",\"enabled\":true,\"kind\":\"archimedea\",\"filters\":{},\"mode\":\"highlight\"},{\"id\":\"mxo1tmcier7izo\",\"name\":\"Netracells\",\"enabled\":true,\"kind\":\"netracell\",\"filters\":{},\"mode\":\"highlight\"},{\"id\":\"mxo31vhq4uc64w\",\"name\":\"Yonta (every 8 hours)\",\"enabled\":true,\"kind\":\"vendor\",\"filters\":{\"vendor\":{\"allow\":[\"yonta\"],\"deny\":[]}}},{\"id\":\"mxo353a3fk9x5l\",\"name\":\"Daily standing\",\"enabled\":true,\"kind\":\"standing\",\"filters\":{},\"mode\":\"highlight\"}]}",
		"live.standing.starred": "[\"ZARIMAN\",\"FORNAX\",\"GLAIVE\"]",
		"live.collapse.arby": "1",
		"live.collapse.baro": "1",
		"live.collapse.daily-vendors": "1",
		"live.collapse.darvo": "1",
		"live.collapse.environments": "1",
		"live.collapse.goals": "1",
		"live.collapse.hexconquest": "1",
		"live.collapse.incursions": "1",
		"live.collapse.invasions": "1",
		"live.collapse.labconquest": "1",
		"live.collapse.litesortie": "1",
		"live.collapse.news": "1",
		"live.collapse.pgr": "1",
		"live.collapse.rotating-vendors": "1",
		"live.collapse.sortie": "1",
		"live.collapse.vendors": "1",
		"live.collapse.weekly-missions": "1"
	},
};

(function ()
{
	const defaults = window.liveDefaultSettings;
	if (!defaults || localStorage.getItem("live.defaults.applied") == String(defaults.version))
	{
		return;
	}
	for (const [key, value] of Object.entries(defaults.settings))
	{
		if (localStorage.getItem(key) === null)
		{
			localStorage.setItem(key, value);
		}
	}
	for (const rule of defaults.addRules ?? [])
	{
		try
		{
			const config = JSON.parse(localStorage.getItem("live.alerts.config"));
			if (config?.rules && !config.rules.some(x => x.id == rule.id))
			{
				config.rules.push(rule);
				localStorage.setItem("live.alerts.config", JSON.stringify(config));
			}
		}
		catch (e) {}
	}
	localStorage.setItem("live.defaults.applied", String(defaults.version));
})();
