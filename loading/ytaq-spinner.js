(function () {
	'use strict';

	const YTaq = window.YTaq;

	const BOX_CLASS = 'ytaq-loading-box';
	const SPIN_CLASS = 'ytaq-loading-spinner';
	const SPIN_WAIT_MS = 400;
	const SPIN_STEP_MS = 100;
	const SPIN_STEP_DEG = 45;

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

	window.YTaqSpinner = { spin, unspin, busy };
})();
