(function () {
	'use strict';

	const area = chrome.storage.local;
	const cache = new Map();
	const loading = new Map();
	const listeners = new Set();
	let batch = null;
	let primed = false;

	const ALWAYS = [];

	function prime(keys) {
		for (const k of keys) if (!ALWAYS.includes(k)) ALWAYS.push(k);
	}

	function copy(v) {
		return v && typeof v === 'object' ? structuredClone(v) : v;
	}

	function load(keys) {
		if (!primed) {
			primed = true;
			keys = [...new Set([...keys, ...ALWAYS])];
		}
		const want = keys.filter(k => !cache.has(k) && !loading.has(k));
		if (!want.length) return;
		if (!batch) {
			const b = batch = { keys: new Set() };
			b.done = new Promise(ok => queueMicrotask(ok)).then(() => {
				batch = null;
				return new Promise(ok => area.get([...b.keys], ok));
			}).then(r => {
				for (const k of b.keys) {
					if (loading.get(k) === b) {
						if (!cache.has(k)) cache.set(k, r[k]);
						loading.delete(k);
					}
				}
			});
		}
		for (const k of want) {
			batch.keys.add(k);
			loading.set(k, batch);
		}
	}

	async function get(keys) {
		const list = Array.isArray(keys) ? keys : [keys];
		load(list);
		await Promise.all([...new Set(list.map(k => loading.get(k)).filter(Boolean))].map(b => b.done));
		const out = {};
		for (const k of list) {
			const v = cache.get(k);
			if (v !== undefined) out[k] = copy(v);
		}
		return out;
	}

	async function one(key, fallback) {
		const v = (await get([key]))[key];
		return v === undefined ? fallback : v;
	}

	const BACKGROUND = location.protocol === 'moz-extension:' && location.pathname.endsWith('_generated_background_page.html');
	const TRIES = 3;
	let queue = Promise.resolve();
	let resolver = null;

	function plain(v) {
		return !!v && typeof v === 'object' && !Array.isArray(v);
	}

	function same(a, b) {
		return JSON.stringify(a) === JSON.stringify(b);
	}

	function itemId(v) {
		return JSON.stringify(plain(v) && v.id ? v.id : v);
	}

	function merge3(base, mine, theirs) {
		if (same(base, mine)) return theirs;
		if (same(base, theirs) || same(mine, theirs)) return mine;
		if (Array.isArray(base) && Array.isArray(mine) && Array.isArray(theirs)) {
			const was = new Map(base.map(v => [itemId(v), v]));
			const now = new Map(mine.map(v => [itemId(v), v]));
			const there = new Set(theirs.map(itemId));
			const out = [];
			for (const v of theirs) {
				const id = itemId(v);
				if (!was.has(id)) out.push(v);
				else if (now.has(id)) out.push(merge3(was.get(id), now.get(id), v));
			}
			for (const v of mine) if (!was.has(itemId(v)) && !there.has(itemId(v))) out.push(v);
			return out;
		}
		if (plain(base) && plain(mine) && plain(theirs)) {
			const out = { ...theirs };
			for (const k of new Set([...Object.keys(base), ...Object.keys(mine)])) {
				const v = merge3(base[k], mine[k], theirs[k]);
				if (v === undefined) delete out[k];
				else out[k] = v;
			}
			return out;
		}
		if (base === undefined && plain(mine) && plain(theirs)) return merge3({}, mine, theirs);
		if (base === undefined && Array.isArray(mine) && Array.isArray(theirs)) return merge3([], mine, theirs);
		return mine;
	}

	function called(fn) {
		return new Promise((ok, fail) => fn(v => {
			const e = chrome.runtime.lastError;
			if (e) fail(new Error(e.message));
			else ok(v);
		}));
	}

	function raw(keys) {
		return called(done => area.get(keys, done));
	}

	async function apply(ops) {
		const keys = [...new Set(ops.map(o => o.key))];
		const now = await raw(keys);
		const put = {};
		const gone = new Set();
		for (const o of ops) {
			let v;
			if (o.remove) v = undefined;
			else if ('value' in o) {
				if (o.ifMissing && now[o.key] !== undefined) continue;
				v = o.value;
			} else {
				const theirs = o.setting && resolver ? resolver(o.setting, now[o.key]) : now[o.key];
				v = o.keep ? merge3(o.base, theirs, o.mine) : merge3(o.base, o.mine, theirs);
			}
			now[o.key] = v;
			if (v === undefined) { gone.add(o.key); delete put[o.key]; }
			else { put[o.key] = v; gone.delete(o.key); }
		}
		if (Object.keys(put).length) await called(done => area.set(put, done));
		if (gone.size) await called(done => area.remove([...gone], done));
	}

	function run(ops) {
		const p = queue.then(() => apply(ops));
		queue = p.catch(e => console.warn('[YTaq] store: write', e));
		return p;
	}

	async function send(ops) {
		try {
			await deliver(ops);
		} catch (e) {
			await undo([...new Set(ops.map(o => o.key))]);
			throw e;
		}
	}

	async function undo(keys) {
		for (const k of keys) cache.delete(k);
		const now = await raw(keys).catch(() => null);
		if (now) emit(Object.fromEntries(keys.map(k => [k, { newValue: now[k] }])));
	}

	async function deliver(ops) {
		if (BACKGROUND) return run(ops);
		for (let i = 0; i < TRIES; i++) {
			try {
				const r = await chrome.runtime.sendMessage({ ytaqStore: ops });
				if (r && r.ok) return;
			} catch {}
			await new Promise(ok => setTimeout(ok, 200 * (i + 1)));
		}
		return run(ops);
	}

	if (BACKGROUND) {
		chrome.runtime.onMessage.addListener((msg, sender, reply) => {
			if (!msg || !Array.isArray(msg.ytaqStore)) return;
			run(msg.ytaqStore).then(() => reply({ ok: true }), e => reply({ ok: false, error: String(e && e.message || e) }));
			return true;
		});
	}

	function remember(key, v) {
		cache.set(key, copy(v));
		loading.delete(key);
	}

	async function set(values, opts) {
		const missing = !!(opts && opts.ifMissing);
		if (!missing) for (const [k, v] of Object.entries(values)) remember(k, v);
		await send(Object.entries(values).map(([key, value]) => ({ key, value, ifMissing: missing })));
		if (missing) for (const k of Object.keys(values)) if (!loading.has(k)) cache.delete(k);
	}

	function remove(keys) {
		const list = Array.isArray(keys) ? keys : [keys];
		for (const k of list) remember(k, undefined);
		return send(list.map(key => ({ key, remove: true })));
	}

	function replace(values, drop) {
		for (const [k, v] of Object.entries(values)) remember(k, v);
		for (const k of drop) remember(k, undefined);
		return send([...Object.entries(values).map(([key, value]) => ({ key, value })), ...drop.map(key => ({ key, remove: true }))]);
	}

	async function edit(keys, fn, opts) {
		const base = await get(keys);
		const mine = copy(base);
		fn(mine);
		const keep = new Set((opts && opts.replace) || []);
		const ops = [];
		for (const key of keys) {
			if (same(base[key], mine[key])) continue;
			remember(key, mine[key]);
			if (mine[key] === undefined) ops.push({ key, remove: true });
			else if (keep.has(key)) ops.push({ key, value: mine[key] });
			else ops.push({ key, base: base[key], mine: mine[key] });
		}
		if (ops.length) await send(ops);
		return mine;
	}

	async function update(key, fn) {
		const out = await edit([key], got => {
			const next = fn(got[key]);
			if (next !== undefined) got[key] = next;
		});
		return out[key];
	}

	function merge(key, base, mine, setting) {
		remember(key, mine);
		return send([{ key, base, mine, setting }]);
	}

	function write(ops) {
		for (const o of ops) if (o.remove || 'value' in o) remember(o.key, o.remove ? undefined : o.value);
		return send(ops);
	}

	function resolveWith(fn) {
		resolver = fn;
	}

	function all() {
		return new Promise(ok => area.get(null, ok));
	}

	function on(keys, cb) {
		const entry = { keys: new Set(Array.isArray(keys) ? keys : [keys]), cb };
		listeners.add(entry);
		return () => listeners.delete(entry);
	}

	function watch(key, cb, fallback) {
		on(key, v => cb(v[key] === undefined ? copy(fallback) : v[key]));
		one(key, fallback).then(cb);
	}

	function emit(changes) {
		for (const [k, c] of Object.entries(changes)) {
			if (!cache.has(k) && !loading.has(k)) continue;
			cache.set(k, c.newValue);
			loading.delete(k);
		}
		for (const { keys, cb } of listeners) {
			let hit = null;
			const old = {};
			for (const k of keys) {
				if (!(k in changes)) continue;
				hit = hit || {};
				hit[k] = copy(changes[k].newValue);
				old[k] = changes[k].oldValue;
			}
			if (!hit) continue;
			try {
				cb(hit, old);
			} catch (e) {
				console.warn('[YTaq] store', e);
			}
		}
	}

	chrome.storage.onChanged.addListener((changes, name) => {
		if (name === 'local') emit(changes);
	});

	globalThis.YTaqStore = { get, one, set, remove, replace, edit, update, merge, merge3, write, resolveWith, all, on, watch, prime };
})();
