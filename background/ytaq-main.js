(function () {
	'use strict';

	chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

	function migrateShorts() {
		return YTaqStore.get(['ytaq_shorts_hide', 'ytaq_perf']).then(r => {
			const perf = r.ytaq_perf;
			if (r.ytaq_shorts_hide || !perf || !('hideShorts' in perf || 'hideHomeShorts' in perf)) return;
			const all = !!perf.hideShorts;
			const places = YTaqSettings.defaults('shortsHide');
			for (const k in places) places[k] = all;
			places.home = all || perf.hideHomeShorts !== false;
			return YTaqStore.set({ ytaq_shorts_hide: places });
		});
	}

	let tidying = Promise.resolve();
	function tidyChannels() {
		tidying = tidying.then(() => YTaqChannels.tidy()).catch(e => console.warn('[YTaq] channels: tidy', e));
	}

	chrome.runtime.onInstalled.addListener(() => {
		migrateShorts();
		tidyChannels();
	});
	chrome.runtime.onStartup.addListener(tidyChannels);
	YTaqStore.on(YTaqChannels.TIDY_KEYS, tidyChannels);
})();
