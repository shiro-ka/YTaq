(function () {
	'use strict';

	const YTaq = window.YTaq;
	const Folders = window.YTaqFolders;

	const PAGE = 30;

	let native = false;
	let folders = { folders: [], channels: {} };
	let names = {};
	let feed = null;
	let resume = {};
	let resumeOn = YTaqSettings.defaults('popupResume');
	let resumeRun = 0;
	let resumeAt = 0;
	let watched = {};
	let hideWatchedFeed = false;
	const REUSE_MS = 5 * 60 * 1000;

	const root = document.createElement('div');
	root.className = 'ytaq-feed-root';
	const board = document.createElement('div');
	board.className = 'ytaq-feed-columns';

	const toggle = document.createElement('button');
	toggle.className = 'ytaq-feed-toggle';
	toggle.type = 'button';
	toggle.addEventListener('click', () => {
		native = !native;
		apply();
	});

	const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
	const dtf = new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });

	function ago(ms) {
		const s = (ms - Date.now()) / 1000;
		const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
		for (const [unit, size] of units) {
			if (Math.abs(s) >= size) return rtf.format(Math.round(s / size), unit);
		}
		return rtf.format(0, 'minute');
	}

	function duration(sec) {
		const h = Math.floor(sec / 3600);
		const m = Math.floor(sec % 3600 / 60);
		const s = String(sec % 60).padStart(2, '0');
		return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
	}

	const el = YTaq.el;

	function watchHref(id) {
		return '/watch?v=' + id + (resumeOn && resume[id] ? '&t=' + resume[id] + 's' : '');
	}

	function showResume(a) {
		const id = a.dataset.video;
		a.href = watchHref(id);
		const percent = watched[id] || 0;
		if (percent) a.dataset.watched = percent;
		else delete a.dataset.watched;
		const thumb = a.querySelector('.ytaq-feed-thumb');
		if (!thumb) return;
		let bar = thumb.querySelector('.ytaq-feed-progress');
		const seconds = Number(a.dataset.seconds);
		const at = resumeOn && resume[id] || 0;
		const width = percent || (at && seconds ? at / seconds * 100 : 0);
		if (!width) {
			if (bar) bar.remove();
			return;
		}
		if (!bar) {
			bar = el('span', 'ytaq-feed-progress');
			thumb.append(bar);
		}
		bar.style.width = Math.min(100, width) + '%';
	}

	function collectWatched(json) {
		const out = {};
		const walk = node => {
			if (Array.isArray(node)) return node.forEach(walk);
			if (!node || typeof node !== 'object') return;
			const l = node.lockupViewModel;
			if (l && l.contentId && !(l.contentId in out)) {
				const bar = find(l, n => n.thumbnailOverlayProgressBarViewModel && typeof n.thumbnailOverlayProgressBarViewModel.startPercent === 'number');
				if (bar) out[l.contentId] = bar.thumbnailOverlayProgressBarViewModel.startPercent;
			}
			for (const k in node) walk(node[k]);
		};
		walk(json);
		return out;
	}

	function collectResume(node, out) {
		if (Array.isArray(node)) {
			for (const n of node) collectResume(n, out);
			return;
		}
		if (!node || typeof node !== 'object') return;
		const w = node.watchEndpoint;
		if (w && w.videoId && w.startTimeSeconds > 0 && !(w.videoId in out)) out[w.videoId] = w.startTimeSeconds;
		for (const k in node) collectResume(node[k], out);
	}

	async function loadResume() {
		if (!(resumeOn || hideWatchedFeed) || !window.YTaqInnertube) return;
		if (Date.now() - resumeAt < REUSE_MS) return;
		const current = ++resumeRun;
		try {
			const json = await window.YTaqInnertube.call('browse', { browseId: 'FEhistory' });
			if (current !== resumeRun) return;
			const out = {};
			collectResume(json, out);
			resume = out;
			watched = collectWatched(json);
			resumeAt = Date.now();
			for (const a of root.querySelectorAll('a.ytaq-feed-item')) showResume(a);
		} catch (e) {
			YTaq.warn('feed: history', e.message);
		}
	}

	function body(v) {
		const d = v.detail || {};
		const box = el('div', 'ytaq-feed-body');
		box.append(el('span', 'ytaq-feed-title', v.title));
		const name = v.channelName || (names[v.channel] || {}).name;
		if (name) box.append(el('span', 'ytaq-feed-channel', name));

		const meta = el('span', 'ytaq-feed-meta');
		if (d.upcoming) meta.append(el('span', 'ytaq-feed-badge ytaq-feed-badge-upcoming', '配信予定'), document.createTextNode(dtf.format(d.published || v.published)));
		else if (d.liveNow) meta.append(el('span', 'ytaq-feed-badge ytaq-feed-badge-live', 'ライブ'));
		else meta.append(document.createTextNode(v.agoText || ago(v.published)));
		if (d.short) meta.append(el('span', 'ytaq-feed-badge', 'Shorts'));
		box.append(meta);
		return box;
	}

	const drawn = new WeakMap();

	function fillItem(a, v) {
		const d = v.detail || {};
		const next = body(v);
		const key = [next.innerHTML, d.seconds, !!d.upcoming, v.channel, !!d.members].join('|');
		if (drawn.get(a) === key) return;
		drawn.set(a, key);
		const set = (name, value) => {
			if (value) a.dataset[name] = value;
			else delete a.dataset[name];
		};
		set('seconds', d.seconds);
		set('channel', v.channel);
		set('members', d.members ? '1' : '');

		const thumb = a.querySelector('.ytaq-feed-thumb');
		const old = thumb.querySelector('.ytaq-feed-duration');
		if (old) old.remove();
		if (d.seconds && !d.upcoming) thumb.append(el('span', 'ytaq-feed-duration', duration(d.seconds)));
		const before = a.querySelector('.ytaq-feed-body');
		if (before) before.replaceWith(next);
		else a.append(next);
		showResume(a);
	}

	function item(id, v) {
		const a = el('a', 'ytaq-feed-item');
		a.dataset.video = id;
		const thumb = el('div', 'ytaq-feed-thumb');
		const img = el('img');
		img.src = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
		img.alt = '';
		img.loading = 'lazy';
		thumb.append(img);
		a.append(thumb);
		fillItem(a, v);
		return a;
	}

	function itemsIn(list) {
		return [...list.querySelectorAll('.ytaq-feed-item')];
	}

	function fillList(list, entries, note) {
		const old = new Map(itemsIn(list).map(a => [a.dataset.video, a]));
		if (!entries.length) {
			const p = note();
			window.YTaqSpinner.busy(list.parentElement, !p);
			if (!p) list.replaceChildren();
			else if (list.childElementCount !== 1 || list.firstElementChild.outerHTML !== p.outerHTML) list.replaceChildren(p);
			return;
		}
		const keep = new Set(entries.map(e => e.id));
		for (const child of [...list.children]) if (!keep.has(child.dataset.video)) child.remove();
		let at = list.firstElementChild;
		for (const e of entries) {
			let a = old.get(e.id);
			if (a) fillItem(a, e.v);
			else a = item(e.id, e.v);
			if (a === at) at = at.nextElementSibling;
			else list.insertBefore(a, at);
		}
		window.YTaqSpinner.busy(list.parentElement, false);
		window.YTaqMuteShared.judge(itemsIn(list));
	}

	function rename(head, label, now, saveName) {
		const input = el('input', 'ytaq-feed-rename');
		input.setAttribute('aria-label', label);
		input.value = now;
		let done = false;
		const commit = save => {
			if (done) return;
			done = true;
			input.blur();
			const name = input.value.trim();
			if (!save || name === now || !saveName(name)) render();
		};
		input.addEventListener('keydown', e => {
			if (e.isComposing) return;
			if (e.key === 'Enter') commit(true);
			if (e.key === 'Escape') commit(false);
		});
		input.addEventListener('blur', () => commit(true));
		head.querySelector('.ytaq-feed-column-name').replaceWith(input);
		input.focus();
		input.select();
	}

	function columnMenu(folder, head) {
		const wrap = el('div', 'ytaq-feed-menu');
		const toggle = el('button', 'ytaq-feed-menu-btn', '⋯');
		toggle.type = 'button';
		toggle.setAttribute('aria-label', folder ? 'フォルダの操作' : '列の操作');
		const panel = el('div', 'ytaq-feed-menu-panel');
		panel.hidden = true;

		const index = folder ? folders.folders.findIndex(f => f.id === folder.id) : -1;
		const action = (label, fn, disabled) => {
			const b = el('button', 'ytaq-feed-menu-item', label);
			b.type = 'button';
			b.disabled = !!disabled;
			b.addEventListener('click', () => {
				closeMenus();
				fn();
			});
			return b;
		};
		const del = el('button', 'ytaq-feed-menu-item', '削除');
		del.type = 'button';
		const disarm = () => {
			del.classList.remove('ytaq-feed-menu-confirm');
			del.textContent = '削除';
			document.removeEventListener('pointerdown', away, true);
			document.removeEventListener('keydown', away, true);
		};
		const away = e => {
			if (e.type === 'keydown' ? e.key === 'Escape' : !del.contains(e.target)) disarm();
		};
		del.addEventListener('click', () => {
			if (!del.classList.contains('ytaq-feed-menu-confirm')) {
				del.classList.add('ytaq-feed-menu-confirm');
				del.textContent = '本当に削除';
				document.addEventListener('pointerdown', away, true);
				document.addEventListener('keydown', away, true);
				return;
			}
			disarm();
			closeMenus();
			Folders.deleteFolder(folder.id);
		});
		if (!folder) panel.append(action('名前を変える', () => rename(head, '列の名前', allName(), name => {
			YTaqSettings.set('feedAllName', name === ALL_NAME ? '' : name);
			return true;
		})));
		else panel.append(
			action('名前を変える', () => rename(head, 'フォルダの名前', folder.name, name => name && Folders.renameFolder(folder.id, name))),
			action('左へ', () => Folders.moveFolder(folder.id, -1), index === 0),
			action('右へ', () => Folders.moveFolder(folder.id, 1), index === folders.folders.length - 1),
			del
		);

		toggle.addEventListener('click', e => {
			e.stopPropagation();
			const open = panel.hidden;
			closeMenus();
			panel.hidden = !open;
		});
		wrap.append(toggle, panel);
		YTaq.expands(toggle, panel);
		return wrap;
	}

	const ALL_ID = 'ytaq-all';
	let allVideos = null;
	let allRun = 0;
	let allAt = 0;
	let allNext = null;
	let allMoreLoading = false;
	let allFailed = false;

	function find(node, test) {
		if (!node || typeof node !== 'object') return undefined;
		if (test(node)) return node;
		for (const k in node) {
			const hit = find(node[k], test);
			if (hit !== undefined) return hit;
		}
		return undefined;
	}

	function collect(node, key, out) {
		if (Array.isArray(node)) {
			for (const n of node) collect(n, key, out);
			return out;
		}
		if (!node || typeof node !== 'object') return out;
		if (node[key]) out.push(node[key]);
		for (const k in node) if (k !== key) collect(node[k], key, out);
		return out;
	}

	function fromLockup(l) {
		if (!l.contentId || (l.contentType && l.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO')) return null;
		const meta = l.metadata && l.metadata.lockupMetadataViewModel;
		if (!meta) return null;
		const rows = find(meta, n => Array.isArray(n.metadataRows));
		const parts = rows ? rows.metadataRows.map(r => (r.metadataParts || []).map(p => p.text && p.text.content).filter(Boolean)) : [];
		const badge = find(l.contentImage, n => n.thumbnailBadgeViewModel);
		const b = badge ? badge.thumbnailBadgeViewModel : {};
		const channel = find(meta, n => typeof n.browseId === 'string' && n.browseId.startsWith('UC'));
		const last = parts.length > 1 ? parts[parts.length - 1] : [];
		const agoText = last[last.length - 1] || '';
		const when = /(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})/.exec(agoText);
		const upcoming = /UPCOMING/.test(b.badgeStyle || '') || b.text === '配信予定' || /予定/.test(agoText);
		return {
			id: l.contentId,
			v: {
				title: meta.title && meta.title.content || '',
				channel: channel ? channel.browseId : null,
				channelName: parts[0] && parts[0][0] || '',
				agoText,
				detail: {
					seconds: YTaq.clockSeconds(b.text) || 0,
					liveNow: /LIVE/.test(b.badgeStyle || ''),
					upcoming,
					members: !!find(meta, n => n.badgeViewModel && n.badgeViewModel.badgeStyle === 'BADGE_MEMBERS_ONLY'),
					published: when ? new Date(+when[1], when[2] - 1, +when[3], +when[4], +when[5]).getTime() : undefined,
					short: false
				}
			}
		};
	}

	function fromShort(sh) {
		const w = find(sh, n => n.reelWatchEndpoint);
		const id = w && w.reelWatchEndpoint.videoId;
		if (!id) return null;
		const title = find(sh, n => n.primaryText && n.primaryText.content);
		return { id, v: { title: title ? title.primaryText.content : '', channel: null, channelName: '', agoText: '', detail: { seconds: 0, short: true } } };
	}

	const AGE_UNITS = { 秒: 1e3, 分: 6e4, 時間: 36e5, 日: 864e5, 週間: 6048e5, か月: 2592e6, ヶ月: 2592e6, 年: 31536e6 };

	function timeOf(entry, now) {
		const known = feed && feed.videos[entry.id];
		if (known && known.published) return known.published;
		const d = entry.v.detail;
		if (d.upcoming) return d.published || now + 1;
		if (d.liveNow) return now + 1;
		const m = /(\d+)\s*(秒|分|時間|日|週間|か月|ヶ月|年)前/.exec(entry.v.agoText || '');
		return m ? now - Number(m[1]) * AGE_UNITS[m[2]] : null;
	}

	function newestFirst(entries) {
		let last = Infinity;
		const timed = entries.map((entry, index) => {
			if (entry.at !== undefined) last = entry.at === null ? last : entry.at;
			const at = entry.at === undefined || entry.at === null ? last : entry.at;
			return { entry, index, at };
		});
		timed.sort((a, b) => b.at - a.at || a.index - b.index);
		return timed.map(t => t.entry);
	}

	function entriesOf(json) {
		const now = Date.now();
		const entries = [...collect(json, 'lockupViewModel', []).map(fromLockup), ...collect(json, 'shortsLockupViewModel', []).map(fromShort)].filter(Boolean);
		for (const e of entries) e.at = timeOf(e, now);
		return entries;
	}

	function lastToken(json) {
		const conts = collect(json, 'continuationItemRenderer', []);
		for (let i = conts.length - 1; i >= 0; i--) {
			const hit = find(conts[i], n => n.continuationCommand && n.continuationCommand.token);
			if (hit) return hit.continuationCommand.token;
		}
		return null;
	}

	function merge(old, added) {
		const seenIds = new Set(old.map(e => e.id));
		const fresh = [];
		for (const entry of added) {
			if (seenIds.has(entry.id)) continue;
			seenIds.add(entry.id);
			fresh.push(entry);
		}
		return [...old, ...newestFirst(fresh)];
	}

	function refreshAll(json) {
		const top = merge([], entriesOf(json));
		const last = top.length && allVideos ? allVideos.findIndex(e => e.id === top[top.length - 1].id) : -1;
		const rest = last < 0 ? [] : allVideos.slice(last + 1);
		allVideos = merge(top, rest);
		if (!rest.length) allNext = lastToken(json);
	}

	async function loadAll() {
		if (!window.YTaqInnertube) return;
		if (allVideos && Date.now() - allAt < REUSE_MS) return;
		const current = ++allRun;
		try {
			const json = await window.YTaqInnertube.call('browse', { browseId: 'FEsubscriptions' });
			if (current !== allRun) return;
			refreshAll(json);
			allAt = Date.now();
			allFailed = false;
			render();
		} catch (e) {
			YTaq.warn('feed: subscriptions', e.message);
			if (current !== allRun) return;
			allFailed = true;
			render();
		}
	}

	async function loadMoreAll() {
		if (!allNext || allMoreLoading || !window.YTaqInnertube) return;
		allMoreLoading = true;
		const run = allRun;
		try {
			const json = await window.YTaqInnertube.call('browse', { continuation: allNext });
			if (run !== allRun) return;
			allVideos = merge(allVideos || [], entriesOf(json));
			allNext = lastToken(json);
			render();
		} catch (e) {
			YTaq.warn('feed: subscriptions more', e.message);
		} finally {
			allMoreLoading = false;
		}
	}

	function failedNote(retry) {
		const p = el('p', 'ytaq-feed-empty', '読み込めませんでした');
		const b = el('button', 'ytaq-feed-retry', 'もう一度');
		b.type = 'button';
		b.addEventListener('click', retry);
		p.append(b);
		return p;
	}

	function empty(text) {
		return el('p', 'ytaq-feed-empty', text);
	}

	function folderEmpty(folder) {
		if (!folder.channels.length) return empty('チャンネルがまだ入っていません');
		if (!feed || folder.channels.some(id => !feed.channels[id])) return null;
		const ids = new Set(folder.channels);
		const own = Object.values(feed.videos).filter(v => ids.has(v.channel));
		if (own.some(v => !v.detail && !v.missed)) return null;
		if (own.some(v => v.missed)) return empty('動画を読み込めませんでした');
		if (own.length) return empty('Shorts のほかに動画はありません');
		if (folder.channels.every(id => feed.channels[id].failed)) return empty('動画を読み込めませんでした');
		return empty('動画はありません');
	}

	function allEmpty() {
		if (allVideos) return empty(allVideos.length ? 'Shorts のほかに動画はありません' : '動画はありません');
		if (!allFailed) return null;
		return failedNote(() => {
			allFailed = false;
			render();
			loadAll();
		});
	}

	const columns = new Map();

	function newColumn(id) {
		const col = el('section', 'ytaq-feed-column');
		col.dataset.folder = id;
		const list = el('div', 'ytaq-feed-list');
		col.append(el('header', 'ytaq-feed-column-head'), list);
		const c = { col, list, more: null };
		list.addEventListener('scroll', () => {
			if (c.more && list.scrollTop + list.clientHeight >= list.scrollHeight - 400) c.more();
		});
		return c;
	}

	function fillHead(c, name, count, folder) {
		const head = c.col.querySelector('.ytaq-feed-column-head');
		const key = JSON.stringify([name, folder && folder.id, folder && folders.folders.indexOf(folder), folders.folders.length]);
		if (c.head !== key || !head.querySelector('.ytaq-feed-column-name')) {
			c.head = key;
			head.replaceChildren(el('span', 'ytaq-feed-column-name', name), el('span', 'ytaq-feed-column-count'), columnMenu(folder, head));
		}
		const out = head.querySelector('.ytaq-feed-column-count');
		if (out.textContent !== count) out.textContent = count;
	}

	function fillAll(c) {
		const videos = (allVideos || []).filter(e => visible(e.v));
		fillHead(c, allName(), allVideos ? videos.length + ' 本' : '', null);
		c.more = loadMoreAll;
		fillList(c.list, videos, allEmpty);
	}

	function fillFolder(c, folder) {
		fillHead(c, folder.name, folder.channels.length + ' ch', folder);
		if (!feed && itemsIn(c.list).length) return;
		const ids = new Set(folder.channels);
		const videos = feed ? Object.keys(feed.videos)
			.filter(id => ids.has(feed.videos[id].channel) && feed.videos[id].published && visible(feed.videos[id]))
			.sort((a, b) => feed.videos[b].published - feed.videos[a].published)
			.map(id => ({ id, v: feed.videos[id] })) : [];
		if (!shown[folder.id]) shown[folder.id] = PAGE;
		const fill = () => fillList(c.list, videos.slice(0, shown[folder.id]), () => folderEmpty(folder));
		c.more = () => {
			if (shown[folder.id] >= videos.length) return;
			shown[folder.id] += PAGE;
			fill();
		};
		fill();
	}

	let pending = false;
	let stale = true;
	let withShorts = YTaqSettings.defaults('feedShorts');
	const ALL_NAME = '新着';
	let allNameSet = YTaqSettings.defaults('feedAllName');

	function allName() {
		return allNameSet || ALL_NAME;
	}

	function visible(v) {
		if (withShorts) return true;
		return !!v.detail && !v.detail.short;
	}
	const shown = {};

	function editing() {
		const a = document.activeElement;
		if (a && a.classList && a.classList.contains('ytaq-feed-rename') && root.contains(a)) return true;
		return [...root.querySelectorAll('.ytaq-feed-menu-panel')].some(p => !p.hidden);
	}

	function closeMenus() {
		for (const p of root.querySelectorAll('.ytaq-feed-menu-panel')) p.hidden = true;
		if (pending) setTimeout(render, 0);
	}

	function render() {
		if (!root.isConnected) {
			stale = true;
			return;
		}
		stale = false;
		if (editing()) {
			pending = true;
			return;
		}
		pending = false;
		if (!board.isConnected) root.replaceChildren(board);
		const order = [ALL_ID, ...folders.folders.map(f => f.id)];
		for (const [id, c] of columns) if (!order.includes(id)) {
			c.col.remove();
			columns.delete(id);
		}
		let at = board.firstElementChild;
		for (const id of order) {
			if (!columns.has(id)) columns.set(id, newColumn(id));
			const { col, list } = columns.get(id);
			if (col === at) {
				at = at.nextElementSibling;
				continue;
			}
			const y = list.scrollTop;
			board.insertBefore(col, at);
			list.scrollTop = y;
		}
		fillAll(columns.get(ALL_ID));
		for (const f of folders.folders) fillFolder(columns.get(f.id), f);
	}

	root.addEventListener('focusout', () => {
		if (pending) setTimeout(render, 0);
	});

	document.addEventListener('click', e => {
		if (e.target.closest && e.target.closest('.ytaq-feed-menu')) return;
		closeMenus();
	});

	function onPage() {
		return YTaq.page() === 'subs';
	}

	function apply() {
		const on = onPage();
		readFeed(on);
		const manager = document.querySelector('ytd-page-manager');
		document.documentElement.classList.toggle('ytaq-feed-on', on && !native);
		if (!on) {
			root.remove();
			toggle.remove();
			native = false;
			return;
		}
		if (manager && root.parentElement !== manager) manager.appendChild(root);
		if (stale) render();
		if (toggle.parentElement !== document.body) document.body.appendChild(toggle);
		toggle.textContent = native ? 'タイムラインに戻る' : '登録チャンネルを見る';
		if (!native) {
			chrome.runtime.sendMessage({ type: 'ytaq-feed-refresh' });
			loadResume();
			loadAll();
		}
	}

	YTaqSettings.watch('hideWatched', v => {
		hideWatchedFeed = !!(v.places && v.places.feed);
		if (hideWatchedFeed && onPage() && !native) loadResume();
	});

	YTaqSettings.watch('popupResume', v => {
		resumeOn = !!v;
		if (resumeOn && onPage() && !native) loadResume();
		for (const a of root.querySelectorAll('a.ytaq-feed-item')) showResume(a);
	});

	YTaqSettings.watch('feedAllName', v => {
		allNameSet = typeof v === 'string' ? v.trim() : '';
		render();
	});

	YTaqSettings.watch('feedShorts', v => {
		withShorts = !!v;
		render();
	});

	Folders.watch(next => {
		folders = next;
		render();
	});

	YTaqChannels.watchNames(next => {
		names = next;
		render();
	});

	let feedOff = null;

	function readFeed(on) {
		if (!on) {
			if (feedOff) feedOff();
			feedOff = null;
			feed = null;
			return;
		}
		if (feedOff) return;
		feedOff = YTaq.onStorageChange('ytaq_feed', v => {
			feed = v;
			render();
		});
		YTaq.getStorage('ytaq_feed', null).then(v => {
			if (!feedOff) return;
			feed = v;
			render();
		});
	}

	YTaq.ready(() => {
		for (const left of document.querySelectorAll('.ytaq-feed-root, .ytaq-feed-toggle')) left.remove();
		apply();
		YTaq.onNavigate(apply);
		YTaq.onMutation(() => {
			if (onPage() && !root.isConnected) apply();
		});
	});
})();
