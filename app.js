const socket = io();

const $ = id => document.getElementById(id);

let roomId = null;

let applyingRemote = false;
let syncingState = false;

let currentSource = null;

let youtubePlayer = null;
let youtubeReady = false;
let youtubePending = null;
let youtubeApiLoading = false;

let rutubeFrame = null;
let rutubeReady = false;

const video = $('video');

let embedPlayer = $('embedPlayer');


// =====================================================
// СОЗДАЁМ EMBED-КОНТЕЙНЕР, ЕСЛИ ЕГО НЕТ В HTML
// =====================================================

if (!embedPlayer) {
  embedPlayer = document.createElement('div');
  embedPlayer.id = 'embedPlayer';

  embedPlayer.style.width = '100%';
  embedPlayer.style.height = '100%';
  embedPlayer.style.position = 'absolute';
  embedPlayer.style.inset = '0';
  embedPlayer.style.background = '#000';

  if (video && video.parentElement) {
    const parent = video.parentElement;

    if (getComputedStyle(parent).position === 'static') {
      parent.style.position = 'relative';
    }

    parent.appendChild(embedPlayer);
  }
}

if (embedPlayer) {
  embedPlayer.hidden = true;
}


// =====================================================
// URL КОМНАТЫ
// =====================================================

function roomUrl(id) {
  return `${location.origin}/room/${encodeURIComponent(id)}`;
}


// =====================================================
// ВХОД В КОМНАТУ
// =====================================================

function enterRoom(id) {
  roomId = id;

  $('roomCode').textContent = id;
  $('lobby').hidden = true;
  $('app').hidden = false;

  history.replaceState(
    {},
    '',
    `/room/${encodeURIComponent(id)}`
  );
}


// =====================================================
// СОЗДАНИЕ КОМНАТЫ
// =====================================================

$('create').onclick = () => {
  socket.emit(
    'create-room',
    {
      name: $('name').value.trim() || 'Guest'
    },
    r => {
      if (r?.id) {
        enterRoom(r.id);

        navigator.clipboard
          ?.writeText(roomUrl(r.id))
          .catch(() => {});
      }
    }
  );
};


// =====================================================
// ВХОД
// =====================================================

$('join').onclick = () => {
  const id = $('room').value.trim().toUpperCase();

  if (id.length < 4) {
    $('lobbyError').textContent =
      'Введи код комнаты.';
    return;
  }

  socket.emit(
    'join-room',
    {
      id,
      name: $('name').value.trim() || 'Guest'
    },
    r => {
      if (r?.error) {
        $('lobbyError').textContent = r.error;
      } else {
        $('lobbyError').textContent = '';
        enterRoom(id);
      }
    }
  );
};


// =====================================================
// КОПИРОВАНИЕ
// =====================================================

$('copy').onclick = async () => {
  const url = roomUrl(roomId);

  try {
    await navigator.clipboard.writeText(url);
    $('copy').textContent = 'Скопировано';
  } catch {
    window.prompt(
      'Скопируй ссылку:',
      url
    );
  }

  setTimeout(() => {
    $('copy').textContent = 'Копировать';
  }, 1200);
};


// =====================================================
// ЗАГРУЗКА
// =====================================================

$('load').onclick = () => {
  const url = $('videoUrl').value.trim();

  if (!url) return;

  socket.emit(
    'set-video',
    { url }
  );
};


// =====================================================
// ОПРЕДЕЛЕНИЕ ИСТОЧНИКА
// =====================================================

function detectSource(url) {
  try {
    const u = new URL(url);

    const host = u.hostname
      .toLowerCase()
      .replace(/^www\./, '');

    // YouTube
    if (
      host === 'youtube.com' ||
      host === 'youtu.be' ||
      host === 'youtube-nocookie.com'
    ) {
      const id = extractYouTubeId(u);

      if (id) {
        return {
          type: 'youtube',
          id,
          url
        };
      }
    }

    // RUTUBE
    if (
      host === 'rutube.ru' ||
      host === 'rutube.com'
    ) {
      const id = extractRutubeId(u);

      if (id) {
        return {
          type: 'rutube',
          id,
          url
        };
      }
    }

    // Обычный видеофайл
    const pathname = u.pathname.toLowerCase();

    if (
      pathname.endsWith('.mp4') ||
      pathname.endsWith('.webm') ||
      pathname.endsWith('.ogg') ||
      pathname.endsWith('.m4v')
    ) {
      return {
        type: 'file',
        url
      };
    }

    // Если расширение отсутствует —
    // пробуем как обычный video
    return {
      type: 'file',
      url
    };

  } catch {
    return null;
  }
}


// =====================================================
// YOUTUBE ID
// =====================================================

function extractYouTubeId(url) {
  const host = url.hostname
    .toLowerCase()
    .replace(/^www\./, '');

  if (host === 'youtu.be') {
    return url.pathname
      .split('/')
      .filter(Boolean)[0] || null;
  }

  if (
    host === 'youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    if (url.pathname === '/watch') {
      return url.searchParams.get('v');
    }

    const parts = url.pathname
      .split('/')
      .filter(Boolean);

    const shortsIndex =
      parts.indexOf('shorts');

    if (shortsIndex !== -1) {
      return parts[shortsIndex + 1] || null;
    }

    const embedIndex =
      parts.indexOf('embed');

    if (embedIndex !== -1) {
      return parts[embedIndex + 1] || null;
    }
  }

  return null;
}


// =====================================================
// RUTUBE ID
// =====================================================

function extractRutubeId(url) {
  const parts = url.pathname
    .split('/')
    .filter(Boolean);

  const videoIndex =
    parts.indexOf('video');

  if (
    videoIndex !== -1 &&
    parts[videoIndex + 1]
  ) {
    return parts[videoIndex + 1];
  }

  const playIndex =
    parts.indexOf('play');

  if (
    playIndex !== -1 &&
    parts[playIndex + 1] === 'embed' &&
    parts[playIndex + 2]
  ) {
    return parts[playIndex + 2];
  }

  const embedIndex =
    parts.indexOf('embed');

  if (
    embedIndex !== -1 &&
    parts[embedIndex + 1]
  ) {
    return parts[embedIndex + 1];
  }

  return null;
}


// =====================================================
// СОСТОЯНИЕ КОМНАТЫ
// =====================================================

socket.on('state', s => {
  renderUsers(s.users || []);

  if (!s.videoUrl) {
    return;
  }

  loadSource(
    s.videoUrl,
    () => {
      syncVideoToState(s);
    }
  );
});


// =====================================================
// ЗАГРУЗКА ИСТОЧНИКА
// =====================================================

function loadSource(url, cb) {
  const source = detectSource(url);

  if (!source) {
    showSourceError(
      'Не удалось определить источник видео.'
    );
    return;
  }

  currentSource = source;

  $('videoUrl').value = url;

  if ($('empty')) {
    $('empty').style.display = 'none';
  }

  // Скрываем обычное видео
  if (video) {
    video.style.display = 'none';
  }

  // Скрываем embed
  if (embedPlayer) {
    embedPlayer.hidden = true;
  }

  // Уничтожаем предыдущий плеер
  destroyPlayers();

  if (source.type === 'file') {
    loadFileSource(
      source.url,
      cb
    );
    return;
  }

  if (source.type === 'youtube') {
    loadYouTubeSource(
      source.id,
      cb
    );
    return;
  }

  if (source.type === 'rutube') {
    loadRutubeSource(
      source.id,
      cb
    );
    return;
  }
}


// =====================================================
// MP4 / WEBM
// =====================================================

function loadFileSource(url, cb) {
  if (!video) return;

  video.style.display = 'block';

  if (embedPlayer) {
    embedPlayer.hidden = true;
  }

  if (video.src !== url) {
    video.src = url;
    video.load();

    video.addEventListener(
      'loadedmetadata',
      () => cb?.(),
      { once: true }
    );

  } else {
    cb?.();
  }
}


// =====================================================
// ЗАГРУЗКА YOUTUBE API
// =====================================================

function loadYouTubeAPI(callback) {

  if (
    window.YT &&
    window.YT.Player
  ) {
    callback();
    return;
  }

  if (youtubeApiLoading) {
    window.__youtubeCallbacks =
      window.__youtubeCallbacks || [];

    window.__youtubeCallbacks.push(callback);

    return;
  }

  youtubeApiLoading = true;

  window.__youtubeCallbacks =
    window.__youtubeCallbacks || [];

  window.__youtubeCallbacks.push(callback);

  const oldReady =
    window.onYouTubeIframeAPIReady;

  window.onYouTubeIframeAPIReady = () => {

    if (typeof oldReady === 'function') {
      try {
        oldReady();
      } catch {}
    }

    youtubeApiLoading = false;

    const callbacks =
      window.__youtubeCallbacks || [];

    window.__youtubeCallbacks = [];

    callbacks.forEach(fn => {
      try {
        fn();
      } catch {}
    });
  };

  const script =
    document.createElement('script');

  script.src =
    'https://www.youtube.com/iframe_api';

  script.async = true;

  script.onerror = () => {
    youtubeApiLoading = false;

    showSourceError(
      'Не удалось загрузить YouTube Player API.'
    );
  };

  document.head.appendChild(script);
}


// =====================================================
// YOUTUBE
// =====================================================

function loadYouTubeSource(id, cb) {

  if (!embedPlayer) {
    showSourceError(
      'Не найден контейнер YouTube.'
    );
    return;
  }

  embedPlayer.hidden = false;
  embedPlayer.innerHTML = '';

  youtubeReady = false;

  youtubePending = {
    id,
    callback: cb
  };

  loadYouTubeAPI(() => {
    createYouTubePlayer();
  });
}


function createYouTubePlayer() {

  if (!youtubePending) {
    return;
  }

  if (
    !window.YT ||
    !window.YT.Player
  ) {
    return;
  }

  const id =
    youtubePending.id;

  const callback =
    youtubePending.callback;

  youtubePending = null;

  youtubeReady = false;

  const playerContainer =
    document.createElement('div');

  playerContainer.id =
    'youtubePlayer';

  playerContainer.style.width = '100%';
  playerContainer.style.height = '100%';

  embedPlayer.innerHTML = '';
  embedPlayer.appendChild(playerContainer);

  youtubePlayer =
    new YT.Player(
      'youtubePlayer',
      {
        width: '100%',
        height: '100%',
        videoId: id,

        playerVars: {
          autoplay: 0,
          controls: 1,
          rel: 0,
          playsinline: 1,
          enablejsapi: 1,
          origin: location.origin
        },

        events: {

          onReady: () => {
            youtubeReady = true;

            callback?.();
          },

          onStateChange:
            handleYouTubeState,

          onError:
            event => {
              console.error(
                'YouTube error:',
                event.data
              );

              showSourceError(
                'YouTube не разрешает воспроизведение этого видео во встроенном плеере.'
              );
            }
        }
      }
    );
}


// =====================================================
// YOUTUBE СОБЫТИЯ
// =====================================================

function handleYouTubeState(event) {

  if (!youtubePlayer) {
    return;
  }

  if (applyingRemote) {
    return;
  }

  if (
    event.data ===
    YT.PlayerState.PLAYING
  ) {

    socket.emit(
      'play',
      {
        position:
          youtubePlayer.getCurrentTime()
      }
    );

    return;
  }

  if (
    event.data ===
    YT.PlayerState.PAUSED
  ) {

    socket.emit(
      'pause',
      {
        position:
          youtubePlayer.getCurrentTime()
      }
    );

    return;
  }
}


// =====================================================
// RUTUBE
// =====================================================

function loadRutubeSource(id, cb) {

  if (!embedPlayer) {
    return;
  }

  embedPlayer.hidden = false;

  rutubeReady = false;

  rutubeFrame =
    document.createElement('iframe');

  rutubeFrame.id =
    'rutubePlayer';

  rutubeFrame.src =
    `https://rutube.ru/play/embed/${encodeURIComponent(id)}`;

  rutubeFrame.width = '100%';
  rutubeFrame.height = '100%';

  rutubeFrame.frameBorder = '0';

  rutubeFrame.allow =
    'clipboard-write; autoplay; fullscreen';

  rutubeFrame.allowFullscreen = true;

  rutubeFrame.style.width = '100%';
  rutubeFrame.style.height = '100%';
  rutubeFrame.style.border = '0';

  embedPlayer.innerHTML = '';

  embedPlayer.appendChild(
    rutubeFrame
  );

  const onMessage =
    event => {

      if (
        !event.data ||
        typeof event.data !== 'string'
      ) {
        return;
      }

      let data;

      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }

      if (!data || !data.type) {
        return;
      }

      if (
        data.type === 'player:ready' ||
        data.type === 'player:init'
      ) {
        rutubeReady = true;
        cb?.();
      }

      if (applyingRemote) {
        return;
      }

      if (
        data.type ===
        'player:changeState'
      ) {

        const state =
          data.data?.state;

        if (state === 'playing') {

          requestRutubeTime(
            time => {

              socket.emit(
                'play',
                {
                  position: time
                }
              );

            }
          );
        }

        if (state === 'paused') {

          requestRutubeTime(
            time => {

              socket.emit(
                'pause',
                {
                  position: time
                }
              );

            }
          );
        }
      }
    };

  window.addEventListener(
    'message',
    onMessage
  );
}


function sendRutubeCommand(
  type,
  data = {}
) {

  if (
    !rutubeFrame ||
    !rutubeFrame.contentWindow
  ) {
    return;
  }

  rutubeFrame.contentWindow.postMessage(
    JSON.stringify({
      type,
      data
    }),
    '*'
  );
}


function requestRutubeTime(cb) {

  let done = false;

  const handler =
    event => {

      if (
        typeof event.data !== 'string'
      ) {
        return;
      }

      let data;

      try {
        data =
          JSON.parse(event.data);
      } catch {
        return;
      }

      if (
        data.type ===
        'player:currentTime'
      ) {

        if (done) {
          return;
        }

        done = true;

        window.removeEventListener(
          'message',
          handler
        );

        cb?.(
          Number(
            data.data?.time
          ) || 0
        );
      }
    };

  window.addEventListener(
    'message',
    handler
  );

  sendRutubeCommand(
    'player:getCurrentTime'
  );

  setTimeout(() => {

    if (done) {
      return;
    }

    done = true;

    window.removeEventListener(
      'message',
      handler
    );

    cb?.(0);

  }, 700);
}


// =====================================================
// СИНХРОНИЗАЦИЯ СОСТОЯНИЯ
// =====================================================

function syncVideoToState(state) {

  applyingRemote = true;
  syncingState = true;

  const target =
    Math.max(
      0,
      Number(state.position) || 0
    );

  if (
    currentSource?.type === 'file'
  ) {

    syncFileToState(
      target,
      state.playing
    );
  }

  if (
    currentSource?.type === 'youtube'
  ) {

    syncYouTubeToState(
      target,
      state.playing
    );
  }

  if (
    currentSource?.type === 'rutube'
  ) {

    syncRutubeToState(
      target,
      state.playing
    );
  }

  setTimeout(() => {

    applyingRemote = false;
    syncingState = false;

  }, 500);
}


// =====================================================
// СИНХРОНИЗАЦИЯ MP4
// =====================================================

function syncFileToState(
  position,
  playing
) {

  if (!video) {
    return;
  }

  if (
    Math.abs(
      video.currentTime -
      position
    ) > 0.25
  ) {

    video.currentTime =
      position;
  }

  if (playing) {
    video.play().catch(() => {});
  } else {
    video.pause();
  }
}


// =====================================================
// СИНХРОНИЗАЦИЯ YOUTUBE
// =====================================================

function syncYouTubeToState(
  position,
  playing
) {

  if (!youtubePlayer) {
    return;
  }

  if (!youtubeReady) {

    setTimeout(() => {

      syncYouTubeToState(
        position,
        playing
      );

    }, 500);

    return;
  }

  youtubePlayer.seekTo(
    position,
    true
  );

  if (playing) {
    youtubePlayer.playVideo();
  } else {
    youtubePlayer.pauseVideo();
  }
}


// =====================================================
// СИНХРОНИЗАЦИЯ RUTUBE
// =====================================================

function syncRutubeToState(
  position,
  playing
) {

  if (!rutubeFrame) {
    return;
  }

  sendRutubeCommand(
    'player:setCurrentTime',
    {
      time: position
    }
  );

  if (playing) {

    sendRutubeCommand(
      'player:play'
    );

  } else {

    sendRutubeCommand(
      'player:pause'
    );
  }
}


// =====================================================
// ПОВТОРНЫЙ ЗАПРОС СОСТОЯНИЯ
// =====================================================

function requestRoomState() {

  if (!roomId) {
    return;
  }

  socket.emit(
    'request-state'
  );
}


setTimeout(() => {
  requestRoomState();
}, 1000);


setInterval(() => {

  if (
    !roomId ||
    document.hidden
  ) {
    return;
  }

  requestRoomState();

}, 10000);


// =====================================================
// SOCKET SYNC
// =====================================================

socket.on('sync', s => {

  applyingRemote = true;

  const position =
    Math.max(
      0,
      Number(s.position) || 0
    );

  if (
    currentSource?.type === 'file'
  ) {

    if (video) {
      video.currentTime =
        position;

      if (s.type === 'play') {
        video.play().catch(() => {});
      }

      if (s.type === 'pause') {
        video.pause();
      }
    }
  }


  if (
    currentSource?.type === 'youtube'
  ) {

    if (youtubePlayer) {

      youtubePlayer.seekTo(
        position,
        true
      );

      if (s.type === 'play') {
        youtubePlayer.playVideo();
      }

      if (s.type === 'pause') {
        youtubePlayer.pauseVideo();
      }
    }
  }


  if (
    currentSource?.type === 'rutube'
  ) {

    sendRutubeCommand(
      'player:setCurrentTime',
      {
        time: position
      }
    );

    if (s.type === 'play') {

      sendRutubeCommand(
        'player:play'
      );
    }

    if (s.type === 'pause') {

      sendRutubeCommand(
        'player:pause'
      );
    }
  }


  setTimeout(() => {
    applyingRemote = false;
  }, 400);
});


// =====================================================
// MP4 PLAY
// =====================================================

video?.addEventListener(
  'play',
  () => {

    if (
      !applyingRemote &&
      !syncingState &&
      currentSource?.type === 'file'
    ) {

      socket.emit(
        'play',
        {
          position:
            video.currentTime
        }
      );
    }
  }
);


// =====================================================
// MP4 PAUSE
// =====================================================

video?.addEventListener(
  'pause',
  () => {

    if (
      !applyingRemote &&
      !syncingState &&
      currentSource?.type === 'file'
    ) {

      socket.emit(
        'pause',
        {
          position:
            video.currentTime
        }
      );
    }
  }
);


// =====================================================
// MP4 SEEK
// =====================================================

video?.addEventListener(
  'seeked',
  () => {

    if (
      !applyingRemote &&
      !syncingState &&
      currentSource?.type === 'file'
    ) {

      socket.emit(
        'seek',
        {
          position:
            video.currentTime
        }
      );
    }
  }
);


// =====================================================
// УЧАСТНИКИ
// =====================================================

socket.on(
  'users',
  renderUsers
);


function renderUsers(users) {

  $('count').textContent =
    users.length;

  $('users').innerHTML =
    users
      .map(
        x =>
          `<span>${escapeHtml(x)}</span>`
      )
      .join('');
}


// =====================================================
// ОШИБКА ИСТОЧНИКА
// =====================================================

function showSourceError(text) {

  if (!$('empty')) {
    return;
  }

  $('empty').style.display =
    'flex';

  $('empty').innerHTML = `
    <div class="empty-icon">!</div>
    <strong>Источник не поддерживается</strong>
    <span>${escapeHtml(text)}</span>
  `;
}


// =====================================================
// УНИЧТОЖЕНИЕ ПЛЕЕРОВ
// =====================================================

function destroyPlayers() {

  if (youtubePlayer) {

    try {
      youtubePlayer.destroy();
    } catch {}
  }

  youtubePlayer = null;
  youtubeReady = false;
  youtubePending = null;

  if (rutubeFrame) {
    try {
      rutubeFrame.remove();
    } catch {}
  }

  rutubeFrame = null;
  rutubeReady = false;

  if (embedPlayer) {
    embedPlayer.innerHTML = '';
    embedPlayer.hidden = true;
  }
}


// =====================================================
// ЧАТ
// =====================================================

$('chatForm').onsubmit =
  e => {

    e.preventDefault();

    const text =
      $('chatInput')
        .value
        .trim();

    if (text) {

      socket.emit(
        'chat',
        { text }
      );

      $('chatInput').value = '';
    }
  };


socket.on(
  'chat',
  m => {

    addMessage(
      m.name,
      m.text
    );
  }
);


function addMessage(
  name,
  text
) {

  const d =
    document.createElement('div');

  d.className = 'msg';

  d.innerHTML = `
    <b>${escapeHtml(name)}</b>
    <p>${escapeHtml(text)}</p>
  `;

  $('chat').appendChild(d);

  $('chat').scrollTop =
    $('chat').scrollHeight;
}


// =====================================================
// БЕЗОПАСНЫЙ HTML
// =====================================================

function escapeHtml(s) {

  return String(s).replace(
    /[&<>'"]/g,
    c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    }[c])
  );
}


// =====================================================
// ОПРЕДЕЛЕНИЕ КОМНАТЫ
// =====================================================

const qp =
  new URLSearchParams(
    location.search
  );

const oldRoom =
  qp.get('room');

const pathMatch =
  location.pathname.match(
    /^\/room\/([A-Za-z0-9]+)$/
  );

const pathRoom =
  pathMatch
    ? pathMatch[1].toUpperCase()
    : null;

const initialRoom =
  pathRoom ||
  (
    oldRoom
      ? oldRoom.toUpperCase()
      : ''
  );


if (initialRoom) {

  $('room').value =
    initialRoom;

  $('lobbyError').textContent =
    'Комната найдена. Введи имя и нажми «Войти».';
}
