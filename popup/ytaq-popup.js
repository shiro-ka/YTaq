(function () {
	'use strict';

	function thumbnailUrl(videoId) {
		return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
	}

	function watchUrl(videoId) {
		return `https://www.youtube.com/watch?v=${videoId}`;
	}

	const SEEK_SECONDS = 5;
	let historyStop = null;
	let closers = [];
	let opener = null;

	function hideVideoPopup() {
		for (const f of closers) f();
		closers = [];
		if (historyStop) {
			historyStop();
			historyStop = null;
		}
		const popup = document.querySelector('.ytaq-popup');
		if (!popup) return;
		const back = popup.contains(document.activeElement) && opener && opener.isConnected ? opener : null;
		popup.remove();
		opener = null;
		if (back) back.focus({ preventScroll: true });
	}

	function el(tag, className) {
		const e = document.createElement(tag);
		e.className = className;
		return e;
	}

	function iconButton(tag, className, icon, label) {
		const b = el(tag, className);
		b.append(YTaqIcons.create(icon));
		b.title = label;
		b.setAttribute('aria-label', label);
		return b;
	}

	function trackHistory(videoId, start, player, failed) {
		let session = null;
		let timer = null;

		function report(final) {
			if (session) session.report(player.playedSeconds(), final);
		}

		function tick() {
			if (session) return report(false);
			if (failed() || !window.YTaqHistory || player.playedSeconds() - start < window.YTaqHistory.MIN_SECONDS) return;
			if (!window.YTaqHistory.enabled) return;
			session = window.YTaqHistory.begin(videoId);
			report(false);
			clearInterval(timer);
			timer = setInterval(() => report(false), window.YTaqHistory.PING_INTERVAL_MS);
		}

		historyStop = () => {
			clearInterval(timer);
			timer = null;
			report(true);
			session = null;
		};

		return () => {
			timer = setInterval(tick, 5000);
		};
	}

	function showVideoPopup(videoId, videoTitle, isShorts = false, start = 0) {
		if (!videoId) return;
		hideVideoPopup();

		const onClose = f => closers.push(f);
		onClose(YTaq.onNavigateStart(hideVideoPopup));
		window.addEventListener('popstate', hideVideoPopup);
		onClose(() => window.removeEventListener('popstate', hideVideoPopup));
		const popup = el('div', 'ytaq-popup');
		popup.setAttribute('role', 'dialog');
		popup.setAttribute('aria-label', videoTitle || '動画');
		opener = document.activeElement;
		const content = el('div', 'ytaq-popup-content');
		if (isShorts) content.classList.add('ytaq-popup-shorts');

		const iframeContainer = el('div', 'ytaq-popup-iframe-container');
		if (isShorts) iframeContainer.classList.add('ytaq-popup-shorts');
		const channelName = el('span', 'ytaq-popup-channel');

		let failed = false;
		const player = window.YTaqPopupPlayer.create(videoId, start, {
			onError: code => showEmbedError(code),
			onRate: r => rate.onReported(r),
			onAuthor: name => { if (!channelName.textContent) channelName.textContent = name; },
			onClose,
		});
		const iframe = player.iframe;
		const rate = window.YTaqPopupRate.create(player, videoId);

		const closeBtn = iconButton('button', 'ytaq-popup-close', 'close', '閉じる');
		closeBtn.addEventListener('click', hideVideoPopup);

		const meta = el('div', 'ytaq-popup-meta');
		const title = el('div', 'ytaq-popup-title');
		const titleText = el('span', 'ytaq-popup-title-text');
		titleText.textContent = videoTitle || '';
		title.appendChild(titleText);
		const head = el('div', 'ytaq-popup-head');
		head.append(title);
		const bar = el('div', 'ytaq-popup-bar');
		const actions = el('div', 'ytaq-popup-actions');

		const openLink = iconButton('a', 'ytaq-popup-open-original', 'open_in_new', 'YouTube で開く');
		openLink.href = watchUrl(videoId);
		openLink.target = '_blank';
		openLink.rel = 'noopener';
		const openAtNow = e => {
			if (e.type === 'auxclick' && e.button !== 1) return;
			const t = Math.floor(player.playedSeconds());
			openLink.href = watchUrl(videoId) + (t > 0 ? `&t=${t}s` : '');
			player.command('pauseVideo');
		};
		openLink.addEventListener('click', openAtNow);
		openLink.addEventListener('auxclick', openAtNow);

		const channelRow = el('div', 'ytaq-popup-channel-row');
		channelRow.append(channelName);
		const tools = el('div', 'ytaq-popup-tools');
		tools.append(openLink, closeBtn);

		let comments = null;
		if (!isShorts && window.YTaqPopupComments) {
			const commentBtn = iconButton('button', 'ytaq-popup-comment-btn', 'chat', 'コメント');
			commentBtn.setAttribute('aria-expanded', 'false');
			const placeComments = () => {
				const video = content.querySelector('.ytaq-popup-iframe-container');
				if (video) content.classList.toggle('ytaq-popup-comments-over', innerWidth - 64 - video.offsetWidth < parseFloat(getComputedStyle(content).getPropertyValue('--popup-side-min')));
			};
			commentBtn.addEventListener('click', () => {
				if (!comments) {
					comments = window.YTaqPopupComments.create(videoId, { seek: player.seek, onClose });
					content.append(comments.el);
				}
				placeComments();
				const open = content.classList.toggle('ytaq-popup-with-comments');
				commentBtn.classList.toggle('ytaq-popup-comment-btn-on', open);
				commentBtn.setAttribute('aria-expanded', String(open));
				if (open) comments.start();
			});
			addEventListener('resize', placeComments);
			onClose(() => removeEventListener('resize', placeComments));
			tools.prepend(commentBtn);
		}

		actions.append(rate.el, tools);
		bar.append(channelRow, actions);
		meta.append(head, bar);
		if (window.YTaqPopupInfo) window.YTaqPopupInfo.build(videoId, {
			head,
			channelRow,
			shorts: isShorts,
			onClose,
			onChannel: c => {
				channelName.textContent = c.name;
				rate.onChannel(c);
			},
			onTitle: t => { if (!titleText.textContent) titleText.textContent = t; },
			seek: player.seek,
		});

		const skeleton = el('div', 'ytaq-popup-loading-skeleton');
		const thumb = el('img', 'ytaq-popup-thumbnail');
		thumb.src = thumbnailUrl(videoId);
		thumb.alt = '';
		skeleton.append(thumb, el('div', 'ytaq-popup-spinner'));

		let skeletonGone = false;
		function dropSkeleton() {
			if (skeletonGone) return;
			skeletonGone = true;
			skeleton.classList.add('fade-out');
			skeleton.addEventListener('transitionend', () => skeleton.remove(), { once: true });
			setTimeout(() => skeleton.remove(), 600);
		}

		function showEmbedError(code) {
			if (failed) return;
			failed = true;
			skeleton.remove();
			iframe.src = 'about:blank';
			const box = el('div', 'ytaq-popup-error');
			const msg = document.createElement('p');
			msg.textContent = `埋め込み再生に失敗しました（コード: ${code}）`;
			const btn = el('button', 'ytaq-popup-error-btn');
			btn.textContent = '新しいタブで開く';
			btn.addEventListener('click', () => {
				window.open(watchUrl(videoId), '_blank', 'noopener');
				hideVideoPopup();
			});
			box.append(msg, btn);
			iframeContainer.appendChild(box);
		}

		const startHistory = trackHistory(videoId, start, player, () => failed);

		iframe.addEventListener('load', () => {
			setTimeout(dropSkeleton, 150);
			if (failed) return;
			startHistory();
			const v = player.video();
			if (v) rate.attach(v);
			player.handshake();
		});
		setTimeout(dropSkeleton, 5000);

		iframeContainer.append(iframe, skeleton);
		content.append(iframeContainer, meta);
		popup.appendChild(content);

		popup.addEventListener('click', e => {
			if (e.target === popup) hideVideoPopup();
		});

		const KEYS = {
			k: player.togglePlay,
			' ': player.togglePlay,
			ArrowLeft: () => player.seekBy(-SEEK_SECONDS),
			ArrowRight: () => player.seekBy(SEEK_SECONDS),
			'>': () => rate.step(1),
			'<': () => rate.step(-1),
			m: player.toggleMute,
			f: () => {
				if (document.fullscreenElement) document.exitFullscreen();
				else iframe.requestFullscreen().catch(() => {});
			},
			c: () => {
				const b = content.querySelector('.ytaq-popup-comment-btn');
				if (b) b.click();
			}
		};

		const typing = t => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
		const escape = t => {
			const menus = content.querySelectorAll('.ytaq-popup-drop-menu:not([hidden])');
			if (menus.length) {
				for (const m of menus) m.hidden = true;
				return true;
			}
			if (typing(t) && content.contains(t)) {
				t.blur();
				popup.focus();
				return true;
			}
			return false;
		};

		const onKey = e => {
			if (e.key === 'Escape') {
				if (e.isComposing) return;
				if (!escape(e.target)) return hideVideoPopup();
				e.preventDefault();
				e.stopPropagation();
				return;
			}
			if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
			const t = e.target;
			if (typing(t)) return;
			const fn = KEYS[e.key] || (e.key.length === 1 ? KEYS[e.key.toLowerCase()] : null);
			if (!fn) return;
			e.preventDefault();
			e.stopPropagation();
			fn();
		};
		document.addEventListener('keydown', onKey, true);
		onClose(() => document.removeEventListener('keydown', onKey, true));

		popup.tabIndex = -1;
		const takeKeys = () => setTimeout(() => {
			if (document.activeElement === iframe) popup.focus({ preventScroll: true });
		}, 0);
		window.addEventListener('blur', takeKeys);
		onClose(() => window.removeEventListener('blur', takeKeys));

		document.body.appendChild(popup);
		popup.focus({ preventScroll: true });
	}

	window.YTaqPopup = { showVideoPopup, hideVideoPopup };
})();
