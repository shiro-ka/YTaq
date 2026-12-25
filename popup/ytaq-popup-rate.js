(function () {
	'use strict';

	const YTaq = window.YTaq;
	const RATE_MIN = 0.25;
	const RATE_MAX = 16.0;

	function create(player, videoId) {
		let rateSettings = YTaqSettings.defaults('playbackrate');
		let channel = null;
		let currentRate = 1;
		let appliedStoredRate = false;
		let suppressSaveUntil = 0;
		let musicVideo = false;

		const box = document.createElement('div');
		box.className = 'ytaq-popup-rate';

		const rateDisplay = document.createElement('button');
		rateDisplay.className = 'ytaq-popup-rate-display';
		rateDisplay.textContent = '1.00x';
		rateDisplay.title = '再生速度（押すと、設定した速度に順に切り替わる）';

		const rateMinus = document.createElement('button');
		rateMinus.className = 'ytaq-popup-rate-btn';
		rateMinus.append(YTaqIcons.create('remove'));
		rateMinus.title = '再生速度を下げる';
		rateMinus.setAttribute('aria-label', '再生速度を下げる');

		const ratePlus = document.createElement('button');
		ratePlus.className = 'ytaq-popup-rate-btn';
		ratePlus.append(YTaqIcons.create('add'));
		ratePlus.title = '再生速度を上げる';
		ratePlus.setAttribute('aria-label', '再生速度を上げる');

		box.append(rateMinus, rateDisplay, ratePlus);

		function render() {
			rateDisplay.textContent = currentRate.toFixed(2) + 'x';
		}

		function save(rate) {
			if (!channel || musicVideo) return;
			YTaqChannels.setRate(channel.id, channel.name, rate);
		}

		function change(next) {
			const rate = Math.min(RATE_MAX, Math.max(RATE_MIN, next));
			const direct = player.applyRate(rate);
			currentRate = rate;
			render();
			save(rate);
			suppressSaveUntil = performance.now() + 1500;
			if (!direct) YTaq.log('popup: API 経由のため 2.0 に丸められる可能性あり');
		}

		function step(sign) {
			change(currentRate + sign * rateSettings.speedStep);
		}

		rateMinus.addEventListener('click', () => step(-1));
		ratePlus.addEventListener('click', () => step(1));
		rateDisplay.addEventListener('click', () => {
			const presets = rateSettings.speedPresets;
			const i = presets.findIndex(s => Math.abs(s - currentRate) < 0.01);
			change(presets[(i + 1) % presets.length]);
		});

		YTaqSettings.get('playbackrate').then(v => {
			rateSettings = v;
			rateMinus.title = `再生速度を下げる（-${rateSettings.speedStep}）`;
			ratePlus.title = `再生速度を上げる（+${rateSettings.speedStep}）`;
		});

		async function applyStoredOnce() {
			if (appliedStoredRate || !channel) return;
			appliedStoredRate = true;
			musicVideo = !!window.YTaqMusic && window.YTaqMusic.isMusic(videoId, channel.category);
			const stored = musicVideo ? 1 : await YTaqChannels.getRate(channel.id, channel.name);
			if (!stored || Math.abs(stored - currentRate) < 0.01) return;
			suppressSaveUntil = performance.now() + 1500;
			player.applyRate(stored);
			currentRate = stored;
			render();
			YTaq.log('popup: rate applied', channel.name, stored);
		}

		function sync(v) {
			if (Math.abs(v.playbackRate - currentRate) < 0.01) return;
			suppressSaveUntil = performance.now() + 1500;
			v.playbackRate = currentRate;
		}

		function onReported(rate) {
			if (!(rate > 0) || Math.abs(rate - currentRate) < 0.01) return;
			currentRate = rate;
			render();
			if (performance.now() < suppressSaveUntil) return;
			save(rate);
		}

		function onChannel(c) {
			channel = c;
			applyStoredOnce();
		}

		function attach(v) {
			v.addEventListener('ratechange', () => onReported(v.playbackRate));
			v.addEventListener('playing', () => sync(v));
			sync(v);
		}

		return { el: box, step, onChannel, onReported, attach };
	}

	window.YTaqPopupRate = { create };
})();
