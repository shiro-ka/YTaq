(function () {
	'use strict';

	const YTaq = window.YTaq;
	const M = window.YTaqMuteShared;
	const { PENDING, VIDEOS, OUTER, COMMENTS } = M;

	const ATTR = 'data-ytaq-muted';
	const PENDING_ATTR = 'data-ytaq-mute-pending';
	const seen = new WeakMap();

	function mark(el, state) {
		el.toggleAttribute(ATTR, state === true);
		el.toggleAttribute(PENDING_ATTR, state === PENDING);
	}

	function check(el, test, target) {
		const key = M.version + '|' + el.textContent.length + '|' + (el.querySelector('a[href]') || {}).href;
		if (seen.get(el) === key) return;
		seen.set(el, key);
		mark(target || el, M.rules.any ? test(el) : false);
	}

	function outerItem(el) {
		if (el.matches('yt-lockup-view-model, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2') && el.parentElement) return el.parentElement.closest(OUTER) || el;
		return el;
	}

	function collect(roots) {
		const items = new Set();
		const comments = new Set();
		for (const n of roots) {
			if (!n.isConnected || !n.querySelectorAll) continue;
			const item = n.closest(VIDEOS);
			if (item) items.add(outerItem(item));
			const comment = n.closest(COMMENTS);
			if (comment) comments.add(comment);
			for (const el of n.querySelectorAll(VIDEOS)) items.add(outerItem(el));
			for (const el of n.querySelectorAll(COMMENTS)) comments.add(el);
		}
		return { items: [...items], comments: [...comments] };
	}

	function recheckPending() {
		const items = [...document.querySelectorAll('[' + PENDING_ATTR + ']')];
		for (const el of items) seen.delete(el);
		if (items.length) scan(items, [], true);
	}

	function scan(items, comments, active) {
		const onChannelPage = YTaq.page() === 'channel';
		if (active) {
			M.watchedPass(items);
			M.membersPass(items, onChannelPage);
		}
		const muting = M.rules.any || M.dirty;
		if (active && muting) for (const el of items) {
			if (onChannelPage && !el.classList.contains('ytaq-feed-item')) {
				mark(el, false);
				seen.delete(el);
				continue;
			}
			check(el, M.videoMuted);
		}
		for (const el of comments) {
			M.commentButton(el);
			if (!active || !muting) continue;
			const thread = el.closest('ytd-comment-thread-renderer');
			const top = thread && !el.closest('#replies') ? thread : null;
			check(el, M.commentMuted, top || el);
		}
	}

	function wanted() {
		return M.rules.any || M.dirty || M.hideOn || M.hideDirty || M.members.hide;
	}

	function judge(items) {
		if (wanted()) scan([...new Set(items.map(outerItem))], [], true);
	}

	let scheduled = false;
	let full = true;
	const roots = new Set();

	function schedule(added) {
		if (Array.isArray(added)) for (const n of added) roots.add(n);
		else full = true;
		if (scheduled) return;
		scheduled = true;
		requestAnimationFrame(() => {
			scheduled = false;
			const active = wanted();
			const all = full;
			full = false;
			const target = all
				? { items: active ? [...new Set([...document.querySelectorAll(VIDEOS)].map(outerItem))] : [], comments: [...document.querySelectorAll(COMMENTS)] }
				: collect(roots);
			roots.clear();
			scan(target.items, target.comments, active);
			M.hideDirty = false;
			M.dirty = M.rules.any;
			M.channelNotice();
		});
	}

	M.schedule = schedule;
	M.recheckPending = recheckPending;
	M.PENDING_ATTR = PENDING_ATTR;
	M.judge = judge;
	M.settled = false;

	YTaqStore.prime([M.OWNERS_KEY, M.MEMBERS_KEY, 'ytaq_channel_handles']);
	YTaqSettings.watch('mute', M.configure);
	YTaqSettings.watch('hideWatched', M.configureWatched);
	YTaqSettings.watch('membersOnly', M.configureMembers);
	Promise.all([
		...['mute', 'hideWatched', 'membersOnly'].map(name => YTaqSettings.get(name)),
		M.loadJoined(),
		M.loadOwners(),
		YTaq.getStorage('ytaq_channel_handles', {}).then(M.setHandles)
	]).then(() => { M.settled = true; });
	YTaq.onStorageChange('ytaq_channel_handles', M.setHandles);

	YTaq.ready(() => {
		YTaq.onMutation(added => schedule(added));
		YTaq.onNavigate(() => {
			M.version++;
			schedule();
		});
	});
})();
