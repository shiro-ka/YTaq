(function () {
	'use strict';

	const YTaq = window.YTaq;
	const W = window.YTaqWatchShared;
	const { CLASS, PIP_CLASS, DESC_CLASS, flexy, refit, measure } = W;

	const MORPH_CLASS = 'ytaq-watch-morph';
	const PIP_VISIBLE_RATIO = 0.5;
	const HOLD_CLASS = 'ytaq-watch-hold';
	const HOLD_MS = 15000;
	const TWO_COLUMNS = '[theater][is-two-columns_]:not([fixed-panels]):not([fullscreen])';
	let hold = null;
	let morphing = false;
	let pipWatched = false;

	const pipObserver = new IntersectionObserver(entries => {
		if (hold) return;
		const on = entries[entries.length - 1].intersectionRatio < PIP_VISIBLE_RATIO;
		document.documentElement.classList.toggle(PIP_CLASS, on);
		document.documentElement.classList.remove(DESC_CLASS);
		refit();
	}, { rootMargin: '-56px 0px 0px 0px', threshold: [PIP_VISIBLE_RATIO] });

	function watchPip(player) {
		if (pipWatched) return;
		pipWatched = true;
		pipObserver.observe(player);
	}

	function snapped(el) {
		return el && Math.abs(el.getBoundingClientRect().top - parseFloat(getComputedStyle(el).scrollMarginTop)) < 4;
	}

	function scrollable(e, selector, down) {
		const box = e.target.closest && e.target.closest(selector);
		if (!box) return false;
		return down ? box.scrollTop + box.clientHeight < box.scrollHeight - 1 : box.scrollTop > 0;
	}

	function morph(on, target) {
		const classes = document.documentElement.classList;
		morphing = true;
		classes.add(MORPH_CLASS);
		document.startViewTransition(() => {
			classes.toggle(PIP_CLASS, on);
			classes.remove(DESC_CLASS);
			measure();
			target.scrollIntoView({ block: 'start', behavior: 'instant' });
			refit();
		}).finished.finally(() => {
			morphing = false;
			classes.remove(MORPH_CLASS);
		});
	}

	function onWheel(e) {
		if (morphing) return e.preventDefault();
		if (hold || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.ctrlKey) return;
		const classes = document.documentElement.classList;
		if (!classes.contains(CLASS) || !classes.contains('ytaq-watch-side') || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const page = flexy();
		if (!page || !page.matches(TWO_COLUMNS)) return;
		const player = document.querySelector('#full-bleed-container');
		const comments = document.querySelector('ytd-comments');
		if (!player || !comments) return;
		const pip = classes.contains(PIP_CLASS);
		if (!pip && e.deltaY > 0 && snapped(player) && !scrollable(e, 'ytd-watch-metadata #bottom-row', true)) {
			e.preventDefault();
			morph(true, comments);
		} else if (pip && e.deltaY < 0 && snapped(comments) && !scrollable(e, 'ytd-comments, ytd-watch-metadata #bottom-row, #related, ytd-playlist-panel-renderer #items', false)) {
			e.preventDefault();
			morph(false, player);
		}
	}

	let wheelOn = false;
	function syncWheel() {
		const classes = document.documentElement.classList;
		const want = YTaq.page() === 'watch' && classes.contains(CLASS) && classes.contains('ytaq-watch-side');
		if (want === wheelOn) return;
		wheelOn = want;
		if (want) window.addEventListener('wheel', onWheel, { passive: false, capture: true });
		else window.removeEventListener('wheel', onWheel, { capture: true });
	}

	function parseTime(text) {
		const m = text && text.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
		if (!m || !text) return null;
		return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
	}

	document.addEventListener('click', e => {
		if (!document.documentElement.classList.contains(PIP_CLASS) || !document.documentElement.classList.contains('ytaq-watch-side')) return;
		if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
		const page = flexy();
		if (!page || !page.matches(TWO_COLUMNS)) return;
		const a = e.target.closest && e.target.closest('ytd-comments a[href], ytd-watch-metadata a[href]');
		if (!a) return;
		const url = new URL(a.href);
		if (url.searchParams.get('v') !== new URLSearchParams(location.search).get('v')) return;
		const time = parseTime(url.searchParams.get('t'));
		const video = document.querySelector('video');
		if (time === null || !video) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		video.currentTime = time;
	}, true);

	function playlistId() {
		return new URLSearchParams(location.search).get('list');
	}

	function endHold() {
		if (!hold) return;
		hold = null;
		document.documentElement.classList.remove(HOLD_CLASS);
		const player = document.querySelector('#full-bleed-container');
		if (player) {
			pipObserver.unobserve(player);
			pipObserver.observe(player);
		}
	}

	function contentHeight() {
		const app = document.querySelector('ytd-app');
		return app ? app.getBoundingClientRect().height : Infinity;
	}

	function keepPosition(current) {
		if (hold !== current) return;
		if (performance.now() > current.until) return endHold();
		window.scrollTo({ top: current.top, behavior: 'instant' });
		if (current.settled && contentHeight() >= current.top + window.innerHeight) return endHold();
		requestAnimationFrame(() => keepPosition(current));
	}

	YTaq.onNavigateStart(() => {
		const page = flexy();
		if (hold || !page || !page.hasAttribute('show-playlist')) return;
		if (!document.documentElement.classList.contains(PIP_CLASS)) return;
		hold = { top: window.scrollY, list: playlistId(), until: performance.now() + HOLD_MS };
		document.documentElement.style.setProperty('--watch-hold-height', document.documentElement.scrollHeight + 'px');
		document.documentElement.classList.add(HOLD_CLASS);
		keepPosition(hold);
	});

	function settleHold() {
		if (!hold) return;
		if (YTaq.page() === 'watch' && playlistId() === hold.list) {
			hold.settled = true;
			return;
		}
		endHold();
		window.scrollTo({ top: 0, behavior: 'instant' });
	}

	for (const type of ['wheel', 'touchstart', 'keydown']) {
		window.addEventListener(type, endHold, { capture: true, passive: true });
	}

	W.watchPip = watchPip;
	W.syncWheel = syncWheel;
	W.settleHold = settleHold;
})();
