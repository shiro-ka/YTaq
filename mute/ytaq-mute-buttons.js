(function () {
	'use strict';

	const YTaq = window.YTaq;
	const M = window.YTaqMuteShared;
	const { handleOf, idOf, sameChannel, isChannelMuted } = M;

	async function fill(c) {
		const out = { id: c.id || null, handle: c.handle || null, name: c.name || '' };
		if (!out.id && out.handle) out.id = M.handleIds['/' + out.handle.toLowerCase()] || null;
		if (!out.id && out.handle && window.YTaqFolders) out.id = await window.YTaqFolders.resolveChannel('/' + out.handle).catch(() => null);
		if (out.id && !out.handle) {
			const h = Object.keys(M.handleIds).find(k => M.handleIds[k] === out.id);
			if (h) out.handle = h.slice(1);
		}
		if (out.id && !out.handle && window.YTaqInnertube) {
			try {
				const json = await window.YTaqInnertube.call('browse', { browseId: out.id });
				const meta = json.metadata && json.metadata.channelMetadataRenderer;
				if (meta) {
					out.handle = handleOf(new URL(meta.vanityChannelUrl || meta.channelUrl || '', location.origin).pathname);
					out.name = out.name || meta.title || '';
				}
			} catch (e) {
				YTaq.warn('mute: browse', e.message);
			}
		}
		return out;
	}

	async function ownerOfVideo(videoId) {
		const json = await window.YTaqInnertube.call('player', { videoId });
		const d = json.videoDetails || {};
		const mf = (json.microformat && json.microformat.playerMicroformatRenderer) || {};
		return { id: d.channelId || null, handle: handleOf(new URL(mf.ownerProfileUrl || '/', location.origin).pathname), name: d.author || '' };
	}

	async function addChannel(c) {
		const entry = await fill(c);
		if (!entry.id && !entry.handle) return;
		const v = await YTaqSettings.get('mute');
		if (v.channels.some(x => sameChannel(x, entry))) return;
		const stored = {};
		if (entry.id) stored.id = entry.id;
		if (entry.handle) stored.handle = entry.handle;
		v.channels.push(stored);
		await YTaqSettings.set('mute', v);
		await YTaqChannels.remember([entry]);
	}

	async function removeChannel(c) {
		const v = await YTaqSettings.get('mute');
		v.channels = v.channels.filter(x => !sameChannel(x, c));
		await YTaqSettings.set('mute', v);
	}

	function toggleChannel(c) {
		return isChannelMuted(c) ? removeChannel(c) : addChannel(c);
	}

	window.YTaqMute = { isChannelMuted, commentMuted: M.commentDataMuted, addChannel, removeChannel, toggleChannel, ownerOfVideo };

	const MENU_ROW = 'ytaq-mute-row';
	const MENU_MARGIN = 8;
	let menuItem = null;

	function videoIdOf(item) {
		const a = item.querySelector('a[href*="/watch?v="], a[href^="/shorts/"]');
		return a && YTaq.videoId(a.getAttribute('href'));
	}

	function menuRow(videoId, item) {
		const row = document.createElement('button');
		row.type = 'button';
		row.className = MENU_ROW;
		row.setAttribute('role', 'menuitem');
		row.dataset.video = videoId;
		row.append(YTaqIcons.create('visibility_off'), document.createTextNode('このチャンネルをミュート'));
		row.addEventListener('click', async e => {
			e.stopPropagation();
			document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
			const id = item.dataset && item.dataset.channel;
			try {
				const owner = id ? { id } : await ownerOfVideo(videoId);
				await addChannel(owner);
			} catch (err) {
				YTaq.warn('mute: menu', err.message);
			}
		});
		return row;
	}

	function injectMenu(tries) {
		if (!menuItem) return;
		const sheet = [...document.querySelectorAll('yt-sheet-view-model, ytd-menu-popup-renderer')].find(m => m.getBoundingClientRect().height > 0);
		const list = sheet && (sheet.querySelector('yt-list-view-model') || sheet.querySelector('#items') || sheet);
		if (!list) {
			if (tries > 0) setTimeout(() => injectMenu(tries - 1), 50);
			return;
		}
		const videoId = videoIdOf(menuItem);
		for (const old of document.querySelectorAll('.' + MENU_ROW)) old.remove();
		if (!videoId) return;
		list.append(menuRow(videoId, menuItem));
		requestAnimationFrame(() => keepOnScreen(sheet.closest('tp-yt-iron-dropdown') || sheet));
	}

	function keepOnScreen(box) {
		const r = box.getBoundingClientRect();
		const over = r.bottom - (window.innerHeight - MENU_MARGIN);
		if (over <= 0) return;
		box.style.top = Math.max(MENU_MARGIN, r.top - over) + 'px';
	}

	document.addEventListener('click', e => {
		const button = e.target.closest && e.target.closest('button');
		if (!button) return;
		const item = button.closest(M.VIDEOS);
		if (!item || button.closest('a[href]')) return;
		menuItem = item;
		setTimeout(() => injectMenu(10), 50);
	}, true);

	function commentButton(comment) {
		const header = comment.querySelector('#header-author');
		if (!header || header.querySelector('.ytaq-mute-comment')) return;
		const b = document.createElement('button');
		b.type = 'button';
		b.className = 'ytaq-mute-comment';
		b.title = 'このチャンネルをミュート';
		b.setAttribute('aria-label', 'このチャンネルをミュート');
		b.append(YTaqIcons.create('visibility_off'));
		b.addEventListener('click', e => {
			e.preventDefault();
			e.stopPropagation();
			const author = comment.querySelector('#author-text');
			const handle = author && handleOf(author.getAttribute('href'));
			const id = author && idOf(author.getAttribute('href'));
			if (handle || id) addChannel({ handle, id, name: author.textContent.trim() });
		});
		header.append(b);
	}

	const NOTICE = 'ytaq-mute-notice';

	function channelNotice() {
		const old = document.querySelector('.' + NOTICE);
		const path = YTaq.channelPath();
		const host = path && document.querySelector('yt-flexible-actions-view-model');
		const c = path ? { handle: handleOf(path), id: idOf(path) } : null;
		if (!host || !isChannelMuted(c)) {
			if (old) old.remove();
			return;
		}
		if (old && old.parentElement === host) return;
		if (old) old.remove();
		const b = document.createElement('button');
		b.type = 'button';
		b.className = NOTICE;
		b.title = 'ミュートを解除';
		b.append(YTaqIcons.create('visibility_off'), document.createTextNode('ミュート中'));
		b.addEventListener('click', () => removeChannel(c));
		host.append(b);
	}

	M.commentButton = commentButton;
	M.channelNotice = channelNotice;
})();
