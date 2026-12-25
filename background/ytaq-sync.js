(function () {
	'use strict';

	const ON = 'ytaq_sync_on';
	const META = 'ytaq_sync_meta';
	const STATUS = 'ytaq_sync_status';
	const BASE = 'ytaq-sync-base';
	const EARLIER = '@earlier';
	const PIECE = 2000;
	const PUSH_DELAY = 2000;

	let on = false;
	let meta = {};
	const applying = new Map();
	const dirty = new Set();
	let timer = 0;
	let failed = {};
	let base = {};
	const ready = browser.storage.local.get([ON, META, STATUS, BASE]).then(r => {
		meta = r[META] || {};
		base = r[BASE] || {};
		on = !!r[ON];
		failed = (r[STATUS] && r[STATUS].failed) || {};
	});
	let chain = ready;

	function syncable(key) {
		return YTaqSettings.synced(key) && !key.includes('#');
	}

	function message(e) {
		return String(e && e.message || e);
	}

	function queue(job) {
		chain = chain.then(job).catch(e => status(message(e)));
		return chain;
	}

	async function status(error) {
		const first = Object.values(failed)[0];
		await YTaqStore.set({ [STATUS]: { at: Date.now(), error: error || (first ? first.error : null), failed } }).catch(() => {});
	}

	async function saveMeta() {
		await YTaqStore.set({ [META]: meta, [BASE]: base });
	}

	function parsed(json) {
		if (json === undefined) return undefined;
		try {
			return JSON.parse(json);
		} catch {
			return undefined;
		}
	}

	function synced(key, json) {
		if (json === undefined) {
			delete base[key];
			delete base[key + EARLIER];
			return;
		}
		if (base[key] !== json) {
			if (base[key] === undefined) delete base[key + EARLIER];
			else base[key + EARLIER] = base[key];
		}
		base[key] = json;
	}

	async function remoteJson(keys, heads) {
		const want = [];
		for (const key of keys) for (let i = 0; i < ((heads[key] || {}).n || 0); i++) want.push(key + '#' + i);
		const parts = want.length ? await browser.storage.sync.get(want) : {};
		const out = {};
		for (const key of keys) {
			const head = heads[key];
			if (!head || head.gone) continue;
			let json = '';
			for (let i = 0; i < head.n; i++) json += parts[key + '#' + i] ?? '';
			out[key] = json;
		}
		return out;
	}

	async function mixIn(key, json) {
		const theirs = parsed(json);
		if (theirs === undefined) return;
		const mine = (await browser.storage.local.get(key))[key];
		const from = JSON.stringify(mine) === base[key] ? base[key + EARLIER] : base[key];
		if (from !== undefined) await YTaqStore.write([{ key, base: parsed(from), mine: theirs, keep: true }]);
		synced(key, json);
		meta[key] = Math.max(Date.now(), (meta[key] || 0) + 1);
		dirty.add(key);
		schedule();
	}

	function pieces(json) {
		const out = [];
		for (let i = 0; i < json.length;) {
			let end = Math.min(i + PIECE, json.length);
			const last = json.charCodeAt(end - 1);
			if (end < json.length && last >= 0xD800 && last <= 0xDBFF) end--;
			out.push(json.slice(i, end));
			i = end;
		}
		return out;
	}

	async function push(keys) {
		const values = await browser.storage.local.get(keys);
		const heads = await browser.storage.sync.get(keys);
		const remote = await remoteJson(keys, heads);
		for (const key of keys) {
			if (base[key] !== undefined && remote[key] !== base[key] && parsed(remote[key]) !== undefined) {
				if (heads[key].t > (meta[key] || 0)) await pull([key]);
				else await mixIn(key, remote[key]);
				continue;
			}
			const t = meta[key] || Date.now();
			meta[key] = t;
			const old = heads[key];
			const write = {};
			const json = key in values ? JSON.stringify(values[key]) : undefined;
			if (json === undefined) {
				write[key] = { t, n: 0, gone: true };
			} else {
				const parts = pieces(json);
				write[key] = { t, n: parts.length };
				parts.forEach((p, i) => { write[key + '#' + i] = p; });
			}
			const drop = [];
			if (old && old.n > write[key].n) for (let i = write[key].n; i < old.n; i++) drop.push(key + '#' + i);
			try {
				await browser.storage.sync.set(write);
				if (drop.length) await browser.storage.sync.remove(drop);
				synced(key, json);
				delete failed[key];
			} catch (e) {
				failed[key] = { error: message(e), up: true };
			}
		}
		await saveMeta();
		await status();
	}

	async function pull(keys) {
		const heads = await browser.storage.sync.get(keys);
		const remote = await remoteJson(keys, heads);
		const ops = [];
		const took = {};
		for (const key of keys) {
			const head = heads[key];
			if (!head) continue;
			if (!(head.t > (meta[key] || 0))) {
				if (base[key] !== undefined && remote[key] !== undefined && remote[key] !== base[key]) await mixIn(key, remote[key]);
				continue;
			}
			if (head.gone) {
				applying.set(key, null);
				ops.push({ key, remove: true });
				synced(key, undefined);
			} else {
				const json = remote[key];
				let value;
				try {
					value = JSON.parse(json);
				} catch {
					failed[key] = { error: '受け取った中身が壊れていました（' + key + '）', up: false };
					continue;
				}
				applying.set(key, json);
				const was = parsed(base[key]);
				ops.push(was === undefined ? { key, value } : { key, base: was, mine: value });
				synced(key, json);
			}
			if (failed[key] && !failed[key].up) delete failed[key];
			took[key] = head.t;
		}
		if (ops.length) await YTaqStore.write(ops);
		Object.assign(meta, took);
		await saveMeta();
		await status();
	}

	async function merge() {
		const all = await browser.storage.local.get(null);
		const remote = await browser.storage.sync.get(null);
		const stale = Object.keys(remote).filter(k => k.startsWith('ytaq_') && !syncable(k.split('#')[0]));
		if (stale.length) await browser.storage.sync.remove(stale);
		const keys = new Set([...Object.keys(all), ...Object.keys(remote)].filter(syncable));
		const up = [];
		const down = [];
		for (const key of keys) {
			const mine = meta[key] || 0;
			const theirs = remote[key] ? remote[key].t : 0;
			if (theirs > mine) down.push(key);
			else if (key in all && (mine > theirs || !remote[key])) up.push(key);
		}
		if (down.length) await pull(down);
		if (up.length) await push(up);
		if (!down.length && !up.length) await status();
	}

	function schedule() {
		clearTimeout(timer);
		timer = setTimeout(() => {
			const keys = [...new Set([...dirty, ...Object.keys(failed).filter(k => failed[k].up)])];
			dirty.clear();
			if (keys.length) queue(() => push(keys));
		}, PUSH_DELAY);
	}

	browser.storage.onChanged.addListener((changes, area) => {
		ready.then(() => changed(changes, area));
	});

	function changed(changes, area) {
		if (area === 'local' && ON in changes) {
			on = !!changes[ON].newValue;
			if (on) queue(merge);
		}
		if (area === 'local') {
			let touched = false;
			for (const [key, change] of Object.entries(changes)) {
				if (!syncable(key)) continue;
				const json = 'newValue' in change ? JSON.stringify(change.newValue) : null;
				const pulled = applying.get(key);
				applying.delete(key);
				if (json === pulled || json === ('oldValue' in change ? JSON.stringify(change.oldValue) : null)) continue;
				meta[key] = Math.max(Date.now(), (meta[key] || 0) + 1);
				if (on) dirty.add(key);
				touched = true;
			}
			if (!touched) return;
			saveMeta().catch(() => {});
			if (on) schedule();
		} else if (on && area === 'sync') {
			const keys = [...new Set(Object.keys(changes).map(k => k.split('#')[0]))].filter(syncable);
			if (keys.length) queue(() => pull(keys));
		}
	}

	const start = () => ready.then(() => { if (on) queue(merge); });
	browser.runtime.onStartup.addListener(start);
	browser.runtime.onInstalled.addListener(start);
})();
