(function () {
	'use strict';

	YTaqSettings.watch('perf', v => {
		const want = [v.preferH264 && 'h264', v.avoid60fps && '30fps'].filter(Boolean).join(' ');
		if (want) document.documentElement.dataset.ytaqCodec = want;
		else delete document.documentElement.dataset.ytaqCodec;
	});
})();
