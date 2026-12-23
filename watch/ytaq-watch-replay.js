(function () {
	'use strict';

	const YTaq = window.YTaq;
	const W = window.YTaqWatchShared;

	const REPLAY_MAX_MS = 20000;
	const REPLAY_RECLICK_MS = 1000;
	const REPLAY_HIDE_CLASS = 'ytaq-replay-hide';
	let closeReplay = false;
	let replayRun = 0;
	let replayStop = null;

	function showReplayChat() {
		if (!document.documentElement.classList.contains(REPLAY_HIDE_CLASS)) return;
		document.documentElement.classList.remove(REPLAY_HIDE_CLASS);
		W.measure();
	}

	function keepReplayChat() {
		replayRun++;
		showReplayChat();
	}

	function replayFromPlayer() {
		try {
			const player = document.querySelector('#movie_player');
			const response = player && player.wrappedJSObject && player.wrappedJSObject.getPlayerResponse();
			const details = response && response.videoDetails;
			if (!details || details.videoId !== new URLSearchParams(location.search).get('v')) return null;
			return !!details.isLiveContent && !details.isLive;
		} catch {
			return null;
		}
	}

	function chatIsReplay() {
		try {
			return document.querySelector('#chat iframe#chatframe').contentWindow.location.pathname === '/live_chat_replay';
		} catch {
			return false;
		}
	}

	function closeReplayChat() {
		const current = ++replayRun;
		if (replayStop) replayStop();
		let replay = null;
		let clickedAt = -Infinity;
		let off = null;
		let retry = 0;
		const limit = setTimeout(() => finish(true), REPLAY_MAX_MS);
		function finish(show) {
			if (off) off();
			off = null;
			clearTimeout(limit);
			clearTimeout(retry);
			if (replayStop === finish) replayStop = null;
			if (show && current === replayRun) showReplayChat();
		}
		replayStop = finish;
		const step = () => {
			if (current !== replayRun) return finish(false);
			if (!closeReplay || YTaq.page() !== 'watch') return finish(true);
			if (replay === null) replay = replayFromPlayer();
			if (replay === false) return finish(true);
			if (replay) document.documentElement.classList.add(REPLAY_HIDE_CLASS);
			const page = W.flexy();
			const open = page && page.hasAttribute('fixed-panels');
			if (clickedAt > -Infinity && !open) return finish(true);
			if (open && (replay || chatIsReplay()) && performance.now() - clickedAt >= REPLAY_RECLICK_MS) {
				const button = document.querySelector('#chat #show-hide-button button');
				if (button) {
					button.click();
					clickedAt = performance.now();
					clearTimeout(retry);
					retry = setTimeout(step, REPLAY_RECLICK_MS);
				}
			}
		};
		off = W.onPageChange(step);
		step();
	}

	function configureReplay(v) {
		closeReplay = !!v;
		if (closeReplay) closeReplayChat();
		else keepReplayChat();
	}

	W.keepReplayChat = keepReplayChat;
	W.closeReplayChat = closeReplayChat;
	W.configureReplay = configureReplay;
})();
