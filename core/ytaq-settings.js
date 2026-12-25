(function () {
	'use strict';

	const TABLE = {
		theme: {
			key: 'ytaq_theme',
			value: { theme: 'trench', accent: 'aqua', primaryHue: 270, accentHue: 255 },
			upgrade: v => {
				const renamed = globalThis.YTaqThemes && YTaqThemes.renamed;
				return renamed && renamed[v.accent] ? Object.assign({}, v, { accent: renamed[v.accent] }) : v;
			}
		},
		customCss: { key: 'ytaq_custom_css', value: '' },
		musicNormalRate: { key: 'ytaq_music_normal_rate', value: true },
		perf: {
			key: 'ytaq_perf',
			value: { hoverPreview: true, lazyOffscreen: false, ambient: true, animations: false, avoid60fps: false, preferH264: false }
		},
		shortsHide: { key: 'ytaq_shorts_hide', value: { home: true, search: false, subs: false, channel: false, related: false, guide: false } },
		click: { key: 'ytaq_click', value: 'popup' },
		embedReferer: { key: 'ytaq_embed_referer', value: 'https://example.com/' },
		embedLogin: { key: 'ytaq_embed_login', value: true },
		watchHistory: { key: 'ytaq_watch_history', value: true },
		popupResume: { key: 'ytaq_popup_resume', value: true },
		antibite: { key: 'ytaq_antibite', value: { thumbnailEnabled: true, thumbnailFrame: 'hq1', shortsVertical: false } },
		popupInfo: {
			key: 'ytaq_popup_info',
			value: { avatar: true, description: true, shortsDescInline: false, date: true, like: true, save: true, subscribe: true, folder: true, views: false, likeCount: false, dislike: false, commentReplies: false, commentWrite: false }
		},
		searchGrid: { key: 'ytaq_search_grid', value: true },
		cardHeader: { key: 'ytaq_card_header', value: true },
		hideCardBadges: { key: 'ytaq_hide_card_badges', value: true },
		compactCards: { key: 'ytaq_compact_cards', value: { home: false, subs: false, channel: false, search: false } },
		watchWide: { key: 'ytaq_watch_wide', value: true },
		watchFitInfo: { key: 'ytaq_watch_fit_info', value: true },
		watchSide: { key: 'ytaq_watch_side', value: true },
		watchRelated: { key: 'ytaq_watch_related', value: false },
		watchDescBelow: { key: 'ytaq_watch_desc_below', value: true },
		watchCloseReplay: { key: 'ytaq_watch_close_replay', value: true },
		feedShorts: { key: 'ytaq_feed_shorts', value: false },
		feedAllName: { key: 'ytaq_feed_all_name', value: '' },
		mute: { key: 'ytaq_mute', value: { words: [], channels: [], commentWords: false } },
		membersOnly: { key: 'ytaq_members_only', value: { hide: true, extra: [] } },
		homeHide: { key: 'ytaq_home_hide', value: { shelves: true, playlists: false } },
		hideWatched: {
			key: 'ytaq_hide_watched',
			value: { percent: 90, places: { home: true, search: false, related: false, feed: false, subs: false, channel: false, explore: false } }
		},
		titleClean: {
			key: 'ytaq_title_clean',
			value: {
				places: { list: true, feed: true, popup: true, watch: false },
				rules: [
					{ pattern: '【(?![^】]*[#＃])[^】]*】', replace: '', on: true },
					{ pattern: '\\[(?![^\\]]*[#＃])[^\\]]*\\]', replace: '', on: true },
					{ pattern: '［(?![^］]*[#＃])[^］]*］', replace: '', on: true }
				]
			}
		},
		playbackrate: {
			key: 'ytaq_playbackrate_settings',
			value: { speedStep: 0.25, speedPresets: [1.0, 1.25, 1.5, 1.75, 2.0, 4.0] }
		}
	};

	function entry(name) {
		const e = TABLE[name];
		if (!e) throw new Error('unknown setting: ' + name);
		return e;
	}

	function copy(v) {
		return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;
	}

	function defaults(name) {
		return copy(entry(name).value);
	}

	function plain(v) {
		return !!v && typeof v === 'object' && !Array.isArray(v);
	}

	function overlay(base, stored) {
		for (const k of Object.keys(stored)) base[k] = plain(base[k]) && plain(stored[k]) ? overlay(base[k], stored[k]) : stored[k];
		return base;
	}

	function resolve(name, stored) {
		const d = defaults(name);
		if (stored === undefined || stored === null) return d;
		const v = plain(d) && plain(stored) ? overlay(d, stored) : stored;
		return entry(name).upgrade ? entry(name).upgrade(v) : v;
	}

	YTaqStore.prime(Object.values(TABLE).map(e => e.key));

	async function get(name) {
		const key = entry(name).key;
		return resolve(name, await YTaqStore.one(key));
	}

	function set(name, value) {
		return YTaqStore.set({ [entry(name).key]: value });
	}

	function merge(name, base, mine) {
		if (JSON.stringify(base) === JSON.stringify(mine)) return Promise.resolve();
		return YTaqStore.merge(entry(name).key, base, mine, name);
	}

	async function update(name, fn) {
		const base = await get(name);
		const mine = copy(base);
		const next = fn(mine);
		await merge(name, base, next === undefined ? mine : next);
	}

	async function reset(paths) {
		for (const path of paths) {
			const [name, key] = path.split('.');
			if (!key) await update(name, () => defaults(name));
			else await update(name, v => { v[key] = defaults(name)[key]; });
		}
	}

	YTaqStore.resolveWith(resolve);

	function onChange(name, cb) {
		const key = entry(name).key;
		YTaqStore.on(key, v => cb(resolve(name, v[key])));
	}

	function watch(name, cb) {
		get(name).then(cb);
		onChange(name, cb);
	}

	function rootClass(name, cls) {
		const apply = v => {
			const list = document.documentElement.classList;
			if (plain(v)) for (const k in v) list.toggle(cls + k, !!v[k]);
			else list.toggle(cls, !!v);
		};
		apply(defaults(name));
		watch(name, apply);
	}

	const NOT_EXPORTED = new Set(['ytaq_feed', 'ytaq_short_owners', 'ytaq_subs', 'ytaq_channel_handles', 'ytaq_innertube', 'ytaq_channel_lists', 'ytaq_playbackrate', 'ytaq_memberships', 'ytaq_sync_on', 'ytaq_sync_meta', 'ytaq_sync_status']);
	const NOT_SYNCED = new Set(['ytaq_custom_css']);

	function exported(key) {
		return key.startsWith('ytaq_') && !NOT_EXPORTED.has(key);
	}

	function synced(key) {
		return exported(key) && !NOT_SYNCED.has(key);
	}

	function key(name) {
		return entry(name).key;
	}

	globalThis.YTaqSettings = Object.freeze({ key, defaults, resolve, get, set, merge, update, reset, onChange, watch, rootClass, exported, synced });
})();
