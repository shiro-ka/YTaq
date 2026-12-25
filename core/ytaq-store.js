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

	function set(values) {
		for (const [k, v] of Object.entries(values)) {
			cache.set(k, copy(v));
			loading.delete(k);
		}
		return new Promise(ok => area.set(values, ok));
	}

	function remove(keys) {
		const list = Array.isArray(keys) ? keys : [keys];
		for (const k of list) {
			cache.set(k, undefined);
			loading.delete(k);
		}
		return new Promise(ok => area.remove(list, ok));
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

	chrome.storage.onChanged.addListener((changes, name) => {
		if (name !== 'local') return;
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
	});

	globalThis.YTaqStore = { get, one, set, remove, all, on, watch, prime };
})();
