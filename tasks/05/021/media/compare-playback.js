(() => {
  const candidate = document.querySelector('#agent-player');
  const reference = document.querySelector('#reference-player');
  const players = [candidate, reference];
  const play = document.querySelector('#sync-play');
  const pause = document.querySelector('#sync-pause');
  const unlink = document.querySelector('#sync-unlink');
  const soundControl = document.querySelector('#sound-control');
  const sound = document.querySelector('#sound-choice');
  const status = document.querySelector('#comparison-status');

  let state = 'solo';
  let revision = 0;
  let bufferTimer;
  let originalMute = [];
  const controlledSeeks = new WeakMap();
  const pendingSeeks = new WeakMap();

  const lead = () => sound.value === 'reference' ? reference : candidate;
  const running = () => ['buffering', 'starting', 'playing'].includes(state);

  function render(next, message) {
    state = next;
    play.textContent = state === 'paused' ? '继续一起播放' : '一起播放';
    play.disabled = running();
    pause.hidden = !running();
    unlink.hidden = soundControl.hidden = state === 'solo';
    status.textContent = message;
  }

  function applySound() {
    if (state === 'solo') return;
    candidate.muted = sound.value !== 'agent';
    reference.muted = sound.value !== 'reference';
    lead().playbackRate = 1;
  }

  function stopPlayers() {
    revision += 1;
    clearInterval(bufferTimer);
    for (const player of players) {
      player.pause();
      player.playbackRate = 1;
    }
  }

  function seek(player, time) {
    if (!Number.isFinite(player.duration)) {
      pendingSeeks.set(player, time);
      return;
    }
    const target = Math.max(0, Math.min(time, player.duration));
    if (Math.abs(player.currentTime - target) < .02) return;
    controlledSeeks.set(player, target);
    player.currentTime = target;
  }

  function hasBuffer(player, seconds) {
    if (player.seeking || player.readyState < 3) return false;
    const time = player.currentTime;
    const until = Math.min(time + seconds, player.duration - .05);
    for (let i = 0; i < player.buffered.length; i += 1) {
      if (player.buffered.start(i) <= time + .03 && player.buffered.end(i) >= until) return true;
    }
    return false;
  }

  function pausePair(message = '一起播放已暂停') {
    render('paused', message);
    stopPlayers();
  }

  function startWhenReady() {
    if (state !== 'buffering') return;
    if (players.some(player => player.error)) {
      pausePair('视频加载失败，请刷新后重试。');
      return;
    }
    if (!players.every(player => hasBuffer(player, .65))) return;
    clearInterval(bufferTimer);
    const attempt = ++revision;
    render('starting', '正在同步启动…');
    Promise.all(players.map(player => player.play())).then(() => {
      if (attempt === revision) render('playing', '同步播放中');
    }).catch(() => {
      if (attempt === revision) pausePair('同步播放未启动，点击继续重试。');
    });
  }

  function bufferAt(time) {
    render('buffering', '正在缓冲两支视频…');
    stopPlayers();
    applySound();
    for (const player of players) seek(player, time);
    bufferTimer = setInterval(startWhenReady, 160);
    startWhenReady();
  }

  function startPair() {
    const begin = state === 'solo';
    const master = begin ? players.find(player => !player.paused) || candidate : lead();
    const atEnd = players.some(player => player.ended || player.currentTime >= player.duration - .08);
    if (begin) originalMute = players.map(player => player.muted);
    bufferAt(atEnd ? 0 : master.currentTime);
  }

  function seekPair(time) {
    if (running()) bufferAt(time);
    else for (const player of players) seek(player, time);
  }

  for (const player of players) {
    player.addEventListener('loadedmetadata', () => {
      if (!pendingSeeks.has(player)) return;
      const target = pendingSeeks.get(player);
      pendingSeeks.delete(player);
      seek(player, target);
    });
    player.addEventListener('seeking', () => {
      const target = controlledSeeks.get(player);
      if (target !== undefined && Math.abs(player.currentTime - target) < .035) return;
      if (state !== 'solo') seekPair(player.currentTime);
    });
    player.addEventListener('seeked', () => controlledSeeks.delete(player));
    player.addEventListener('waiting', () => {
      if ((state === 'playing' || state === 'starting') && player.readyState < 3) bufferAt(player.currentTime);
    });
    player.addEventListener('pause', () => {
      if (state === 'playing' && player.paused && !player.ended) pausePair();
    });
    player.addEventListener('play', () => {
      if (state === 'paused' && !player.paused) bufferAt(player.currentTime);
    });
    player.addEventListener('ended', () => {
      if (state !== 'solo') pausePair('同步播放已结束');
    });
    player.addEventListener('error', () => {
      if (state !== 'solo') pausePair('视频加载失败，请刷新后重试。');
    });
    player.addEventListener('timeupdate', () => {
      if (state !== 'playing' || player !== lead()) return;
      const follower = player === candidate ? reference : candidate;
      if (follower.paused || follower.seeking || player.seeking) return;
      const drift = player.currentTime - follower.currentTime;
      if (Math.abs(drift) > .45) {
        bufferAt(Math.min(player.currentTime, follower.currentTime));
        return;
      }
      // The muted follower catches up without repeatedly discarding its buffer.
      follower.playbackRate = Math.abs(drift) < .055 ? 1 : 1 + Math.max(-.08, Math.min(.08, drift * .5));
    });
  }

  document.querySelector('.jump-grid').addEventListener('click', event => {
    const point = event.target.closest('[data-time]');
    if (!point) return;
    seekPair(Number(point.dataset.time));
    document.querySelector('.comparison-grid').scrollIntoView({block: 'center'});
  });
  play.addEventListener('click', startPair);
  pause.addEventListener('click', () => pausePair());
  unlink.addEventListener('click', () => {
    render('solo', '');
    stopPlayers();
    players.forEach((player, index) => { player.muted = originalMute[index]; });
  });
  sound.addEventListener('change', applySound);
})();
