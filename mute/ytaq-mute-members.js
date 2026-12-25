(function () {
	'use strict';

	const YTaq = window.YTaq;
	const M = window.YTaqMuteShared;

	const MEMBERS_ATTR = 'data-ytaq-members';
	const MEMBERS_KEY = 'ytaq_memberships';
	const MEMBERS_TTL = 6 * 60 * 60 * 1000;
	const MEMBERS_STAR = 'path[d^="M6 .5a5.5 5.5 0 100 11"]';
	let membersOpt = YTaqSettings.defaults('membersOnly');
	let joined = { ids: [], handles: [], at: 0 };
	let membersFetching = false;
	let joinedLoaded = false;

	function membersOnly(el) {
		if (el.dataset && el.dataset.members) return true;
		if (el.querySelector('.badge-style-type-members-only')) return true;
		const badge = el.querySelector('badge-shape.ytBadgeShapeCommerce');
		return !!(badge && badge.querySelector(MEMBERS_STAR));
	}

	function isMember(el) {
		const members = M.members;
		if (!members.ids.size && !members.handles.size) return false;
		if (M.channelIn(members, el.querySelectorAll(M.CHANNEL_LINKS), el.dataset && el.dataset.channel)) return true;
		const owner = M.linklessOwner(el);
		return !!owner && (members.handles.has(owner) || members.ids.has(M.handleIds['/' + owner]));
	}

	function membersPass(items, onChannelPage) {
		for (const el of items) el.toggleAttribute(MEMBERS_ATTR, M.members.hide && !onChannelPage && membersOnly(el) && !isMember(el));
	}

	function rebuildMembers() {
		const ids = new Set(joined.ids || []);
		const handles = new Set(joined.handles || []);
		for (const line of membersOpt.extra || []) {
			const s = String(line).trim();
			const id = /UC[\w-]{22}/.exec(s);
			const h = /@[^/?#\s]+/.exec(s);
			if (id) ids.add(id[0]);
			else if (h) handles.add(h[0].toLowerCase());
		}
		M.members = { hide: !!membersOpt.hide, ids, handles };
		M.hideDirty = true;
		M.schedule();
	}

	async function fetchMemberships() {
		if (!joinedLoaded || membersFetching || !membersOpt.hide || !window.YTaqInnertube) return;
		membersFetching = true;
		try {
			const cfg = await window.YTaqInnertube.waitConfig();
			const account = (cfg && cfg.account) || null;
			if ((joined.account || null) !== account) {
				joined = { ids: [], handles: [], at: 0, account };
				rebuildMembers();
			} else if (joined.at && Date.now() - joined.at < MEMBERS_TTL) return;
			const json = await window.YTaqInnertube.call('browse', { browseId: 'FEmemberships_and_purchases' });
			const ids = new Set();
			const handles = new Set();
			(function walk(n) {
				if (!n || typeof n !== 'object') return;
				if (typeof n.browseId === 'string' && /^UC[\w-]{22}$/.test(n.browseId)) {
					ids.add(n.browseId);
					const h = M.handleOf(n.canonicalBaseUrl);
					if (h) handles.add(h);
				}
				for (const k in n) walk(n[k]);
			})(json.contents);
			joined = { ids: [...ids], handles: [...handles], at: Date.now(), account };
			YTaqStore.set({ [MEMBERS_KEY]: joined });
			rebuildMembers();
		} catch {
		} finally {
			membersFetching = false;
		}
	}

	function configureMembers(v) {
		membersOpt = v;
		rebuildMembers();
		fetchMemberships();
	}

	function loadJoined() {
		return YTaq.getStorage(MEMBERS_KEY, null).then(v => {
			if (v && Array.isArray(v.ids)) joined = v;
			joinedLoaded = true;
			rebuildMembers();
			fetchMemberships();
		});
	}

	M.MEMBERS_KEY = MEMBERS_KEY;
	M.members = { hide: false, ids: new Set(), handles: new Set() };
	M.membersPass = membersPass;
	M.configureMembers = configureMembers;
	M.loadJoined = loadJoined;
})();
