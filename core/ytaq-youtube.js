(function () {
	'use strict';

	const ORIGIN = 'https://www.youtube.com';
	const CLIENT_KEY = 'ytaq_innertube';

	function apiUrl(path, key) {
		return ORIGIN + '/youtubei/v1/' + path + '?prettyPrint=false' + (key ? '&key=' + encodeURIComponent(key) : '');
	}

	function client(cfg, extra) {
		return Object.assign({ clientName: 'WEB', clientVersion: cfg.clientVersion, hl: cfg.hl, gl: cfg.gl }, extra);
	}

	globalThis.YTaqYouTube = Object.freeze({ ORIGIN, CLIENT_KEY, apiUrl, client });
})();
