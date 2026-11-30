const socket = io();

const $ = id => document.getElementById(id);

let roomId = null;

let applyingRemote = false;
let syncingState = false;

let currentSource = null;

/* =========================
   YOUTUBE
========================= */

let youtubePlayer = null;
let youtubeReady = false;
let youtubePending = null;
let youtubeApiLoading = false;

/* =========================
   RUTUBE
========================= */

let rutubeFrame = null;
let rutubeReady = false;
let rutubeMessageHandler = null;

let rutubeCurrentTime = 0;
let rutubeLastTime = null;
let rutubeLastTimeWall = null;

/* =========================
   VIDEO ELEMENT
========================= */

const video = $('video');
const embedPlayer = $('embedPlayer');

/* =========================
   URL КОМНАТЫ
========================= */

function roomUrl(id) {
  return `${location.origin}/room/${encodeURIComponent(id)}`;
}

/* =========================
   ВХОД В КОМНАТУ
========================= */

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

  requestRoomState();
}

/* =========================
   СОЗДАНИЕ КОМНАТЫ
========================= */

$('create').onclick = () => {
  socket.emit(
    'create-room',
    {
      name:
        $('name').value.trim() ||
        'Guest'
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

/* =========================
   ВХОД
========================= */

$('join').onclick = () => {
  const id =
    $('room')
      .value
      .trim()
      .toUpperCase();

  if (id.length < 4) {
    $('lobbyError').textContent =
      'Введи код комнаты.';
    return;
  }

  socket.emit(
    'join-room',
    {
      id,
      name:
        $('name').value.trim() ||
        'Guest'
    },
    r => {
      if (r?.error) {
        $('lobbyError').textContent =
          r.error;
        return;
      }

      $('lobbyError').textContent = '';

      enterRoom(id);
    }
  );
};

/* =========================
   КОПИРОВАНИЕ
========================= */

$('copy').onclick = async () => {
  const url = roomUrl(roomId);

  try {
    await navigator.clipboard.writeText(url);

    $('copy').textContent =
      'Скопировано';
  } catch {
    window.prompt(
      'Скопируй ссылку:',
      url
    );
  }

  setTimeout(() => {
    $('copy').textContent =
      'Копировать';
  }, 1200);
};

/* =========================
   ЗАГРУЗКА ВИДЕО
========================= */

$('load').onclick = () => {
  const url =
    $('videoUrl')
      .value
      .trim();

  if (!url) return;

  socket.emit(
    'set-video',
    { url }
  );
};

/* =========================
   ОПРЕДЕЛЕНИЕ ИСТОЧНИКА
========================= */

function detectSource(url) {
  try {
    const u =
      new URL(url);

    const host =
      u.hostname
        .toLowerCase()
        .replace(/^www\./, '');

    /* YouTube */

    if (
      host === 'youtube.com' ||
      host === 'youtu.be' ||
      host === 'youtube-nocookie.com'
    ) {
      const id =
        extractYouTubeId(u);

      if (id) {
        return {
          type: 'youtube',
          id,
          url
        };
      }
    }

    /* RUTUBE */

    if (
      host === 'rutube.ru' ||
      host === 'rutube.com'
    ) {
      const id =
        extractRutubeId(u);

      if (id) {
        return {
          type: 'rutube',
          id,
          url
        };
      }
    }

    /* MP4 / WEBM */

    const pathname =
      u.pathname.toLowerCase();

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

    /* Пробуем как обычный video */

    return {
      type: 'file',
      url
    };

  } catch {
    return null;
  }
}

/* =========================
   YOUTUBE ID
========================= */

function extractYouTubeId(url) {
  const host =
    url.hostname
      .toLowerCase()
      .replace(/^www\./, '');

  if (host === 'youtu.be') {
    return (
      url.pathname
        .split('/')
        .filter(Boolean)[0] ||
      null
    );
  }

  if (
    host === 'youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    if (
      url.pathname === '/watch'
    ) {
      return (
        url.searchParams.get('v')
      );
    }

    const parts =
      url.pathname
        .split('/')
        .filter(Boolean);

    const shortsIndex =
      parts.indexOf('shorts');

    if (shortsIndex !== -1) {
      return (
        parts[shortsIndex + 1] ||
        null
      );
    }

    const embedIndex =
      parts.indexOf('embed');

    if (embedIndex !== -1) {
      return (
        parts[embedIndex + 1] ||
        null
      );
    }
  }

  return null;
}

/* =========================
   RUTUBE ID
========================= */

function extractRutubeId(url) {
  const parts =
    url.pathname
      .split('/')
      .filter(Boolean);

  /* /video/ID */

  const videoIndex =
    parts.indexOf('video');

  if (
    videoIndex !== -1 &&
    parts[videoIndex + 1]
  ) {
    return (
      parts[videoIndex + 1]
    );
  }

  /* /play/embed/ID */

  const playIndex =
    parts.indexOf('play');

  if (
    playIndex !== -1 &&
    parts[playIndex + 1] === 'embed' &&
    parts[playIndex + 2]
  ) {
    return (
      parts[playIndex + 2]
    );
  }

  /* /embed/ID */

  const embedIndex =
    parts.indexOf('embed');

  if (
    embedIndex !== -1 &&
    parts[embedIndex + 1]
  ) {
    return (
      parts[embedIndex + 1]
    );
  }

  return null;
}

/* =========================
   СРАВНЕНИЕ ИСТОЧНИКОВ
========================= */

function isSameSource(
  oldSource,
  newSource
) {
  if (
    !oldSource ||
    !newSource
  ) {
    return false;
  }

  if (
    oldSource.type !==
    newSource.type
  ) {
    return false;
  }

  if (
    newSource.type === 'file'
  ) {
    return (
      oldSource.url ===
      newSource.url
    );
  }

  return (
    oldSource.id ===
    newSource.id
  );
}

/* =========================
   СОСТОЯНИЕ КОМНАТЫ
========================= */

socket.on(
  'state',
  state => {
    renderUsers(
      state.users || []
    );

    if (!state.videoUrl) {
      return;
    }

    const source =
      detectSource(
        state.videoUrl
      );

    if (!source) {
      showSourceError(
        'Не удалось определить источник видео.'
      );
      return;
    }

    /*
      Очень важно:
      если этот же источник уже открыт,
      НЕ пересоздаём плеер.
      Это предотвращает мерцание.
    */

    if (
      isSameSource(
        currentSource,
        source
      )
    ) {
      syncVideoToState(
        state
      );
      return;
    }

    loadSource(
      state.videoUrl,
      () => {
        syncVideoToState(
          state
        );
      }
    );
  }
);

/* =========================
   ЗАГРУЗКА ИСТОЧНИКА
========================= */

function loadSource(
  url,
  callback
) {
  const source =
    detectSource(url);

  if (!source) {
    showSourceError(
      'Не удалось определить источник видео.'
    );
    return;
  }

  currentSource =
    source;

  $('videoUrl').value =
    url;

  $('empty').style.display =
    'none';

  video.style.display =
    'none';

  embedPlayer.hidden =
    true;

  destroyPlayers();

  if (
    source.type === 'file'
  ) {
    loadFileSource(
      source.url,
      callback
    );
    return;
  }

  if (
    source.type === 'youtube'
  ) {
    loadYouTubeSource(
      source.id,
      callback
    );
    return;
  }

  if (
    source.type === 'rutube'
  ) {
    loadRutubeSource(
      source.id,
      callback
    );
  }
}

/* =========================
   MP4 / WEBM
========================= */

function loadFileSource(
  url,
  callback
) {
  video.style.display =
    'block';

  if (
    video.src !== url
  ) {
    video.src = url;

    video.load();

    video.addEventListener(
      'loadedmetadata',
      () => {
        callback?.();
      },
      {
        once: true
      }
    );
  } else {
    callback?.();
  }
}

/* =========================
   YOUTUBE API
========================= */

function loadYouTubeAPI() {
  return new Promise(
    resolve => {

      if (
        window.YT &&
        window.YT.Player
      ) {
        resolve();
        return;
      }

      const old =
        document.querySelector(
          'script[data-youtube-api]'
        );

      if (old) {
        const timer =
          setInterval(() => {
            if (
              window.YT &&
              window.YT.Player
            ) {
              clearInterval(timer);
              resolve();
            }
          }, 100);

        return;
      }

      const script =
        document.createElement(
          'script'
        );

      script.src =
        'https://www.youtube.com/iframe_api';

      script.dataset.youtubeApi =
        'true';

      document.head.appendChild(
        script
      );

      const previous =
        window.onYouTubeIframeAPIReady;

      window.onYouTubeIframeAPIReady =
        () => {
          previous?.();
          resolve();
        };
    }
  );
}

/* =========================
   YOUTUBE
========================= */

function loadYouTubeSource(
  id,
  callback
) {
  embedPlayer.hidden =
    false;

  youtubeReady =
    false;

  youtubePending = {
    id,
    callback
  };

  loadYouTubeAPI()
    .then(() => {
      createYouTubePlayer();
    });
}

function createYouTubePlayer() {
  if (
    !youtubePending
  ) {
    return;
  }

  const id =
    youtubePending.id;

  const callback =
    youtubePending.callback;

  youtubePending =
    null;

  youtubeReady =
    false;

  const container =
    document.createElement(
      'div'
    );

  container.id =
    'youtubePlayer';

  container.style.position =
    'absolute';

  container.style.inset =
    '0';

  container.style.width =
    '100%';

  container.style.height =
    '100%';

  embedPlayer.innerHTML =
    '';

  embedPlayer.appendChild(
    container
  );

  youtubePlayer =
    new YT.Player(
      'youtubePlayer',
      {
        width: '100%',
        height: '100%',
        videoId: id,

        playerVars: {
          playsinline: 1,
          controls: 1,
          rel: 0,
          enablejsapi: 1,
          origin:
            location.origin
        },

        events: {

          onReady: () => {
            youtubeReady =
              true;

            callback?.();
          },

          onStateChange:
            handleYouTubeState,

          onError:
            event => {
              if (
                event.data === 150 ||
                event.data === 101
              ) {
                showSourceError(
                  'Автор видео запретил воспроизведение на сторонних сайтах.'
                );
              }
            }
        }
      }
    );
}

/* =========================
   YOUTUBE EVENTS
========================= */

function handleYouTubeState(
  event
) {
  if (
    !youtubePlayer ||
    applyingRemote
  ) {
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
  }
}

/* =========================
   RUTUBE
========================= */

function loadRutubeSource(
  id,
  callback
) {
  embedPlayer.hidden =
    false;

  rutubeReady =
    false;

  rutubeCurrentTime =
    0;

  rutubeLastTime =
    null;

  rutubeLastTimeWall =
    null;

  rutubeFrame =
    document.createElement(
      'iframe'
    );

  rutubeFrame.id =
    'rutubePlayer';

  rutubeFrame.src =
    `https://rutube.ru/play/embed/${encodeURIComponent(id)}`;

  rutubeFrame.width =
    '100%';

  rutubeFrame.height =
    '100%';

  rutubeFrame.frameBorder =
    '0';

  rutubeFrame.allow =
    'clipboard-write; autoplay; fullscreen';

  rutubeFrame.allowFullscreen =
    true;

  embedPlayer.innerHTML =
    '';

  embedPlayer.appendChild(
    rutubeFrame
  );

  /*
    Один обработчик message
    на один RUTUBE iframe.
  */

  rutubeMessageHandler =
    event => {

      if (
        event.source !==
        rutubeFrame?.contentWindow
      ) {
        return;
      }

      if (
        typeof event.data !==
        'string'
      ) {
        return;
      }

      let data;

      try {
        data =
          JSON.parse(
            event.data
          );
      } catch {
        return;
      }

      if (
        !data ||
        !data.type
      ) {
        return;
      }

      /* =====================
         READY
      ===================== */

      if (
        data.type ===
        'player:ready'
      ) {
        rutubeReady =
          true;

        callback?.();

        return;
      }

      if (
        data.type ===
        'player:init'
      ) {
        /*
          init не заменяет ready.
          Ждём именно ready.
        */

        return;
      }

      /* =====================
         CURRENT TIME
      ===================== */

      if (
        data.type ===
        'player:currentTime'
      ) {
        const time =
          Number(
            data.data?.time
          );

        if (
          !Number.isFinite(
            time
          )
        ) {
          return;
        }

        const now =
          performance.now();

        /*
          Сохраняем последнее время.
        */

        rutubeCurrentTime =
          time;

        /*
          Определяем ручную перемотку.

          При обычном воспроизведении
          разница времени примерно
          совпадает с реальным временем.

          Если произошёл большой скачок,
          считаем это seek.
        */

        if (
          !applyingRemote &&
          !syncingState &&
          rutubeLastTime !== null &&
          rutubeLastTimeWall !== null
        ) {
          const wallDelta =
            (
              now -
              rutubeLastTimeWall
            ) / 1000;

          const expected =
            rutubeLastTime +
            Math.max(
              0,
              wallDelta
            );

          const jump =
            Math.abs(
              time -
              expected
            );

          if (
            jump > 1.5
          ) {
            socket.emit(
              'seek',
              {
                position:
                  time
              }
            );
          }
        }

        rutubeLastTime =
          time;

        rutubeLastTimeWall =
          now;

        return;
      }

      /* =====================
         PLAY / PAUSE
      ===================== */

      if (
        data.type ===
        'player:changeState'
      ) {
        if (
          applyingRemote
        ) {
          return;
        }

        const state =
          data.data?.state;

        if (
          state === 'playing'
        ) {
          socket.emit(
            'play',
            {
              position:
                rutubeCurrentTime
            }
          );
        }

        if (
          state === 'paused'
        ) {
          socket.emit(
            'pause',
            {
              position:
                rutubeCurrentTime
            }
          );
        }
      }
    };

  window.addEventListener(
    'message',
    rutubeMessageHandler
  );
}

/* =========================
   RUTUBE COMMAND
========================= */

function sendRutubeCommand(
  type,
  data = {}
) {
  if (
    !rutubeFrame ||
    !rutubeFrame.contentWindow ||
    !rutubeReady
  ) {
    return false;
  }

  rutubeFrame.contentWindow.postMessage(
    JSON.stringify({
      type,
      data
    }),
    '*'
  );

  return true;
}

/* =========================
   RUTUBE SYNC
========================= */

function syncRutubeToState(
  position,
  playing
) {
  if (
    !rutubeFrame
  ) {
    return;
  }

  /*
    Если RUTUBE ещё не готов,
    повторяем после player:ready.
  */

  if (
    !rutubeReady
  ) {
    setTimeout(() => {
      syncRutubeToState(
        position,
        playing
      );
    }, 300);

    return;
  }

  applyingRemote =
    true;

  sendRutubeCommand(
    'player:setCurrentTime',
    {
      time:
        Math.max(
          0,
          Number(position) || 0
        )
    }
  );

  if (
    playing
  ) {
    sendRutubeCommand(
      'player:play'
    );
  } else {
    sendRutubeCommand(
      'player:pause'
    );
  }

  setTimeout(() => {
    applyingRemote =
      false;
  }, 700);
}

/* =========================
   СОСТОЯНИЕ ВИДЕО
========================= */

function syncVideoToState(
  state
) {
  syncingState =
    true;

  const target =
    Math.max(
      0,
      Number(
        state.position
      ) || 0
    );

  if (
    currentSource?.type ===
    'file'
  ) {
    syncFileToState(
      target,
      state.playing
    );
  }

  if (
    currentSource?.type ===
    'youtube'
  ) {
    syncYouTubeToState(
      target,
      state.playing
    );
  }

  if (
    currentSource?.type ===
    'rutube'
  ) {
    syncRutubeToState(
      target,
      state.playing
    );
  }

  setTimeout(() => {
    syncingState =
      false;
  }, 700);
}

/* =========================
   MP4 SYNC
========================= */

function syncFileToState(
  position,
  playing
) {
  if (
    Math.abs(
      video.currentTime -
      position
    ) > 0.25
  ) {
    video.currentTime =
      position;
  }

  if (
    playing
  ) {
    video
      .play()
      .catch(() => {});
  } else {
    video.pause();
  }
}

/* =========================
   YOUTUBE SYNC
========================= */

function syncYouTubeToState(
  position,
  playing
) {
  if (
    !youtubePlayer
  ) {
    return;
  }

  if (
    !youtubeReady
  ) {
    setTimeout(() => {
      syncYouTubeToState(
        position,
        playing
      );
    }, 300);

    return;
  }

  const current =
    youtubePlayer
      .getCurrentTime();

  if (
    Math.abs(
      current -
      position
    ) > 0.35
  ) {
    youtubePlayer.seekTo(
      position,
      true
    );
  }

  if (
    playing
  ) {
    youtubePlayer.playVideo();
  } else {
    youtubePlayer.pauseVideo();
  }
}

/* =========================
   ЗАПРОС СОСТОЯНИЯ
========================= */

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

/* =========================
   SOCKET SYNC
========================= */

socket.on(
  'sync',
  s => {

    applyingRemote =
      true;

    const position =
      Math.max(
        0,
        Number(
          s.position
        ) || 0
      );

    if (
      currentSource?.type ===
      'file'
    ) {
      video.currentTime =
        position;

      if (
        s.type === 'play'
      ) {
        video
          .play()
          .catch(() => {});
      }

      if (
        s.type === 'pause'
      ) {
        video.pause();
      }
    }

    if (
      currentSource?.type ===
      'youtube'
    ) {
      if (
        youtubePlayer &&
        youtubeReady
      ) {
        youtubePlayer.seekTo(
          position,
          true
        );

        if (
          s.type === 'play'
        ) {
          youtubePlayer.playVideo();
        }

        if (
          s.type === 'pause'
        ) {
          youtubePlayer.pauseVideo();
        }
      }
    }

    if (
      currentSource?.type ===
      'rutube'
    ) {
      syncRutubeToState(
        position,
        s.type === 'play'
      );
    }

    setTimeout(() => {
      applyingRemote =
        false;
    }, 700);
  }
);

/* =========================
   MP4 EVENTS
========================= */

video.addEventListener(
  'play',
  () => {

    if (
      !applyingRemote &&
      !syncingState &&
      currentSource?.type ===
        'file'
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

video.addEventListener(
  'pause',
  () => {

    if (
      !applyingRemote &&
      !syncingState &&
      currentSource?.type ===
        'file'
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

video.addEventListener(
  'seeked',
  () => {

    if (
      !applyingRemote &&
      !syncingState &&
      currentSource?.type ===
        'file'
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

/* =========================
   УЧАСТНИКИ
========================= */

socket.on(
  'users',
  renderUsers
);

function renderUsers(
  users
) {
  $('count').textContent =
    users.length;

  $('users').innerHTML =
    users
      .map(
        name =>
          `<span>${escapeHtml(name)}</span>`
      )
      .join('');
}

/* =========================
   ОШИБКА ИСТОЧНИКА
========================= */

function showSourceError(
  text
) {
  $('empty').style.display =
    'flex';

  $('empty').innerHTML = `
    <div class="empty-icon">!</div>
    <strong>Источник не поддерживается</strong>
    <span>${escapeHtml(text)}</span>
  `;
}

/* =========================
   УНИЧТОЖЕНИЕ ПЛЕЕРОВ
========================= */

function destroyPlayers() {

  /* YouTube */

  if (
    youtubePlayer
  ) {
    try {
      youtubePlayer.destroy();
    } catch {}
  }

  youtubePlayer =
    null;

  youtubeReady =
    false;

  youtubePending =
    null;

  /* RUTUBE */

  if (
    rutubeMessageHandler
  ) {
    window.removeEventListener(
      'message',
      rutubeMessageHandler
    );
  }

  rutubeMessageHandler =
    null;

  rutubeFrame =
    null;

  rutubeReady =
    false;

  rutubeCurrentTime =
    0;

  rutubeLastTime =
    null;

  rutubeLastTimeWall =
    null;

  embedPlayer.innerHTML =
    '';
}

/* =========================
   ЧАТ
========================= */

$('chatForm').onsubmit =
  event => {

    event.preventDefault();

    const text =
      $('chatInput')
        .value
        .trim();

    if (!text) {
      return;
    }

    socket.emit(
      'chat',
      {
        text
      }
    );

    $('chatInput').value =
      '';
  };

socket.on(
  'chat',
  message => {
    addMessage(
      message.name,
      message.text
    );
  }
);

function addMessage(
  name,
  text
) {
  const element =
    document.createElement(
      'div'
    );

  element.className =
    'msg';

  element.innerHTML = `
    <b>${escapeHtml(name)}</b>
    <p>${escapeHtml(text)}</p>
  `;

  $('chat').appendChild(
    element
  );

  $('chat').scrollTop =
    $('chat').scrollHeight;
}

/* =========================
   БЕЗОПАСНЫЙ HTML
========================= */

function escapeHtml(
  value
) {
  return String(value)
    .replace(
      /[&<>'"]/g,
      char =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          "'": '&#39;',
          '"': '&quot;'
        }[char])
    );
}

/* =========================
   ОПРЕДЕЛЕНИЕ КОМНАТЫ
========================= */

const query =
  new URLSearchParams(
    location.search
  );

const oldRoom =
  query.get('room');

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

if (
  initialRoom
) {
  $('room').value =
    initialRoom;

  $('lobbyError').textContent =
    'Комната найдена. Введи имя и нажми «Войти».';
}
