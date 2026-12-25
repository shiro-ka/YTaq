(function () {
	'use strict';

	const YTaq = window.YTaq;
	const PLAYING = 1;

	let useLoggedInEmbed = YTaqSettings.defaults('embedLogin');
	YTaqSettings.watch('embedLogin', v => { useLoggedInEmbed = !!v; });

	function embedHost() {
		return useLoggedInEmbed ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com';
	}

	function embedUrl(videoId, start) {
		const params = new URLSearchParams({
			autoplay: '1',
			playsinline: '1',
			rel: '0',
			enablejsapi: '1',
			origin: location.origin
		});
		if (start > 0) params.set('start', String(start));
		return `${embedHost()}/embed/${videoId}?${params}`;
	}

	function create(videoId, start, hooks) {
		const iframe = document.createElement('iframe');
		iframe.className = 'ytaq-popup-iframe';
		iframe.src = embedUrl(videoId, start);
		iframe.title = '動画プレーヤー';
		iframe.allow = 'fullscreen';
		iframe.allowFullscreen = true;
		iframe.setAttribute('frameborder', '0');

		let lastTime = 0;
		let lastState = -1;
		let lastMuted = false;

		function command(func, args) {
			try {
				iframe.contentWindow.postMessage(
					JSON.stringify({ event: 'command', func, args: args || [], id: 1, channel: 'widget' }),
					embedHost()
				);
			} catch (e) {
				YTaq.warn('popup: command failed:', func, e);
			}
		}

		function video() {
			try {
				const doc = iframe.contentDocument;
				return (doc && doc.querySelector('video')) || null;
			} catch (e) {
				return null;
			}
		}

		function applyRate(rate) {
			const v = video();
			if (v) {
				v.playbackRate = rate;
				return true;
			}
			command('setPlaybackRate', [rate]);
			return false;
		}

		function playedSeconds() {
			const v = video();
			if (v && v.currentTime > 0) return v.currentTime;
			return lastTime;
		}

		function seek(seconds) {
			command('seekTo', [seconds, true]);
			command('playVideo');
		}

		function togglePlay() {
			const v = video();
			if (v) return v.paused ? v.play() : v.pause();
			command(lastState === PLAYING ? 'pauseVideo' : 'playVideo');
		}

		function seekBy(delta) {
			const v = video();
			if (v) {
				v.currentTime = Math.max(0, v.currentTime + delta);
				return;
			}
			command('seekTo', [Math.max(0, lastTime + delta), true]);
		}

		function toggleMute() {
			const v = video();
			if (v) {
				v.muted = !v.muted;
				return;
			}
			command(lastMuted ? 'unMute' : 'mute');
		}

		function handshake() {
			try {
				iframe.contentWindow.postMessage(
					JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
					embedHost()
				);
			} catch (err) {
				YTaq.warn('popup: listening handshake failed:', err);
			}
		}

		function onMessage(e) {
			if (e.source !== iframe.contentWindow) return;
			let data = e.data;
			if (typeof data === 'string') {
				try { data = JSON.parse(data); } catch (_) { return; }
			}
			if (!data) return;

			if (data.event === 'onError') return hooks.onError(Number(data.info));

			if (data.event === 'onPlaybackRateChange') return video() ? undefined : hooks.onRate(Number(data.info));

			if (data.event === 'infoDelivery' && data.info) {
				const author = data.info.videoData && data.info.videoData.author;
				if (author) hooks.onAuthor(author);
				if (typeof data.info.playbackRate === 'number' && !video()) hooks.onRate(data.info.playbackRate);
				if (typeof data.info.currentTime === 'number') lastTime = data.info.currentTime;
				if (typeof data.info.playerState === 'number') lastState = data.info.playerState;
				if (typeof data.info.muted === 'boolean') lastMuted = data.info.muted;
			}
		}

		window.addEventListener('message', onMessage);
		hooks.onClose(() => window.removeEventListener('message', onMessage));

		return { iframe, command, video, applyRate, playedSeconds, seek, togglePlay, seekBy, toggleMute, handshake };
	}

	window.YTaqPopupPlayer = { create };
})();
