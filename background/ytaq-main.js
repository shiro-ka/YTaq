(function () {
	'use strict';

	chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

	let tidying = Promise.resolve();
	function tidyChannels() {
		tidying = tidying.then(() => YTaqChannels.tidy()).catch(e => console.warn('[YTaq] channels: tidy', e));
	}

	chrome.runtime.onInstalled.addListener(tidyChannels);
	chrome.runtime.onStartup.addListener(tidyChannels);
	YTaqStore.on(YTaqChannels.TIDY_KEYS, tidyChannels);
})();
