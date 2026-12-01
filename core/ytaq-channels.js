(function () {
	'use strict';

	const RATES_KEY = 'ytaq_channel_rates';
	const SUBS_KEY = 'ytaq_subs';
	const NAMES_KEY = 'ytaq_channel_names';
	const FOLDERS_KEY = 'ytaq_folders';
	const MUTE_KEY = 'ytaq_mute';
	const HANDLES_KEY = 'ytaq_channel_handles';
	const OLD_RATES_KEY = 'ytaq_playbackrate';

	function read(keys) {
		return new Promise(ok => chrome.storage.local.get(keys, ok));
	}

	function write(values) {
		return new Promise(ok => chrome.storage.local.set(values, ok));
	}

	function referenced(got) {
		const ids = new Set(Object.keys(got[RATES_KEY] || {}));
		for (const f of (got[FOLDERS_KEY] || {}).folders || []) for (const id of f.channels || []) ids.add(id);
		for (const c of (got[MUTE_KEY] || {}).channels || []) if (c.id) ids.add(c.id);
		return ids;
	}

	function put(names, id, name, handle) {
		const prev = names[id] || {};
		const next = { name: name || prev.name || '' };
		if (handle || prev.handle) next.handle = handle || prev.handle;
		if (next.name === (prev.name || '') && next.handle === prev.handle) return false;
		names[id] = next;
		return true;
	}

	function fill(names, id, name, handle) {
		const prev = names[id] || {};
		return put(names, id, prev.name || name, prev.handle || handle);
	}

	async function tidy() {
		const keys = [RATES_KEY, NAMES_KEY, FOLDERS_KEY, MUTE_KEY, HANDLES_KEY];
		const got = await read(keys);
		const before = Object.fromEntries(keys.map(k => [k, JSON.stringify(got[k])]));
		const names = got[NAMES_KEY] || {};

		const folders = got[FOLDERS_KEY];
		if (folders && folders.channels && Object.keys(folders.channels).length) {
			for (const [id, c] of Object.entries(folders.channels)) if (c && c.name) fill(names, id, c.name);
			folders.channels = {};
		}

		const rates = got[RATES_KEY];
		if (rates) {
			for (const [id, r] of Object.entries(rates)) {
				if (r && 'name' in r) {
					if (r.name) fill(names, id, r.name);
					rates[id] = { rate: r.rate };
				}
			}
		}

		const mute = got[MUTE_KEY];
		if (mute && Array.isArray(mute.channels)) {
			const handleIds = got[HANDLES_KEY] || {};
			mute.channels = mute.channels.map(c => {
				const id = c.id || (c.handle && handleIds['/' + c.handle.toLowerCase()]) || null;
				if (id && (c.name || c.handle)) fill(names, id, c.name, c.handle);
				const out = {};
				if (id) out.id = id;
				if (c.handle) out.handle = c.handle;
				return out;
			});
		}

		const used = referenced(got);
		for (const id of Object.keys(names)) if (!used.has(id)) delete names[id];
		got[NAMES_KEY] = names;

		const changed = {};
		for (const k of [RATES_KEY, NAMES_KEY, FOLDERS_KEY, MUTE_KEY]) {
			if (got[k] !== undefined && JSON.stringify(got[k]) !== before[k]) changed[k] = got[k];
		}
		if (Object.keys(changed).length) await write(changed);
	}

	async function remember(list) {
		const got = await read([NAMES_KEY, RATES_KEY, FOLDERS_KEY, MUTE_KEY]);
		const names = got[NAMES_KEY] || {};
		const used = referenced(got);
		let changed = false;
		for (const c of list) {
			if (c && c.id && used.has(c.id) && (c.name || c.handle)) changed = put(names, c.id, c.name, c.handle) || changed;
		}
		if (changed) await write({ [NAMES_KEY]: names });
	}

	function label(names, id, handle) {
		const n = id && names[id];
		return (n && n.name) || handle || id || '';
	}

	async function getRate(id, name) {
		const got = await read([RATES_KEY, OLD_RATES_KEY]);
		const rates = got[RATES_KEY] || {};
		if (rates[id]) {
			await remember([{ id, name }]);
			return rates[id].rate;
		}
		const old = got[OLD_RATES_KEY] || {};
		if (!old[name]) return null;
		const rate = old[name];
		rates[id] = { rate };
		delete old[name];
		await write({ [RATES_KEY]: rates, [OLD_RATES_KEY]: old });
		await remember([{ id, name }]);
		return rate;
	}

	async function setRate(id, name, rate) {
		const rates = (await read([RATES_KEY]))[RATES_KEY] || {};
		rates[id] = { rate };
		await write({ [RATES_KEY]: rates });
		await remember([{ id, name }]);
	}

	async function clearRate(id) {
		const rates = (await read([RATES_KEY]))[RATES_KEY] || {};
		delete rates[id];
		await write({ [RATES_KEY]: rates });
	}

	async function getSubs() {
		return (await read([SUBS_KEY]))[SUBS_KEY] || { fetchedAt: 0, channels: [] };
	}

	async function setSubs(channels) {
		const got = await read([RATES_KEY, OLD_RATES_KEY]);
		const rates = got[RATES_KEY] || {};
		const old = got[OLD_RATES_KEY] || {};
		for (const c of channels) {
			if (old[c.name] && !rates[c.id]) rates[c.id] = { rate: old[c.name] };
			delete old[c.name];
		}
		await write({ [SUBS_KEY]: { fetchedAt: Date.now(), channels }, [RATES_KEY]: rates, [OLD_RATES_KEY]: old });
		await remember(channels);
	}

	async function watch(cb) {
		const send = async () => {
			const got = await read([RATES_KEY, SUBS_KEY, NAMES_KEY]);
			cb({ rates: got[RATES_KEY] || {}, subs: got[SUBS_KEY] || { fetchedAt: 0, channels: [] }, names: got[NAMES_KEY] || {} });
		};
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area === 'local' && (changes[RATES_KEY] || changes[SUBS_KEY] || changes[NAMES_KEY])) send();
		});
		await send();
	}

	async function watchNames(cb) {
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area === 'local' && changes[NAMES_KEY]) cb(changes[NAMES_KEY].newValue || {});
		});
		cb((await read([NAMES_KEY]))[NAMES_KEY] || {});
	}

	const TIDY_KEYS = [RATES_KEY, FOLDERS_KEY, MUTE_KEY, NAMES_KEY];

	globalThis.YTaqChannels = { getRate, setRate, clearRate, getSubs, setSubs, watch, watchNames, remember, label, tidy, TIDY_KEYS };
})();
