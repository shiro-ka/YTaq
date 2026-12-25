(function () {
	'use strict';

	const W = window.YTaqWatchShared;
	const { DESC_CLASS } = W;
	const DESC_GAP = 4;

	for (const old of document.querySelectorAll('.ytaq-watch-desc-btn, .ytaq-watch-chat-btn')) old.remove();

	const descButton = document.createElement('button');
	descButton.type = 'button';
	descButton.className = 'ytaq-watch-desc-btn';
	descButton.title = '概要';
	descButton.setAttribute('aria-label', '概要');
	descButton.append(YTaqIcons.create('notes'));
	descButton.setAttribute('aria-expanded', 'false');
	new MutationObserver(() => descButton.setAttribute('aria-expanded', String(document.documentElement.classList.contains(DESC_CLASS))))
		.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
	descButton.addEventListener('click', () => {
		const open = document.documentElement.classList.toggle(DESC_CLASS);
		if (!open) return;
		placeDesc();
		expandDesc();
	});

	function expandDesc() {
		const expander = document.querySelector('ytd-watch-metadata #description-inline-expander');
		if (expander && !expander.hasAttribute('is-expanded')) expander.querySelector('#expand')?.click();
	}

	function placeDesc() {
		if (!document.documentElement.classList.contains(DESC_CLASS)) return;
		const row = document.querySelector('ytd-watch-metadata #bottom-row');
		if (!row) return;
		const button = descButton.getBoundingClientRect();
		const parent = row.offsetParent;
		const box = parent ? parent.getBoundingClientRect() : null;
		const right = box ? box.right - parent.clientLeft : document.documentElement.clientWidth;
		const bottom = box ? box.bottom - parent.clientTop : document.documentElement.clientHeight;
		const style = document.documentElement.style;
		style.setProperty('--watch-desc-right', (right - button.right) + 'px');
		style.setProperty('--watch-desc-bottom', (bottom - button.top + DESC_GAP) + 'px');
		style.setProperty('--watch-desc-room', (button.right - DESC_GAP) + 'px');
	}

	const chatButton = document.createElement('button');
	chatButton.type = 'button';
	chatButton.className = 'ytaq-watch-chat-btn';
	chatButton.title = 'チャットのリプレイ';
	chatButton.setAttribute('aria-label', 'チャットのリプレイ');
	chatButton.append(YTaqIcons.create('chat'));
	chatButton.addEventListener('click', () => {
		W.keepReplayChat();
		const page = W.flexy();
		const selector = page && page.hasAttribute('fixed-panels') ? '#chat #show-hide-button button' : 'ytd-watch-metadata #teaser-carousel button';
		document.querySelector(selector)?.click();
	});

	function placeDescButton() {
		const page = W.flexy();
		chatButton.setAttribute('aria-expanded', String(!!page && page.hasAttribute('live-chat-present-and-expanded')));
		const actions = document.querySelector('ytd-watch-metadata #actions');
		if (actions && descButton.parentElement !== actions) actions.prepend(descButton, chatButton);
	}

	document.addEventListener('pointerdown', e => {
		if (!document.documentElement.classList.contains(DESC_CLASS) || !e.target.closest) return;
		if (e.target.closest('.ytaq-watch-desc-btn, ytd-watch-metadata #bottom-row')) return;
		document.documentElement.classList.remove(DESC_CLASS);
	}, true);

	W.expandDesc = expandDesc;
	W.placeDesc = placeDesc;
	W.placeDescButton = placeDescButton;
})();
