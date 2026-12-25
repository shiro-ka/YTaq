(function () {
	'use strict';

	const root = document.documentElement;
	const mark = Symbol.for('ytaq-codec');

	function blocked(type) {
		const want = root.dataset.ytaqCodec || '';
		if (want.includes('h264') && /vp0?[89]|av01/i.test(type)) return true;
		if (want.includes('30fps')) {
			const m = /framerate=(\d+)/.exec(type);
			if (m && Number(m[1]) > 30) return true;
		}
		return false;
	}

	for (const name of ['MediaSource', 'ManagedMediaSource']) {
		const target = window[name];
		if (!target || typeof target.isTypeSupported !== 'function' || target.isTypeSupported[mark]) continue;
		const original = target.isTypeSupported;
		const wrapped = function isTypeSupported(type) {
			return blocked(String(type)) ? false : original.call(this, type);
		};
		wrapped[mark] = true;
		Object.defineProperty(target, 'isTypeSupported', { value: wrapped, writable: true, configurable: true });
	}
})();
