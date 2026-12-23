(function () {
	'use strict';

	const YTaq = window.YTaq;
	const M = window.YTaqMuteShared;

	const WATCHED_ATTR = 'data-ytaq-watched';
	const WATCHED_BAR = '.ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment, ytd-thumbnail-overlay-resume-playback-renderer #progress';
	let hide = { percent: 90, places: {} };

	function placeOf(el) {
		if (el.classList.contains('ytaq-feed-item')) return 'feed';
		const page = YTaq.page();
		if (page === 'watch') return el.closest('#related, ytd-watch-next-secondary-results-renderer') ? 'related' : null;
		return page;
	}

	function percentOf(el) {
		if (el.dataset && el.dataset.watched) return Number(el.dataset.watched);
		const bar = el.querySelector(WATCHED_BAR);
		return bar ? parseFloat(bar.style.width) || 0 : 0;
	}

	function watchedPass(items) {
		for (const el of items) {
			const place = placeOf(el);
			const on = M.hideOn && !!place && !!hide.places[place] && percentOf(el) >= hide.percent;
			el.toggleAttribute(WATCHED_ATTR, on);
		}
	}

	function configureWatched(v) {
		hide = { percent: Number(v.percent) || 0, places: v.places || {} };
		M.hideOn = Object.values(hide.places).some(Boolean);
		M.hideDirty = true;
		M.schedule();
	}

	M.hideOn = false;
	M.watchedPass = watchedPass;
	M.configureWatched = configureWatched;
})();
