(function () {
	'use strict';

	const YTaq = window.YTaq;
	const M = window.YTaqMuteShared;

	const OWNERS_KEY = 'ytaq_short_owners';
	const OWNERS_MAX = 3000;
	const LOOKUPS_AT_ONCE = 4;
	const LOOKUP_TIMEOUT_MS = 10000;
	const RETRY_MS = 30000;
	const RETRIES = 3;
	const owners = new Map();
	const failed = new Map();
	const queue = [];
	const asked = new Set();
	let running = 0;
	let saveTimer = 0;

	function linklessOwner(el) {
		const links = el.querySelectorAll(M.CHANNEL_LINKS);
		if (links.length || (el.dataset && el.dataset.channel)) return undefined;
		const a = el.querySelector('a[href^="/shorts/"], a[href^="/watch?v="]');
		const id = a && YTaq.videoId(a.getAttribute('href'));
		if (!id) return undefined;
		if (owners.has(id)) return owners.get(id);
		if (failed.has(id)) return '';
		lookup(id);
		return null;
	}

	function lookup(videoId) {
		if (asked.has(videoId)) return;
		asked.add(videoId);
		queue.push(videoId);
		pump();
	}

	function pump() {
		while (running < LOOKUPS_AT_ONCE && queue.length) {
			const videoId = queue.shift();
			running++;
			fetchOwner(videoId).then(handle => {
				if (handle === undefined) return retryLater(videoId);
				owners.set(videoId, handle);
				saveOwners();
				if (failed.delete(videoId)) {
					M.version++;
					M.schedule();
				}
			}).finally(() => {
				running--;
				M.recheckPending();
				pump();
			});
		}
	}

	function retryLater(videoId) {
		const tries = (failed.get(videoId) || 0) + 1;
		failed.set(videoId, tries);
		if (tries < RETRIES) setTimeout(() => {
			asked.delete(videoId);
			lookup(videoId);
		}, RETRY_MS * tries);
	}

	async function fetchOwner(videoId) {
		try {
			const url = 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + videoId);
			const res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
			if (!res.ok) return undefined;
			const json = await res.json();
			return M.handleOf(new URL(json.author_url).pathname) || '';
		} catch {
			return undefined;
		}
	}

	function saveOwners() {
		clearTimeout(saveTimer);
		saveTimer = setTimeout(() => {
			while (owners.size > OWNERS_MAX) owners.delete(owners.keys().next().value);
			YTaqStore.update(OWNERS_KEY, cur => {
				const all = Object.assign({}, cur || {}, Object.fromEntries(owners));
				const keys = Object.keys(all);
				for (const k of keys.slice(0, Math.max(0, keys.length - OWNERS_MAX))) delete all[k];
				return all;
			});
		}, 2000);
	}

	function loadOwners() {
		return YTaq.getStorage(OWNERS_KEY, {}).then(v => {
			for (const [k, h] of Object.entries(v || {})) if (!owners.has(k)) owners.set(k, h);
			M.version++;
			M.schedule();
		});
	}

	M.OWNERS_KEY = OWNERS_KEY;
	M.linklessOwner = linklessOwner;
	M.loadOwners = loadOwners;
})();
