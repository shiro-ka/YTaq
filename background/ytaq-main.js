chrome.browserAction.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.storage.local.get(['ytaq_shorts_hide', 'ytaq_perf'], r => {
	const perf = r.ytaq_perf;
	if (r.ytaq_shorts_hide || !perf || !('hideShorts' in perf || 'hideHomeShorts' in perf)) return;
	const all = !!perf.hideShorts;
	const places = YTaqSettings.defaults('shortsHide');
	for (const k in places) places[k] = all;
	places.home = all || perf.hideHomeShorts !== false;
	chrome.storage.local.set({ ytaq_shorts_hide: places });
});

let tidying = Promise.resolve();
function tidyChannels() {
	tidying = tidying.then(() => YTaqChannels.tidy()).catch(e => console.warn('[YTaq] channels: tidy', e));
}
tidyChannels();
chrome.storage.onChanged.addListener((changes, area) => {
	if (area === 'local' && YTaqChannels.TIDY_KEYS.some(k => k in changes)) tidyChannels();
});
