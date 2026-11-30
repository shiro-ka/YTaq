(function () {
	'use strict';

	const YTaq = window.YTaq;

	YTaqSettings.rootClass('searchGrid', 'ytaq-search-grid');
	YTaqSettings.rootClass('cardHeader', 'ytaq-card-header');
	YTaqSettings.rootClass('hideCardBadges', 'ytaq-hide-card-badges');
	YTaqSettings.rootClass('compactCards', 'ytaq-compact-');
	YTaqSettings.rootClass('homeHide', 'ytaq-home-hide-');

	let clickAction = YTaqSettings.defaults('click');
	YTaqSettings.watch('click', v => { clickAction = v; });
	let popupResume = YTaqSettings.defaults('popupResume');
	YTaqSettings.watch('popupResume', v => { popupResume = !!v; });

	const RENDERERS = 'ytd-video-renderer, ytd-rich-item-renderer, ytd-grid-video-renderer, ' +
		'ytd-compact-video-renderer, yt-lockup-view-model, ytm-shorts-lockup-view-model, ' +
		'ytm-shorts-lockup-view-model-v2, ytd-reel-item-renderer, .ytaq-feed-item';

	const TITLE_SELECTORS = [
		'#video-title',
		'.ytLockupMetadataViewModelTitle',
		'h3 a',
		'.ytaq-feed-title',
		'yt-formatted-string'
	].join(',');

	function extractTitle(a) {
		const parent = a.closest(RENDERERS);
		const el = a.matches(TITLE_SELECTORS) ? a : (parent && parent.querySelector(TITLE_SELECTORS)) || a.querySelector(TITLE_SELECTORS);
		return a.getAttribute('title') ||
			(el && (el.getAttribute('title') || window.YTaqTitle.originalOf(el).trim())) ||
			'';
	}

	function findAnchor(e, target) {
		if (e.composedPath) {
			const path = e.composedPath();
			for (let i = 0; i < path.length; i++) {
				const n = path[i];
				if (n === document || n === window) break;
				if (n.nodeType === 1 && n.tagName === 'A' && n.getAttribute('href')) return n;
			}
		}
		return target.closest ? target.closest('a[href]') : null;
	}

	function resumeAt(href) {
		if (!popupResume) return 0;
		const match = /^(\d+)s?$/.exec(new URL(href).searchParams.get('t') || '');
		return match ? Number(match[1]) : 0;
	}

	function isChosenList(a, href) {
		const params = new URL(href).searchParams;
		const list = params.get('list');
		if (!list) return false;
		const autoMix = params.get('start_radio') === '1' && list === 'RD' + params.get('v');
		return !(autoMix && a.closest('ytd-video-renderer, ytd-compact-video-renderer'));
	}

	function onClick(e) {
		if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;

		const t = e.target;
		if (!t || !t.closest) return;

		if (t.closest('#ytaq-popup')) return;

		const a = findAnchor(e, t);
		if (!a || !a.closest(RENDERERS)) return;

		const href = a.href;
		if (isChosenList(a, href)) {
			YTaq.log('home: skip (playlist)', href);
			return;
		}

		const videoId = YTaq.videoId(href);
		if (!videoId) {
			YTaq.log('home: skip (no video id)', href);
			return;
		}

		if (clickAction === 'normal') return;
		if (clickAction === 'popup' && !window.YTaqPopup) return;

		e.preventDefault();
		e.stopPropagation();
		e.stopImmediatePropagation();

		if (clickAction === 'newtab') {
			window.open(href, '_blank', 'noopener');
			return;
		}

		window.YTaqPopup.showVideoPopup(videoId, extractTitle(a), href.includes('/shorts/'), resumeAt(href));
	}

	YTaq.ready(() => {
		document.addEventListener('click', onClick, true);
		YTaq.log('home: click delegation ready');
	});
})();
