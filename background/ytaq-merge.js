(function () {
	'use strict';

	const KEEP_GONE = 90 * 24 * 60 * 60 * 1000;
	const MOST_GONE = 300;
	const CUT = '\n';
	const ORDER = '#';

	const text = v => JSON.stringify(v === undefined ? null : v);
	const byName = (a, b) => a < b ? -1 : a > b ? 1 : 0;
	const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
	const part = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
	const under = (path, kind, name) => path + CUT + kind + part(name);

	function flatten(value) {
		const out = new Map();
		const walk = (path, v) => {
			if (Array.isArray(v)) {
				const ids = [];
				out.set(path, { leaf: '[]' });
				for (const x of v) {
					const id = JSON.stringify(plain(x) && x.id ? x.id : x);
					const at = under(path, '-', id);
					if (out.has(at)) continue;
					ids.push(at);
					if (plain(x) && x.id) walk(at, x);
					else out.set(at, { leaf: text(x), value: x });
				}
				out.set(path + CUT + ORDER, { leaf: text(ids), ids });
			} else if (plain(v)) {
				out.set(path, { leaf: '{}' });
				for (const k of Object.keys(v)) if (v[k] !== undefined) walk(under(path, '.', k), v[k]);
				for (const k of Object.keys(v)) if (v[k] !== undefined) out.get(under(path, '.', k)).name = k;
			} else out.set(path, { leaf: text(v), value: v });
		};
		if (value !== undefined) walk('', value);
		return out;
	}

	const parentOf = path => path === '' ? null : path.slice(0, path.lastIndexOf(CUT));

	function childrenOf(rec) {
		const out = new Map();
		for (const path of rec.keys()) {
			const up = parentOf(path);
			if (up === null) continue;
			if (!out.has(up)) out.set(up, []);
			out.get(up).push(path);
		}
		return out;
	}

	function build(rec) {
		if (!rec.has('')) return undefined;
		const kids = childrenOf(rec);
		const make = path => {
			const r = rec.get(path);
			const own = (kids.get(path) || []).filter(p => p !== path + CUT + ORDER);
			if (r.leaf === '[]') {
				const order = (rec.get(path + CUT + ORDER) || { ids: [] }).ids;
				const at = new Map(order.map((p, i) => [p, i]));
				return own.sort((a, b) => (at.get(a) ?? Infinity) - (at.get(b) ?? Infinity) || byName(a, b)).map(make);
			}
			if (r.leaf === '{}') return Object.fromEntries(own.sort(byName).map(p => [rec.get(p).name, make(p)]));
			return r.value;
		};
		return make('');
	}

	const blank = () => ({ at: {}, gone: {} });

	function restamp(stamps, from, to, now) {
		const next = { at: { ...stamps.at }, gone: { ...stamps.gone } };
		let touched = false;
		for (const [path, r] of to) {
			const was = from.get(path);
			if (was && was.leaf === r.leaf) continue;
			next.at[path] = now;
			delete next.gone[path];
			touched = true;
		}
		for (const path of from.keys()) {
			if (to.has(path)) continue;
			delete next.at[path];
			const up = parentOf(path);
			if (up === null || to.has(up) && !path.endsWith(CUT + ORDER)) next.gone[path] = now;
			else delete next.gone[path];
			touched = true;
		}
		return touched ? next : stamps;
	}

	function trim(gone, now) {
		return Object.fromEntries(Object.entries(gone).filter(([, t]) => t > now - KEEP_GONE).sort(([a, s], [b, t]) => t - s || byName(a, b)).slice(0, MOST_GONE));
	}

	function pick(a, b, path) {
		if (!a || !b) return a || b;
		if (path.endsWith(CUT + ORDER) && a.t === b.t) return a.ids.length !== b.ids.length ? (a.ids.length > b.ids.length ? a : b) : a.leaf >= b.leaf ? a : b;
		if (a.t !== b.t) return a.t > b.t ? a : b;
		return a.leaf >= b.leaf ? a : b;
	}

	function merge(a, b, now) {
		const all = new Map();
		for (const s of [a, b]) for (const [path, r] of s.rec) all.set(path, pick(all.get(path), { ...r, t: s.stamps.at[path] || 0 }, path));
		const kids = childrenOf(all);
		const newest = new Map();
		const age = path => {
			let t = all.get(path).t;
			for (const p of kids.get(path) || []) t = Math.max(t, age(p));
			newest.set(path, t);
			return t;
		};
		if (all.has('')) age('');
		const rec = new Map();
		const stamps = blank();
		const goneAt = path => Math.max(a.stamps.gone[path] ?? -1, b.stamps.gone[path] ?? -1);
		const keep = path => {
			const r = all.get(path);
			if (goneAt(path) >= newest.get(path)) return;
			rec.set(path, r);
			if (r.t) stamps.at[path] = r.t;
			if (r.leaf !== '{}' && r.leaf !== '[]') return;
			const sign = r.leaf === '{}' ? '.' : '-';
			for (const p of kids.get(path) || []) if (p[path.length + 1] === sign) keep(p);
			if (r.leaf !== '[]') return;
			const end = path + CUT + ORDER;
			const first = all.get(end);
			const rest = [...new Set([a, b].flatMap(s => (s.rec.get(end) || { ids: [] }).ids))].filter(p => !first.ids.includes(p)).sort((x, y) => newest.get(x) - newest.get(y) || byName(x, y));
			const ids = [...first.ids, ...rest].filter(p => rec.has(p));
			rec.set(end, { leaf: text(ids), ids });
			if (first.t) stamps.at[end] = first.t;
		};
		if (all.has('')) keep('');
		for (const s of [a, b]) for (const path of Object.keys(s.stamps.gone)) {
			if (rec.has(path)) continue;
			const up = parentOf(path);
			if (up === null || rec.has(up)) stamps.gone[path] = goneAt(path);
		}
		stamps.gone = trim(stamps.gone, now);
		return { rec, stamps };
	}

	function sameRec(a, b) {
		if (a.size !== b.size) return false;
		for (const [path, r] of a) if (!b.has(path) || b.get(path).leaf !== r.leaf) return false;
		return true;
	}

	function pack(rec, stamps, now) {
		const runs = [];
		for (const path of [...rec.keys()].sort(byName)) {
			const t = stamps.at[path] || 0;
			if (runs.length && runs[runs.length - 2] === t) runs[runs.length - 1]++;
			else runs.push(t, 1);
		}
		return JSON.stringify({ r: runs, g: Object.fromEntries(Object.entries(trim(stamps.gone, now)).sort(([a], [b]) => byName(a, b))) });
	}

	function unpack(rec, json) {
		const { r, g } = JSON.parse(json);
		const stamps = { at: {}, gone: g || {} };
		let i = 0;
		let left = r.length ? r[1] : 0;
		for (const path of [...rec.keys()].sort(byName)) {
			while (!left && i + 2 < r.length) { i += 2; left = r[i + 1]; }
			if (r[i]) stamps.at[path] = r[i];
			left--;
		}
		return stamps;
	}

	function newestOf(stamps) {
		let t = 0;
		for (const o of [stamps.at, stamps.gone]) for (const k in o) if (o[k] > t) t = o[k];
		return t;
	}

	globalThis.YTaqMerge = { flatten, build, blank, restamp, merge, sameRec, pack, unpack, newestOf };
})();
