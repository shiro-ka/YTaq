(function () {
	'use strict';

	const M = YTaqMerge;
	const ON = 'ytaq_sync_on';
	const META = 'ytaq_sync_meta';
	const STATUS = 'ytaq_sync_status';
	const STAMPS = 'ytaq-sync-stamps';
	const SHADOW = 'ytaq-sync-base';
	const SEEN = 'ytaq-sync-seen';
	const PIECE = 2000;
	const SALTS = 97;
	const PUSH_DELAY = 2000;

	let on = false;
	let joined = false;
	let meta = {};
	let stamps = {};
	let shadow = {};
	let seen = {};
	let failed = {};
	const dirty = new Set();
	let timer = 0;
	const ready = browser.storage.local.get([ON, META, STATUS, STAMPS, SHADOW, SEEN]).then(r => {
		meta = r[META] || {};
		stamps = r[STAMPS] || {};
		shadow = r[STAMPS] && r[SHADOW] || {};
		seen = r[SEEN] || {};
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

	function save() {
		return YTaqStore.set({ [META]: meta, [STAMPS]: stamps, [SHADOW]: shadow, [SEEN]: seen });
	}

	function recOf(json) {
		return M.flatten(json === undefined ? undefined : JSON.parse(json));
	}

	function clock(least) {
		return Math.max(Date.now(), least + 1);
	}

	function allAt(rec, t) {
		return { at: Object.fromEntries([...rec.keys()].map(p => [p, t])), gone: {} };
	}

	function note(key, value) {
		const json = value === undefined ? undefined : JSON.stringify(value);
		const rec = M.flatten(value);
		if (!stamps[key]) {
			stamps[key] = allAt(rec, meta[key] || 0);
			shadow[key] = json;
			return { rec, stamps: stamps[key], fresh: true };
		}
		if (json !== shadow[key]) {
			const next = M.restamp(stamps[key], recOf(shadow[key]), rec, clock(M.newestOf(stamps[key])));
			if (next !== stamps[key]) meta[key] = M.newestOf(next);
			stamps[key] = next;
			shadow[key] = json;
		}
		return { rec, stamps: stamps[key] };
	}

	function join(got, key, n) {
		let out = '';
		for (let i = 0; i < n; i++) out += got[key + i] ?? '';
		return out;
	}

	function remoteOf(got, key) {
		const head = got[key];
		if (!head) return null;
		const json = head.gone ? undefined : join(got, key + '#', head.n);
		try {
			const times = head.s ? join(got, key + '#s', head.s) : '';
			if (head.s && hash((json || '') + times) !== head.h) return { head, broken: true };
			const rec = recOf(json);
			if (head.s) return { head, json, rec, stamps: M.unpack(rec, times), stamped: true };
			const before = seen[key] === undefined ? null : recOf(seen[key]);
			const own = allAt(rec, head.t);
			if (before) for (const [path, r] of rec) if (before.has(path) && before.get(path).leaf === r.leaf) delete own.at[path];
			return { head, json, rec, stamps: own };
		} catch {
			return { head, broken: true };
		}
	}

	function cut(json, size) {
		const out = [];
		for (let i = 0; i < json.length;) {
			let end = Math.min(i + size, json.length);
			const last = json.charCodeAt(end - 1);
			if (end < json.length && last >= 0xD800 && last <= 0xDBFF) end--;
			out.push(json.slice(i, end));
			i = end;
		}
		return out;
	}

	function pieces(json, salt) {
		return cut(json + ' '.repeat(salt), PIECE - salt * 3);
	}

	function hash(text) {
		let h = 0x811c9dc5;
		for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
		return (h >>> 0).toString(36);
	}

	function same(a, b) {
		const now = Date.now();
		return M.sameRec(a.rec, b.rec) && M.pack(a.rec, a.stamps, now) === M.pack(b.rec, b.stamps, now);
	}

	async function settle(keys) {
		const got = await browser.storage.sync.get(null);
		const local = await browser.storage.local.get(keys);
		const ops = [];
		const undo = [];
		const up = [];
		for (const key of keys) {
			const mine = note(key, local[key]);
			const theirs = remoteOf(got, key);
			if (!theirs || theirs.broken) {
				if (mine.rec.size || Object.keys(mine.stamps.gone).length) up.push(key);
				else if (theirs) failed[key] = { error: '受け取った中身が壊れていました（' + key + '）', up: false };
				continue;
			}
			if (mine.fresh) {
				const now = clock(M.newestOf(theirs.stamps));
				for (const path of Object.keys(theirs.stamps.gone)) if (mine.rec.has(path)) mine.stamps.at[path] = now;
			}
			const mixed = M.merge(mine, theirs, Date.now());
			seen[key] = theirs.json;
			if (failed[key] && !failed[key].up) delete failed[key];
			if (!theirs.stamped || !same(mixed, theirs)) up.push(key);
			undo.push([key, stamps[key], shadow[key]]);
			stamps[key] = mixed.stamps;
			if (M.sameRec(mixed.rec, mine.rec)) continue;
			const value = M.build(mixed.rec);
			shadow[key] = value === undefined ? undefined : JSON.stringify(value);
			ops.push(value === undefined ? { key, remove: true } : local[key] === undefined ? { key, value } : { key, base: local[key], mine: value });
		}
		try {
			if (ops.length) await YTaqStore.write(ops);
		} catch (e) {
			for (const [key, was, json] of undo) { stamps[key] = was; shadow[key] = json; }
			throw e;
		}
		if (up.length) await push(up, got);
		await save();
		await status();
	}

	async function push(keys, got) {
		for (const key of keys) {
			const rec = recOf(shadow[key]);
			const value = M.build(rec);
			const json = value === undefined ? undefined : JSON.stringify(value);
			const old = got[key];
			const t = Math.max(Date.now(), M.newestOf(stamps[key]), (old ? old.t : 0) + 1);
			const salt = Math.floor(Math.random() * SALTS);
			const body = json === undefined ? [] : pieces(json, salt);
			const times = pieces(M.pack(rec, stamps[key], Date.now()), salt);
			const write = { [key]: { t, n: body.length, ...(json === undefined ? { gone: true } : {}), s: times.length, h: hash(body.join('') + times.join('')) } };
			body.forEach((p, i) => { write[key + '#' + i] = p; });
			times.forEach((p, i) => { write[key + '#s' + i] = p; });
			const drop = Object.keys(got).filter(k => k.startsWith(key + '#') && !(k in write));
			try {
				await browser.storage.sync.set(write);
				if (drop.length) await browser.storage.sync.remove(drop);
				seen[key] = json;
				meta[key] = t;
				delete failed[key];
			} catch (e) {
				failed[key] = { error: message(e), up: true };
			}
		}
	}

	async function merge() {
		const all = await browser.storage.local.get(null);
		const remote = await browser.storage.sync.get(null);
		const stale = Object.keys(remote).filter(k => k.startsWith('ytaq_') && !syncable(k.split('#')[0]));
		if (stale.length) await browser.storage.sync.remove(stale);
		await settle([...new Set([...Object.keys(all), ...Object.keys(remote), ...Object.keys(stamps)].filter(syncable))]);
		joined = true;
	}

	async function follow(keys) {
		const local = await browser.storage.local.get(keys);
		const known = joined || Object.keys(stamps).length > 0;
		let touched = false;
		for (const key of keys) {
			const json = shadow[key];
			if (known) {
				stamps[key] = stamps[key] || M.blank();
				note(key, local[key]);
			} else meta[key] = clock(meta[key] || 0);
			if (!known || shadow[key] !== json) { touched = true; dirty.add(key); }
		}
		if (!touched) return;
		await save();
		if (on) schedule();
	}

	function schedule() {
		clearTimeout(timer);
		timer = setTimeout(() => {
			const keys = [...new Set([...dirty, ...Object.keys(failed).filter(k => failed[k].up)])];
			dirty.clear();
			if (keys.length) queue(() => settle(keys));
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
			const keys = Object.keys(changes).filter(k => syncable(k) && JSON.stringify(changes[k].newValue) !== JSON.stringify(changes[k].oldValue));
			if (keys.length) queue(() => follow(keys));
		} else if (on && area === 'sync') {
			const keys = [...new Set(Object.keys(changes).map(k => k.split('#')[0]))].filter(syncable);
			if (keys.length) queue(() => settle(keys));
		}
	}

	const start = () => ready.then(() => on && queue(merge));
	browser.runtime.onStartup.addListener(() => start().then(() => {
		if (!on || joined) return YTaqChannels.forgetUnused();
	}).catch(e => console.warn('[YTaq] channels: names', e)));
	browser.runtime.onInstalled.addListener(start);
})();
