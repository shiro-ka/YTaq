(function () {
	'use strict';

	const RATES_KEY = 'ytaq_channel_rates';
	const SUBS_KEY = 'ytaq_subs';
	const NAMES_KEY = 'ytaq_channel_names';
	const FOLDERS_KEY = 'ytaq_folders';
	const MUTE_KEY = 'ytaq_mute';
	const HANDLES_KEY = 'ytaq_channel_handles';
	const OLD_RATES_KEY = 'ytaq_playbackrate';

	YTaqStore.prime([RATES_KEY, NAMES_KEY, FOLDERS_KEY, MUTE_KEY, OLD_RATES_KEY]);
	const read = YTaqStore.get;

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
		await YTaqStore.edit([RATES_KEY, NAMES_KEY, FOLDERS_KEY, MUTE_KEY, HANDLES_KEY], got => tidyInto(got));
	}

	function tidyInto(got) {
		const names = got[NAMES_KEY] || {};
		let named = false;

		const folders = got[FOLDERS_KEY];
		if (folders && folders.channels && Object.keys(folders.channels).length) {
			for (const [id, c] of Object.entries(folders.channels)) if (c && c.name) named = fill(names, id, c.name) || named;
			folders.channels = {};
		}

		const rates = got[RATES_KEY];
		if (rates) {
			for (const [id, r] of Object.entries(rates)) {
				if (r && 'name' in r) {
					if (r.name) named = fill(names, id, r.name) || named;
					rates[id] = { rate: r.rate };
				}
			}
		}

		const mute = got[MUTE_KEY];
		if (mute && Array.isArray(mute.channels)) {
			const handleIds = got[HANDLES_KEY] || {};
			mute.channels = mute.channels.map(c => {
				const id = c.id || (c.handle && handleIds['/' + c.handle.toLowerCase()]) || null;
				if (id && (c.name || c.handle)) named = fill(names, id, c.name, c.handle) || named;
				const out = {};
				if (id) out.id = id;
				if (c.handle) out.handle = c.handle;
				return out;
			});
		}

		if (named) got[NAMES_KEY] = names;
	}

	function rememberInto(got, list) {
		const names = got[NAMES_KEY] || {};
		const used = referenced(got);
		let changed = false;
		for (const c of list) {
			if (c && c.id && used.has(c.id) && (c.name || c.handle)) changed = put(names, c.id, c.name, c.handle) || changed;
		}
		if (changed) got[NAMES_KEY] = names;
	}

	const NAME_KEYS = [NAMES_KEY, RATES_KEY, FOLDERS_KEY, MUTE_KEY];

	async function remember(list) {
		await YTaqStore.edit(NAME_KEYS, got => rememberInto(got, list));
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
		await YTaqStore.edit([OLD_RATES_KEY, ...NAME_KEYS], g => {
			g[RATES_KEY] = Object.assign(g[RATES_KEY] || {}, { [id]: { rate } });
			if (g[OLD_RATES_KEY]) delete g[OLD_RATES_KEY][name];
			rememberInto(g, [{ id, name }]);
		});
		return rate;
	}

	async function setRate(id, name, rate) {
		await YTaqStore.edit(NAME_KEYS, g => {
			g[RATES_KEY] = Object.assign(g[RATES_KEY] || {}, { [id]: { rate } });
			rememberInto(g, [{ id, name }]);
		});
	}

	async function clearRate(id) {
		await YTaqStore.update(RATES_KEY, rates => {
			if (rates) delete rates[id];
		});
	}

	async function getSubs() {
		return (await read([SUBS_KEY]))[SUBS_KEY] || { fetchedAt: 0, channels: [] };
	}

	async function setSubs(channels, account) {
		await YTaqStore.edit([SUBS_KEY, OLD_RATES_KEY, ...NAME_KEYS], g => {
			const rates = g[RATES_KEY] || {};
			const old = g[OLD_RATES_KEY] || {};
			for (const c of channels) {
				if (old[c.name] && !rates[c.id]) rates[c.id] = { rate: old[c.name] };
				delete old[c.name];
			}
			g[SUBS_KEY] = { fetchedAt: Date.now(), account: account || null, channels };
			if (Object.keys(rates).length) g[RATES_KEY] = rates;
			if (g[OLD_RATES_KEY]) g[OLD_RATES_KEY] = old;
			rememberInto(g, channels);
		}, { replace: [SUBS_KEY] });
	}

	async function watch(cb) {
		const send = async () => {
			const got = await read([RATES_KEY, SUBS_KEY, NAMES_KEY]);
			cb({ rates: got[RATES_KEY] || {}, subs: got[SUBS_KEY] || { fetchedAt: 0, channels: [] }, names: got[NAMES_KEY] || {} });
		};
		YTaqStore.on([RATES_KEY, SUBS_KEY, NAMES_KEY], send);
		await send();
	}

	async function watchNames(cb) {
		YTaqStore.watch(NAMES_KEY, cb, {});
	}

	const TIDY_KEYS = [RATES_KEY, FOLDERS_KEY, MUTE_KEY, NAMES_KEY];

	globalThis.YTaqChannels = { getRate, setRate, clearRate, getSubs, setSubs, watch, watchNames, remember, label, tidy, TIDY_KEYS };
})();
