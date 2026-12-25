(function () {
	'use strict';

	const YTaq = window.YTaq;
	const M = window.YTaqMuteShared;

	const CLASS = 'ytaq-loading';
	const BOX_CLASS = 'ytaq-loading-box';
	const SPIN_CLASS = 'ytaq-loading-spinner';
	const SPIN_WAIT_MS = 400;
	const SPIN_STEP_MS = 100;
	const SPIN_STEP_DEG = 45;
	const TICK_MS = 100;
	const QUIET_MS = 150;
	const CARDS_MAX_MS = 3000;
	const EMPTY_MAX_MS = 2500;
	const TOTAL_MAX_MS = 8000;
	const SAME_PAGE_MS = 400;
	const PAGES = /^\/($|results$|feed\/history$|playlist$)/;
	const CARDS = M.VIDEOS + ', ytd-playlist-video-renderer';
	const TITLES = '#video-title, .ytLockupMetadataViewModelTitle, .shortsLockupViewModelHostMetadataTitle, h3';
	const THUMBS = 'yt-thumbnail-view-model img, ytd-thumbnail img, .shortsLockupViewModelHostThumbnailContainer img';
	const NOTICES = 'ytd-feed-nudge-renderer, ytd-background-promo-renderer';

	const html = document.documentElement;
	let timer = 0;
	let startedAt = 0;
	let finishedAt = 0;
	let textAt = 0;
	let changedAt = -Infinity;
	let shownFor = '';
	let leaving = null;
	let looked = false;
	const watched = new Set();
	const inView = new Set();
	const HIDDEN = '[data-ytaq-muted], [data-ytaq-watched], [data-ytaq-members]';
	const io = new IntersectionObserver(entries => {
		for (const e of entries) {
			if (e.isIntersecting) inView.add(e.target);
			else inView.delete(e.target);
		}
		changedAt = performance.now();
	});

	function watch(cards) {
		for (const el of cards) {
			if (watched.has(el)) continue;
			watched.add(el);
			io.observe(el);
		}
	}

	function forget() {
		io.disconnect();
		watched.clear();
		inView.clear();
	}

	const spinners = new Map();

	function spin(host) {
		if (spinners.has(host)) return;
		const s = {};
		s.wait = setTimeout(() => {
			s.el = YTaq.el('div', SPIN_CLASS);
			host.append(s.el);
			let turn = 0;
			s.turn = setInterval(() => {
				turn = (turn + SPIN_STEP_DEG) % 360;
				s.el.style.rotate = turn + 'deg';
			}, SPIN_STEP_MS);
		}, SPIN_WAIT_MS);
		spinners.set(host, s);
	}

	function unspin(host) {
		const s = spinners.get(host);
		if (!s) return;
		spinners.delete(host);
		clearTimeout(s.wait);
		clearInterval(s.turn);
		if (s.el) s.el.remove();
	}

	function onScreen(cards) {
		const out = [];
		for (const el of cards) {
			const r = el.getBoundingClientRect();
			if (r.height && r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth) out.push(el);
		}
		return out;
	}

	function hasText(el) {
		const t = el.querySelector(TITLES);
		return !!(t || el).textContent.trim();
	}

	function hasImage(el) {
		const img = el.querySelector(THUMBS);
		return !img || (!!img.getAttribute('src') && img.complete);
	}

	function judged(cards) {
		return M.settled && !cards.some(el => el.closest('[' + M.PENDING_ATTR + ']'));
	}

	function pageCards() {
		const page = document.querySelector('ytd-page-manager > :not([hidden])');
		if (!page) return null;
		return { page, cards: [...page.querySelectorAll(CARDS)].filter(el => !el.parentElement.closest(CARDS)) };
	}

	function ready(now) {
		const found = pageCards();
		if (!found) return false;
		const { page, cards } = found;
		if (page === leaving && now - startedAt < SAME_PAGE_MS) return false;
		if (!cards.length) {
			if (page.querySelector(NOTICES)) return true;
			return !!finishedAt && now - finishedAt > EMPTY_MAX_MS;
		}
		if (!looked) {
			looked = true;
			const seen = onScreen(cards);
			if (seen.length && seen.every(hasText) && seen.every(hasImage)) {
				M.judge(seen);
				if (judged(onScreen(seen))) return true;
			}
		}
		watch(cards);
		const seen = [...inView].filter(el => el.isConnected && page.contains(el));
		if (!seen.some(hasText)) return false;
		if (!textAt) textAt = now;
		if (now - textAt > CARDS_MAX_MS) return true;
		if (now - changedAt < QUIET_MS || !seen.every(hasText)) return false;
		M.judge(seen);
		const left = seen.filter(el => !el.closest(HIDDEN));
		return left.length > 0 && left.length === seen.length && judged(left) && left.every(hasImage);
	}

	function end() {
		clearInterval(timer);
		timer = 0;
		forget();
		shownFor = location.href;
		html.classList.remove(CLASS);
		unspin(html);
	}

	function tick() {
		const now = performance.now();
		if (!PAGES.test(location.pathname) || now - startedAt > TOTAL_MAX_MS || ready(now)) end();
	}

	function begin() {
		if (timer || !PAGES.test(location.pathname) || shownFor === location.href) return;
		startedAt = performance.now();
		finishedAt = textAt = 0;
		looked = false;
		changedAt = -Infinity;
		html.classList.add(CLASS);
		spin(html);
		timer = setInterval(tick, TICK_MS);
	}

	function busy(box, on) {
		box.classList.toggle(BOX_CLASS, on);
		if (on) {
			box.setAttribute('aria-busy', 'true');
			spin(box);
		} else {
			box.removeAttribute('aria-busy');
			unspin(box);
		}
	}

	window.YTaqLoading = { busy };

	begin();
	window.addEventListener('yt-navigate-start', () => {
		const now = pageCards();
		leaving = now && now.page;
		shownFor = '';
	}, true);
	window.addEventListener('yt-navigate-finish', () => {
		begin();
		finishedAt = performance.now();
		if (timer) tick();
	}, true);
	window.addEventListener('yt-page-data-updated', () => {
		if (!finishedAt) finishedAt = performance.now();
	}, true);
})();
