(function () {
	'use strict';

	const PENDING = 'pending';
	const TITLES = '#video-title, .ytLockupMetadataViewModelTitle, .ytaq-feed-title, h3';
	const CHANNEL_LINKS = 'a[href^="/@"], a[href^="/channel/UC"]';

	const M = window.YTaqMuteShared = {
		PENDING,
		CHANNEL_LINKS,
		VIDEOS: 'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ' +
			'ytd-reel-item-renderer, yt-lockup-view-model, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, .ytaq-feed-item',
		OUTER: 'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-reel-item-renderer',
		COMMENTS: 'ytd-comment-view-model, ytd-comment-renderer',
		rules: { words: [], ids: new Set(), handles: new Set(), commentWords: false, any: false },
		current: { words: [], channels: [], commentWords: false },
		handleIds: {},
		version: 0,
		dirty: false,
		hideDirty: false,
		handleOf,
		idOf,
		channelIn,
		channelMuted,
		videoMuted,
		commentMuted,
		commentDataMuted,
		sameChannel,
		isChannelMuted,
		configure,
		setHandles,
	};

	function normalize(s) {
		return String(s || '').normalize('NFKC').toLowerCase();
	}

	function compileWord(w) {
		const m = /^\/(.+)\/([a-z]*)$/.exec(w);
		if (m) {
			try {
				const re = new RegExp(m[1], [...new Set(m[2].replace(/[gy]/g, '') + 'i')].join(''));
				return text => re.test(text);
			} catch {
				return null;
			}
		}
		const needle = normalize(w);
		return needle ? text => normalize(text).includes(needle) : null;
	}

	function handleOf(href) {
		const m = /^\/(@[^/?#]+)/.exec(href || '');
		if (!m) return null;
		try {
			return decodeURIComponent(m[1]).toLowerCase();
		} catch {
			return m[1].toLowerCase();
		}
	}

	function idOf(href) {
		const m = /^\/channel\/(UC[\w-]{22})/.exec(href || '');
		return m ? m[1] : null;
	}

	function configure(v) {
		M.current = v;
		M.dirty = true;
		const words = (v.words || []).map(w => String(w).trim()).filter(Boolean).map(compileWord).filter(Boolean);
		const ids = new Set();
		const handles = new Set();
		for (const c of v.channels || []) {
			if (c.id) ids.add(c.id);
			if (c.handle) handles.add(c.handle.toLowerCase());
		}
		M.rules = { words, ids, handles, commentWords: !!v.commentWords, any: words.length > 0 || ids.size > 0 || handles.size > 0 };
		M.version++;
		M.schedule();
	}

	function channelIn(set, links, id) {
		if (id && set.ids.has(id)) return true;
		for (const a of links) {
			const href = a.getAttribute('href');
			const h = handleOf(href);
			if (h && (set.handles.has(h) || set.ids.has(M.handleIds['/' + h]))) return true;
			const i = idOf(href);
			if (i && set.ids.has(i)) return true;
		}
		return false;
	}

	function channelMuted(links, id) {
		return channelIn(M.rules, links, id);
	}

	function wordMuted(text) {
		if (!text) return false;
		for (const test of M.rules.words) if (test(text)) return true;
		return false;
	}

	function titleOf(el) {
		const t = el.querySelector(TITLES);
		if (!t) return '';
		const original = window.YTaqTitle ? window.YTaqTitle.originalOf(t) : t.textContent;
		return t.getAttribute('title') || original.trim();
	}

	function videoMuted(el) {
		if (wordMuted(titleOf(el))) return true;
		const id = el.dataset && el.dataset.channel;
		const rules = M.rules;
		if (rules.ids.size || rules.handles.size) {
			const owner = M.linklessOwner(el);
			if (owner === null) return PENDING;
			if (owner) return rules.handles.has(owner) || rules.ids.has(M.handleIds['/' + owner]);
		}
		return channelMuted(el.querySelectorAll(CHANNEL_LINKS), id);
	}

	function commentTextMuted(text) {
		return M.rules.commentWords && wordMuted(text);
	}

	function commentMuted(el) {
		const author = el.querySelector('#author-text');
		if (author && channelMuted([author])) return true;
		const content = el.querySelector('#content-text');
		return commentTextMuted(content && content.textContent);
	}

	function commentDataMuted(c, text) {
		const rules = M.rules;
		const handle = c.handle && c.handle.toLowerCase();
		if (c.id && rules.ids.has(c.id)) return true;
		if (handle && (rules.handles.has(handle) || rules.ids.has(M.handleIds['/' + handle]))) return true;
		return commentTextMuted(text);
	}

	function sameChannel(a, b) {
		return (a.id && b.id && a.id === b.id) || (a.handle && b.handle && a.handle.toLowerCase() === b.handle.toLowerCase());
	}

	function isChannelMuted(c) {
		return M.current.channels.some(x => sameChannel(x, c));
	}

	function setHandles(v) {
		M.handleIds = v || {};
		M.version++;
		M.schedule();
	}
})();
