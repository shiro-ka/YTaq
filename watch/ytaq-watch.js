(function () {
	'use strict';

	const YTaq = window.YTaq;
	const W = window.YTaqWatchShared;
	const { CLASS, DESC_CLASS, flexy, refit, measure, onPageChange } = W;
	const POLL_MS = 700;
	const MAX_CLICKS = 3;
	const MAX_POLLS = 30;

	let wide = YTaqSettings.defaults('watchWide');
	let loaded = false;

	const BOOT_CLASS = 'ytaq-watch-boot';
	const BOOT_MAX_MS = 3000;
	let booted = false;
	let bootOff = null;
	let bootLimit = 0;

	function bootStop() {
		if (bootOff) bootOff();
		bootOff = null;
		clearTimeout(bootLimit);
	}

	function bootStart() {
		if (booted || !wide || YTaq.page() !== 'watch') return;
		document.documentElement.classList.add(BOOT_CLASS);
		bootStop();
		bootOff = onPageChange(bootCheck);
		bootLimit = setTimeout(bootEnd, BOOT_MAX_MS);
	}

	function bootEnd() {
		booted = true;
		bootStop();
		document.documentElement.classList.remove(BOOT_CLASS);
	}

	function bootCheck() {
		const page = flexy();
		if (page && page.hasAttribute('player-unavailable')) return bootEnd();
		if (!page || !page.hasAttribute('theater')) return;
		if (!document.querySelector('ytd-masthead ytd-topbar-logo-renderer')) return;
		if (!document.querySelector('ytd-watch-metadata #title-row') || !document.querySelector('ytd-watch-metadata #top-row')) return;
		if (document.documentElement.scrollHeight <= window.innerHeight) return;
		bootStop();
		measure();
		requestAnimationFrame(() => requestAnimationFrame(bootEnd));
	}

	bootStart();

	function setTheater(on) {
		const page = flexy();
		if (!page || page.hasAttribute('theater') === on) return;
		const button = document.querySelector('.ytp-size-button');
		if (button) button.click();
	}

	let run = 0;

	function apply() {
		const current = ++run;
		let clicks = 0;
		let polls = 0;
		const step = () => {
			if (current !== run || !wide || YTaq.page() !== 'watch') return;
			const page = flexy();
			if (page && page.hasAttribute('theater')) {
				refit();
				measure();
				if (!document.querySelector('ytd-watch-metadata #top-row') && ++polls < MAX_POLLS) setTimeout(step, POLL_MS);
				return;
			}
			const button = document.querySelector('.ytp-size-button');
			if (page && button && clicks < MAX_CLICKS) {
				clicks++;
				button.click();
			}
			if (clicks < MAX_CLICKS && ++polls < MAX_POLLS) setTimeout(step, POLL_MS);
		};
		step();
	}

	YTaqSettings.watch('watchWide', v => {
		const turnedOff = loaded && wide && !v;
		loaded = true;
		wide = !!v;
		document.documentElement.classList.toggle(CLASS, wide);
		if (wide) bootStart();
		else bootEnd();
		if (wide) document.cookie = 'wide=1; domain=.youtube.com; path=/; max-age=31536000; secure';
		if (turnedOff) setTheater(false);
		W.syncWheel();
		apply();
	});

	YTaqSettings.watch('watchSide', v => {
		document.documentElement.classList.toggle('ytaq-watch-side', !!v);
		W.syncWheel();
		refit();
	});

	YTaqSettings.watch('watchCloseReplay', W.configureReplay);

	YTaqSettings.watch('watchDescBelow', v => {
		document.documentElement.classList.toggle('ytaq-watch-desc-below', !!v);
		measure();
	});

	YTaqSettings.rootClass('watchRelated', 'ytaq-watch-related');

	YTaqSettings.watch('watchFitInfo', v => {
		document.documentElement.classList.toggle('ytaq-watch-fit', !!v);
		refit();
	});

	YTaq.ready(apply);
	YTaq.onNavigate(() => {
		W.settleHold();
		W.syncWheel();
		document.documentElement.classList.remove(DESC_CLASS);
		bootStart();
		apply();
		W.closeReplayChat();
	});
})();
