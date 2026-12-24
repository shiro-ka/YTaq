(function () {
	'use strict';

	let embedReferer = null;
	const ready = YTaqSettings.get('embedReferer').then(v => { embedReferer = v; });
	YTaqSettings.onChange('embedReferer', v => { embedReferer = v; });

	function setReferer(details) {
		if (!embedReferer) return;
		if (!/^https:\/\/www\.youtube\.com\//.test(details.documentUrl || details.originUrl || '')) return;
		const headers = details.requestHeaders.filter(h => h.name.toLowerCase() !== 'referer');
		headers.push({ name: 'Referer', value: embedReferer });
		return { requestHeaders: headers };
	}

	browser.webRequest.onBeforeSendHeaders.addListener(
		details => embedReferer === null ? ready.then(() => setReferer(details)) : setReferer(details),
		{
			urls: [
				'*://www.youtube-nocookie.com/embed/*',
				'*://www.youtube.com/embed/*'
			],
			types: ['sub_frame']
		},
		['blocking', 'requestHeaders']
	);
})();
