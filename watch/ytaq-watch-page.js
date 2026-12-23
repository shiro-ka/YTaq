(function () {
	'use strict';

	const YTaq = window.YTaq;

	const W = window.YTaqWatchShared = {
		CLASS: 'ytaq-watch-wide',
		PIP_CLASS: 'ytaq-watch-pip',
		DESC_CLASS: 'ytaq-watch-desc-open',
		flexy,
		refit,
		onPageChange,
		measure,
	};

	const pageWatchers = new Set();
	let flexyEl = null;
	let flexyObserver = null;
	let notifyScheduled = false;

	function flexy() {
		return document.querySelector('ytd-watch-flexy');
	}

	function refit() {
		window.dispatchEvent(new Event('resize'));
	}

	function attachFlexy() {
		const page = flexy();
		if (!page || page === flexyEl) return;
		if (flexyObserver) flexyObserver.disconnect();
		flexyEl = page;
		flexyObserver = new MutationObserver(notifyPage);
		flexyObserver.observe(page, { attributes: true, attributeFilter: ['theater', 'fixed-panels', 'is-two-columns_', 'fullscreen'] });
	}

	function notifyPage() {
		if (notifyScheduled || !pageWatchers.size) return;
		notifyScheduled = true;
		requestAnimationFrame(() => {
			notifyScheduled = false;
			attachFlexy();
			for (const fn of [...pageWatchers]) fn();
		});
	}

	function onPageChange(fn) {
		pageWatchers.add(fn);
		attachFlexy();
		notifyPage();
		return () => pageWatchers.delete(fn);
	}

	YTaq.onMutation(notifyPage);

	for (const name of ['thumb_up', 'thumb_up_fill', 'thumb_down', 'thumb_down_fill', 'share', 'playlist_add', 'more_horiz']) {
		document.documentElement.style.setProperty('--watch-icon-' + name, YTaqIcons.url(name));
	}

	const observer = new ResizeObserver(measure);
	const observed = new Set();

	function observe(el) {
		if (observed.has(el)) return;
		observed.add(el);
		observer.observe(el);
	}

	function measure() {
		W.placeDesc();
		const classes = document.documentElement.classList;
		if (classes.contains('ytaq-watch-side') && classes.contains('ytaq-watch-desc-below') && !classes.contains('ytaq-watch-related')) W.expandDesc();
		const player = document.querySelector('#full-bleed-container');
		const primary = document.querySelector('ytd-watch-flexy #primary');
		const title = document.querySelector('ytd-watch-metadata #title-row');
		const row = document.querySelector('ytd-watch-metadata #top-row');
		if (!player || !primary || !title || !row) return;
		const page = flexy();
		if (page && !observed.has(page)) {
			observed.add(page);
			new MutationObserver(measure).observe(page, { attributes: true, attributeFilter: ['fixed-panels', 'panel-expanded', 'live-chat-present-and-expanded'] });
		}
		W.watchPip(player);
		for (const el of [player, primary, title, row]) observe(el);
		const root = document.documentElement.style;
		root.setProperty('--watch-card-width', player.getBoundingClientRect().width + 'px');
		root.setProperty('--watch-title-height', title.getBoundingClientRect().height + 'px');
		root.setProperty('--watch-row-height', row.getBoundingClientRect().height + 'px');
		W.placeDescButton();
		if (!classes.contains(W.PIP_CLASS)) {
			root.setProperty('--watch-card-height', title.getBoundingClientRect().height + row.getBoundingClientRect().height + 'px');
			const meta = document.querySelector('ytd-watch-metadata');
			if (meta) root.setProperty('--watch-above-desc', meta.getBoundingClientRect().bottom - player.getBoundingClientRect().top + 'px');
		}
		const primaryStyle = getComputedStyle(primary);
		root.setProperty('--watch-primary-width', primary.clientWidth - parseFloat(primaryStyle.paddingLeft) - parseFloat(primaryStyle.paddingRight) + 'px');
		const secondary = document.querySelector('ytd-watch-flexy #secondary');
		if (secondary) {
			const r = secondary.getBoundingClientRect();
			root.setProperty('--watch-pip-left', r.left + 'px');
			root.setProperty('--watch-pip-width', r.width + 'px');
			observe(secondary);
		}
		const chat = page && page.hasAttribute('fixed-panels') && !classes.contains('ytaq-replay-hide') && document.querySelector('ytd-watch-flexy #chat');
		root.setProperty('--watch-panel-width', chat ? chat.getBoundingClientRect().width + 'px' : '0px');
	}
})();
