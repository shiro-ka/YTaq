(function () {
	'use strict';

	const FEED_KEY = 'ytaq_feed';
	const FOLDERS_KEY = 'ytaq_folders';
	const { ORIGIN, CLIENT_KEY } = YTaqYouTube;

	const RSS_SIZE = 15;
	const KEEP_PER_CHANNEL = 200;
	const DETAILS_PER_RUN = 60;
	const DETAILS_FIRST = 30;
	const REQUEST_GAP_MS = 300;
	const RECHECK_MS = 30 * 60 * 1000;
	const FAILS_IN_A_ROW = 3;
	const SHORTS_MAX_SECONDS = 180;
	const INTERVAL_MS = 30 * 60 * 1000;
	const MIN_GAP_MS = 2 * 60 * 1000;
	const RSS_DOWN_GAP_MS = 2 * 60 * 60 * 1000;
	const VIDEOS_TAB = 'EgZ2aWRlb3PyBgQKAjoA';
	const STREAMS_TAB = 'EgdzdHJlYW1z8gYECgJ6AA==';
	const SHORTS_TAB = 'EgZzaG9ydHPyBgUKA5oBAA==';
	const BASE_TABS = [VIDEOS_TAB, STREAMS_TAB];

	const FETCH_TIMEOUT_MS = 20 * 1000;
	const ALARM = 'ytaq-feed';
	const STATE_KEY = 'ytaq_feed_state';
	const BEAT_KEY = 'ytaq_feed_beat';
	const session = browser.storage.session;

	async function state() {
		return Object.assign({ lastFull: 0, rssDown: false, backfillAll: false }, (await session.get(STATE_KEY))[STATE_KEY]);
	}

	async function setState(patch) {
		await session.set({ [STATE_KEY]: Object.assign(await state(), patch) });
	}

	async function net(url, opts) {
		await session.set({ [BEAT_KEY]: Date.now() });
		return fetch(url, Object.assign({ signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }, opts));
	}

	YTaqSettings.onChange('feedShorts', v => {
		if (v) setState({ backfillAll: Date.now() }).then(() => refresh());
	});

	const read = YTaqStore.get;
	const write = YTaqStore.set;

	function emptyFeed() {
		return { channels: {}, videos: {} };
	}

	async function fetchRss(channelId) {
		const res = await net(ORIGIN + '/feeds/videos.xml?channel_id=' + encodeURIComponent(channelId), { credentials: 'omit' });
		if (!res.ok) throw new Error('rss ' + res.status);
		const doc = new DOMParser().parseFromString(await res.text(), 'text/xml');
		return [...doc.getElementsByTagName('entry')].map(e => ({
			id: e.getElementsByTagName('yt:videoId')[0].textContent,
			title: e.getElementsByTagName('title')[0].textContent,
			published: Date.parse(e.getElementsByTagName('published')[0].textContent)
		}));
	}

	async function innertube(path, body) {
		const cfg = (await read([CLIENT_KEY]))[CLIENT_KEY];
		if (!cfg || !cfg.clientVersion) throw new Error('no client version');
		const res = await net(YTaqYouTube.apiUrl(path), {
			method: 'POST',
			credentials: 'omit',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(Object.assign({
				context: { client: YTaqYouTube.client(cfg, { hl: cfg.hl || 'ja', gl: cfg.gl || 'JP' }) }
			}, body))
		});
		if (!res.ok) throw new Error(path + ' ' + res.status);
		return res.json();
	}

	function collectLockups(node, out) {
		if (Array.isArray(node)) {
			for (const n of node) collectLockups(n, out);
		} else if (node && typeof node === 'object') {
			const l = node.lockupViewModel;
			if (l && l.contentId && l.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
				const meta = l.metadata && l.metadata.lockupMetadataViewModel;
				out.push({ id: l.contentId, title: meta && meta.title ? meta.title.content : '' });
				return;
			}
			const s = node.shortsLockupViewModel;
			const reel = s && s.onTap && s.onTap.innertubeCommand && s.onTap.innertubeCommand.reelWatchEndpoint;
			if (reel && reel.videoId) {
				const text = s.overlayMetadata && s.overlayMetadata.primaryText;
				out.push({ id: reel.videoId, title: text ? text.content : '' });
				return;
			}
			for (const k in node) collectLockups(node[k], out);
		}
		return out;
	}

	async function readTabs(channelId, tabs) {
		const found = [];
		for (const params of tabs) {
			try {
				collectLockups(await innertube('browse', { browseId: channelId, params }), found);
			} catch (e) {
				console.warn('[YTaq feed] tab', channelId, e.message);
			}
		}
		return found;
	}

	async function isShort(id) {
		const res = await net(ORIGIN + '/shorts/' + id, { method: 'HEAD', redirect: 'manual', credentials: 'omit' });
		return res.status === 200;
	}

	async function details(id) {
		const json = await innertube('player', { videoId: id, contentCheckOk: true, racyCheckOk: true });
		const vd = json.videoDetails || {};
		const mf = (json.microformat && json.microformat.playerMicroformatRenderer) || {};
		const seconds = Number(vd.lengthSeconds || 0);
		const live = !!vd.isLiveContent;
		const upcoming = !!vd.isUpcoming;
		const short = !live && seconds > 0 && seconds <= SHORTS_MAX_SECONDS ? await isShort(id) : false;
		const start = mf.liveBroadcastDetails && mf.liveBroadcastDetails.startTimestamp;
		const offer = json.playabilityStatus && json.playabilityStatus.errorScreen && json.playabilityStatus.errorScreen.playerLegacyDesktopYpcOfferRenderer;
		return {
			checkedAt: Date.now(),
			unsettled: !json.videoDetails || upcoming || !!(mf.liveBroadcastDetails && mf.liveBroadcastDetails.isLiveNow),
			members: !!(offer && offer.offerId === 'sponsors_only_video'),
			seconds,
			upcoming,
			liveNow: !!(mf.liveBroadcastDetails && mf.liveBroadcastDetails.isLiveNow),
			short,
			published: Date.parse(start || mf.publishDate || '') || null
		};
	}

	function prune(feed, channelId) {
		const ids = Object.keys(feed.videos)
			.filter(id => feed.videos[id].channel === channelId)
			.sort((a, b) => (feed.videos[b].published || 0) - (feed.videos[a].published || 0));
		for (const id of ids.slice(KEEP_PER_CHANNEL)) delete feed.videos[id];
	}

	function addUndated(feed, channelId, found) {
		for (const e of found) {
			if (!feed.videos[e.id]) feed.videos[e.id] = { channel: channelId, title: e.title, published: null, detail: null };
		}
	}

	async function refreshChannel(feed, channelId, ctx) {
		const prev = feed.channels[channelId];
		let entries;
		try {
			entries = await fetchRss(channelId);
		} catch (e) {
			console.warn('[YTaq feed] rss', channelId, e.message);
			ctx.rssFailed = true;
			addUndated(feed, channelId, await readTabs(channelId, ctx.tabs));
			feed.channels[channelId] = { fetchedAt: Date.now(), newest: prev && prev.newest || 0, failed: true };
			return;
		}
		const oldest = entries.length ? Math.min(...entries.map(e => e.published)) : 0;
		const gap = ctx.backfillAll || !prev || (prev.newest && entries.length >= RSS_SIZE && oldest > prev.newest);

		for (const e of entries) {
			const v = feed.videos[e.id];
			if (v) {
				v.title = e.title;
			} else {
				feed.videos[e.id] = { channel: channelId, title: e.title, published: e.published, detail: null };
			}
		}

		if (gap) addUndated(feed, channelId, await readTabs(channelId, ctx.tabs));

		const newest = Math.max(prev && prev.newest || 0, ...entries.map(e => e.published));
		feed.channels[channelId] = { fetchedAt: Date.now(), newest };
	}

	function needsDetail(v) {
		if (v.missed && Date.now() - v.missed < RECHECK_MS) return false;
		const d = v.detail;
		if (!d || !('members' in d)) return true;
		const unsettled = 'unsettled' in d ? d.unsettled : d.upcoming || d.liveNow;
		return !!unsettled && Date.now() - (d.checkedAt || 0) > RECHECK_MS;
	}

	function detailQueue(feed) {
		const rank = {};
		const byChannel = {};
		for (const id of Object.keys(feed.videos)) (byChannel[feed.videos[id].channel] = byChannel[feed.videos[id].channel] || []).push(id);
		const time = id => feed.videos[id].published || 0;
		for (const ids of Object.values(byChannel)) ids.sort((a, b) => time(b) - time(a)).forEach((id, i) => { rank[id] = i; });
		const ids = Object.keys(feed.videos).filter(id => needsDetail(feed.videos[id]));
		ids.sort((a, b) => (rank[a] >= DETAILS_FIRST) - (rank[b] >= DETAILS_FIRST) || time(b) - time(a));
		return { ids, first: ids.filter(id => rank[id] < DETAILS_FIRST).length };
	}

	async function fillDetails(feed) {
		const queue = detailQueue(feed);
		const todo = queue.ids.slice(0, DETAILS_PER_RUN);
		let failed = [];
		for (const id of todo) {
			await new Promise(ok => setTimeout(ok, REQUEST_GAP_MS));
			try {
				const d = await details(id);
				const v = feed.videos[id];
				v.detail = d;
				delete v.missed;
				failed = [];
				if (!v.published && d.published) v.published = d.published;
			} catch (e) {
				console.warn('[YTaq feed] details', id, e.message);
				feed.videos[id].missed = Date.now();
				failed.push(id);
				if (failed.length < FAILS_IN_A_ROW) continue;
				for (const x of failed) delete feed.videos[x].missed;
				return false;
			}
		}
		return queue.first > DETAILS_PER_RUN;
	}

	let running = null;
	let again = false;

	function minGap(st) {
		return st.rssDown ? RSS_DOWN_GAP_MS : MIN_GAP_MS;
	}

	async function run(only) {
		if (!only) await setState({ lastFull: Date.now() });
		const st = await state();
		const ctx = { tabs: (await YTaqSettings.get('feedShorts')) ? BASE_TABS.concat(SHORTS_TAB) : BASE_TABS, backfillAll: st.backfillAll, rssFailed: false };
		const got = await read([FEED_KEY, FOLDERS_KEY]);
		const feed = got[FEED_KEY] || emptyFeed();
		const folders = (got[FOLDERS_KEY] && got[FOLDERS_KEY].folders) || [];
		const wanted = [...new Set(folders.flatMap(f => f.channels))];

		for (const id of Object.keys(feed.channels)) {
			if (!wanted.includes(id)) delete feed.channels[id];
		}
		for (const id of Object.keys(feed.videos)) {
			if (!wanted.includes(feed.videos[id].channel)) delete feed.videos[id];
		}

		const targets = only ? wanted.filter(id => only.includes(id)) : wanted;
		for (const id of targets) {
			try {
				await refreshChannel(feed, id, ctx);
				prune(feed, id);
			} catch (e) {
				console.warn('[YTaq feed] channel', id, e.message);
			}
		}
		const patch = {};
		if (targets.length) patch.rssDown = ctx.rssFailed;
		if (!only && (await state()).backfillAll === st.backfillAll) patch.backfillAll = false;
		await setState(patch);

		await write({ [FEED_KEY]: feed });

		let more = true;
		while (more) {
			more = await fillDetails(feed);
			await write({ [FEED_KEY]: feed });
		}
	}

	function refresh(only) {
		if (running) {
			again = true;
			return running;
		}
		running = run(only).finally(() => {
			running = null;
			if (again) {
				again = false;
				refresh();
			}
		});
		return running;
	}

	const SELF = browser.runtime.getURL('');

	browser.webRequest.onBeforeSendHeaders.addListener(
		details => {
			if (!(details.originUrl || '').startsWith(SELF)) return;
			const headers = details.requestHeaders.filter(h => h.name.toLowerCase() !== 'origin');
			headers.push({ name: 'Origin', value: ORIGIN });
			return { requestHeaders: headers };
		},
		{ urls: [ORIGIN + '/youtubei/v1/*'], tabId: -1 },
		['blocking', 'requestHeaders']
	);

	chrome.runtime.onMessage.addListener((msg, sender, reply) => {
		if (!msg || msg.type !== 'ytaq-feed-refresh') return;
		state().then(st => Date.now() - st.lastFull < minGap(st) || refresh().then(() => true, () => false)).then(reply);
		return true;
	});

	YTaqStore.on(CLIENT_KEY, (v, old) => {
		if (!old[CLIENT_KEY]) refresh();
	});

	YTaqStore.on(FOLDERS_KEY, (v, old) => {
		const before = new Set(((old[FOLDERS_KEY] || {}).folders || []).flatMap(f => f.channels));
		const added = ((v[FOLDERS_KEY] || {}).folders || []).flatMap(f => f.channels).filter(id => !before.has(id));
		if (added.length) refresh(added);
	});

	async function youtubeOpen() {
		const list = await browser.tabs.query({ url: ORIGIN + '/*' });
		return list.length > 0;
	}

	async function tick() {
		const st = await state();
		if (Date.now() - st.lastFull >= minGap(st) && await youtubeOpen()) refresh();
	}

	browser.alarms.onAlarm.addListener(alarm => {
		if (alarm.name === ALARM) tick();
	});
	browser.alarms.get(ALARM).then(a => a || browser.alarms.create(ALARM, { periodInMinutes: INTERVAL_MS / 60000 }));
	browser.runtime.onStartup.addListener(tick);
	browser.runtime.onInstalled.addListener(tick);

	browser.tabs.onUpdated.addListener(async (tabId, change) => {
		if (change.status !== 'complete') return;
		const st = await state();
		if (Date.now() - st.lastFull >= Math.max(INTERVAL_MS, minGap(st))) refresh();
	}, { urls: [ORIGIN + '/*'], properties: ['status'] });
})();
