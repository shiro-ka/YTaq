(function () {
	'use strict';

	const DEBUG = false;

	const noop = function () {};
	const log = DEBUG ? console.log.bind(console, '[YTaq]') : noop;
	const warn = DEBUG ? console.warn.bind(console, '[YTaq]') : noop;
	const report = console.warn.bind(console, '[YTaq]');

	const CHANNEL_PATH = /^\/(@[^/]+|channel\/UC[^/]+|c\/[^/]+|user\/[^/]+)(\/|$)/;

	const VIDEO_ID_PATTERNS = [
		/[?&]v=([\w-]{11})/,
		/\/shorts\/([\w-]{11})/,
		/\/embed\/([\w-]{11})/
	];

	function safe(fn, arg) {
		try {
			fn(arg);
		} catch (e) {
			warn('callback error:', e);
		}
	}

	const navCallbacks = new Set();
	let lastHref = location.href;
	let navScheduled = false;

	let lastFlushAt = -Infinity;

	function flushNav() {
		navScheduled = false;
		const now = performance.now();
		if (location.href === lastHref && now - lastFlushAt < 1500) return;
		lastFlushAt = now;
		lastHref = location.href;
		log('navigate:', lastHref);
		navCallbacks.forEach(cb => safe(cb));
	}

	function scheduleNav() {
		if (navScheduled) return;
		navScheduled = true;
		requestAnimationFrame(flushNav);
	}

	const navStartCallbacks = new Set();
	window.addEventListener('yt-navigate-start', () => navStartCallbacks.forEach(cb => safe(cb)), true);

	window.addEventListener('yt-navigate-finish', scheduleNav, true);
	window.addEventListener('yt-page-data-updated', scheduleNav, true);
	window.addEventListener('popstate', scheduleNav);
	window.addEventListener('hashchange', scheduleNav);

	const mutCallbacks = new Set();
	let observer = null;
	let pendingAdded = [];
	let mutScheduled = false;

	function outermost(nodes) {
		const set = new Set();
		for (const n of nodes) if (n.isConnected) set.add(n);
		const out = [];
		for (const n of set) {
			let p = n.parentElement;
			while (p && !set.has(p)) p = p.parentElement;
			if (!p) out.push(n);
		}
		return out;
	}

	function flushMutations() {
		mutScheduled = false;
		const added = outermost(pendingAdded);
		pendingAdded = [];
		if (!added.length) return;
		mutCallbacks.forEach(cb => safe(cb, added));
	}

	function onRecords(records) {
		for (let i = 0; i < records.length; i++) {
			const nodes = records[i].addedNodes;
			for (let j = 0; j < nodes.length; j++) {
				const n = nodes[j];
				if (n.nodeType === 1) {
					pendingAdded.push(n);
				} else if (n.nodeType === 3 && n.parentElement) {
					pendingAdded.push(n.parentElement);
				}
			}
		}

		if (location.href !== lastHref) scheduleNav();

		if (!pendingAdded.length || mutScheduled) return;
		mutScheduled = true;
		requestAnimationFrame(flushMutations);
	}

	function ensureObserver() {
		if (observer || !document.body) return;
		observer = new MutationObserver(onRecords);
		observer.observe(document.body, { childList: true, subtree: true });
		log('shared observer started');
	}

	const readyCallbacks = [];
	let isReady = false;
	let loaded = false;

	function runReady() {
		if (isReady || !loaded || !document.body) return;
		isReady = true;
		ensureObserver();
		while (readyCallbacks.length) safe(readyCallbacks.shift());
	}

	const YTaq = {
		DEBUG,
		log,
		warn,
		report,

		el(tag, cls, text) {
			const e = document.createElement(tag);
			if (cls) e.className = cls;
			if (text != null) e.textContent = text;
			return e;
		},

		page() {
			const path = location.pathname;
			if (path === '/') return 'home';
			if (path === '/results') return 'search';
			if (path === '/watch') return 'watch';
			if (path === '/feed/subscriptions') return 'subs';
			if (CHANNEL_PATH.test(path)) return 'channel';
			if (path.startsWith('/hashtag/') || path.startsWith('/feed/explore') || path.startsWith('/feed/trending') || path === '/gaming') return 'explore';
			return null;
		},

		channelPath() {
			const m = CHANNEL_PATH.exec(location.pathname);
			return m ? '/' + m[1] : null;
		},

		videoId(url) {
			if (!url) return null;
			for (const re of VIDEO_ID_PATTERNS) {
				const m = url.match(re);
				if (m) return m[1];
			}
			return null;
		},

		clockSeconds(text) {
			if (!/^\d+(:\d{1,2}){1,2}$/.test(text || '')) return null;
			return text.split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
		},

		start() {
			loaded = true;
			runReady();
		},

		ready(cb) {
			if (isReady) return safe(cb);
			readyCallbacks.push(cb);
		},

		onNavigate(cb) {
			navCallbacks.add(cb);
			return () => navCallbacks.delete(cb);
		},

		onNavigateStart(cb) {
			navStartCallbacks.add(cb);
			return () => navStartCallbacks.delete(cb);
		},

		onMutation(cb) {
			mutCallbacks.add(cb);
			YTaq.ready(ensureObserver);
			return () => mutCallbacks.delete(cb);
		},

		waitFor(selector, cb, tries) {
			let left = typeof tries === 'number' ? tries : 180;
			(function attempt() {
				const el = document.querySelector(selector);
				if (el) return cb(el);
				if (--left <= 0) return;
				requestAnimationFrame(attempt);
			})();
		},

		getStorage(key, fallback) {
			return YTaqStore.one(key, fallback);
		},

		expands(button, panel) {
			const sync = () => button.setAttribute('aria-expanded', String(!panel.hidden));
			sync();
			new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
		},

		onStorageChange(key, cb) {
			return YTaqStore.on(key, v => safe(cb, v[key]));
		}
	};

	window.YTaq = YTaq;

	if (!document.body) {
		document.addEventListener('DOMContentLoaded', runReady, { once: true });
		new MutationObserver(function (_, obs) {
			if (!document.body) return;
			obs.disconnect();
			runReady();
		}).observe(document.documentElement, { childList: true });
	}
})();
