const socket = io();

const $ = id => document.getElementById(id);

let roomId = null;

let currentSource = null;

let applyingRemote = false;
let syncingState = false;

let youtubePlayer = null;
let youtubeReady = false;
let youtubePending = null;
let youtubeApiLoading = false;
let youtubeCallbacks = [];

let rutubeFrame = null;
let rutubeReady = false;
let rutubeMessageHandler = null;

const video = $('video');

let embedPlayer = $('embedPlayer');


// =====================================================
// EMBED CONTAINER
// =====================================================

if (!embedPlayer) {
  embedPlayer = document.createElement('div');

  embedPlayer.id = 'embedPlayer';

  embedPlayer.style.width = '100%';
  embedPlayer.style.height = '100%';
  embedPlayer.style.position = 'absolute';
  embedPlayer.style.inset = '0';
  embedPlayer.style.background = '#000';
  embedPlayer.style.display = 'none';

  if (video && video.parentElement) {
    const parent = video.parentElement;

    if (getComputedStyle(parent).position === 'static') {
      parent.style.position = 'relative';
    }

    parent.appendChild(embedPlayer);
  }
}


// =====================================================
// ROOM URL
// =====================================================

function roomUrl(id) {
  return `${location.origin}/room/${encodeURIComponent(id)}`;
}


// =====================================================
// ENTER ROOM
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

  requestRoomState();
}


// =====================================================
// CREATE ROOM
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
// JOIN ROOM
// =====================================================

$('join').onclick = () => {
  const id =
    $('room').value.trim().toUpperCase();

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
        $('lobbyError').textContent =
          r.error;
      } else {
        $('lobbyError').textContent = '';
        enterRoom(id);
      }
    }
  );
};


// =====================================================
// COPY ROOM
// =====================================================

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


// =====================================================
// LOAD VIDEO
// =====================================================

$('load').onclick = () => {
  const url =
    $('videoUrl').value.trim();

  if (!url) {
    return;
  }

  socket.emit(
    'set-video',
    { url }
  );
};


// =====================================================
// DETECT SOURCE
// =====================================================

function detectSource(url) {
  try {
    const u = new URL(url);

    const host =
      u.hostname
        .toLowerCase()
        .replace(/^www\./, '');

    // -----------------------------
    // YOUTUBE
    // -----------------------------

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


    // -----------------------------
    // RUTUBE
    // -----------------------------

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


    // -----------------------------
    // VIDEO FILE
    // -----------------------------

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


    // Fallback:
    // пытаемся загрузить как video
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

  const host =
    url.hostname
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


    const parts =
      url.pathname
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

  const parts =
    url.pathname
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
// ROOM STATE
// =====================================================

socket.on('state', state => {

  renderUsers(
    state.users || []
  );

  if (!state.videoUrl) {
    return;
  }


  const source =
    detectSource(state.videoUrl);

  if (!source) {
    showSourceError(
      'Не удалось определить источник видео.'
    );
    return;
  }


  // ===================================================
  // ГЛАВНОЕ ИСПРАВЛЕНИЕ:
  // ЕСЛИ ИСТОЧНИК УЖЕ ОТКРЫТ —
  // НЕ СОЗДАЁМ ПЛЕЕР ЗАНОВО
  // ===================================================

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
});


// =====================================================
// COMPARE SOURCES
// =====================================================

function isSameSource(
  oldSource,
  newSource
) {

  if (!oldSource || !newSource) {
    return false;
  }


  if (
    oldSource.type !==
    newSource.type
  ) {
    return false;
  }


  if (newSource.type === 'file') {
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


// =====================================================
// LOAD SOURCE
// =====================================================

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


  if ($('empty')) {
    $('empty').style.display =
      'none';
  }


  destroyPlayers();


  if (video) {
    video.style.display =
      'none';
  }


  if (embedPlayer) {
    embedPlayer.style.display =
      'none';

    embedPlayer.hidden =
      true;
  }


  // -----------------------------
  // FILE
  // -----------------------------

  if (source.type === 'file') {

    loadFileSource(
      source.url,
      callback
    );

    return;
  }


  // -----------------------------
  // YOUTUBE
  // -----------------------------

  if (source.type === 'youtube') {

    loadYouTubeSource(
      source.id,
      callback
    );

    return;
  }


  // -----------------------------
  // RUTUBE
  // -----------------------------

  if (source.type === 'rutube') {

    loadRutubeSource(
      source.id,
      callback
    );

    return;
  }
}


// =====================================================
// FILE PLAYER
// =====================================================

function loadFileSource(
  url,
  callback
) {

  if (!video) {
    return;
  }


  video.style.display =
    'block';


  if (embedPlayer) {
    embedPlayer.style.display =
      'none';

    embedPlayer.hidden =
      true;
  }


  if (video.src !== url) {

    video.src =
      url;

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


// =====================================================
// LOAD YOUTUBE API
// =====================================================

function loadYouTubeAPI(
  callback
) {

  if (
    window.YT &&
    window.YT.Player
  ) {

    callback();

    return;
  }


  youtubeCallbacks.push(
    callback
  );


  if (youtubeApiLoading) {
    return;
  }


  youtubeApiLoading =
    true;


  const previousReady =
    window.onYouTubeIframeAPIReady;


  window.onYouTubeIframeAPIReady =
    () => {

      if (
        typeof previousReady ===
        'function'
      ) {
        try {
          previousReady();
        } catch {}
      }


      youtubeApiLoading =
        false;


      const callbacks =
        youtubeCallbacks.slice();


      youtubeCallbacks =
        [];


      callbacks.forEach(
        fn => {
          try {
            fn();
          } catch {}
        }
      );
    };


  const existing =
    document.querySelector(
      'script[src*="youtube.com/iframe_api"]'
    );


  if (existing) {
    return;
  }


  const script =
    document.createElement(
      'script'
    );


  script.src =
    'https://www.youtube.com/iframe_api';

  script.async =
    true;


  script.onerror =
    () => {

      youtubeApiLoading =
        false;

      youtubeCallbacks =
        [];

      showSourceError(
        'Не удалось загрузить YouTube Player API.'
      );
    };


  document.head.appendChild(
    script
  );
}


// =====================================================
// YOUTUBE PLAYER
// =====================================================

function loadYouTubeSource(
  id,
  callback
) {

  if (!embedPlayer) {
    return;
  }


  embedPlayer.hidden =
    false;

  embedPlayer.style.display =
    'block';

  embedPlayer.innerHTML =
    '';


  youtubeReady =
    false;


  youtubePending = {
    id,
    callback
  };


  loadYouTubeAPI(
    createYouTubePlayer
  );
}


// =====================================================
// CREATE YOUTUBE PLAYER
// =====================================================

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


  youtubePending =
    null;


  const container =
    document.createElement(
      'div'
    );


  container.id =
    'youtubePlayer';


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

          autoplay: 0,

          controls: 1,

          rel: 0,

          playsinline: 1,

          enablejsapi: 1,

          origin:
            location.origin
        },


        events: {

          onReady: event => {

            youtubeReady =
              true;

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


              let message =
                'YouTube не разрешает воспроизведение этого видео во встроенном плеере.';


              if (
                event.data === 150 ||
                event.data === 101
              ) {
                message =
                  'Автор видео запретил воспроизведение на сторонних сайтах.';
              }


              showSourceError(
                message
              );
            }
        }
      }
    );
}


// =====================================================
// YOUTUBE EVENTS
// =====================================================

function handleYouTubeState(
  event
) {

  if (!youtubePlayer) {
    return;
  }


  if (applyingRemote) {
    return;
  }


  if (syncingState) {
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
          youtubePlayer
            .getCurrentTime()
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
          youtubePlayer
            .getCurrentTime()
      }
    );

    return;
  }
}


// =====================================================
// RUTUBE
// =====================================================

function loadRutubeSource(
  id,
  callback
) {

  if (!embedPlayer) {
    return;
  }


  embedPlayer.hidden =
    false;

  embedPlayer.style.display =
    'block';


  rutubeReady =
    false;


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
    'autoplay; fullscreen; clipboard-write';


  rutubeFrame.allowFullscreen =
    true;


  rutubeFrame.style.width =
    '100%';

  rutubeFrame.style.height =
    '100%';

  rutubeFrame.style.border =
    '0';


  embedPlayer.innerHTML =
    '';


  embedPlayer.appendChild(
    rutubeFrame
  );


  rutubeMessageHandler =
    event => {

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


      if (
        data.type ===
        'player:ready' ||
        data.type ===
        'player:init'
      ) {

        rutubeReady =
          true;

        callback?.();
      }


      if (applyingRemote) {
        return;
      }


      if (syncingState) {
        return;
      }


      if (
        data.type ===
        'player:changeState'
      ) {

        const state =
          data.data?.state;


        if (
          state ===
          'playing'
        ) {

          requestRutubeTime(
            time => {

              socket.emit(
                'play',
                {
                  position:
                    time
                }
              );
            }
          );
        }


        if (
          state ===
          'paused'
        ) {

          requestRutubeTime(
            time => {

              socket.emit(
                'pause',
                {
                  position:
                    time
                }
              );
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


// =====================================================
// RUTUBE COMMAND
// =====================================================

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


// =====================================================
// RUTUBE TIME
// =====================================================

function requestRutubeTime(
  callback
) {

  let finished =
    false;


  const handler =
    event => {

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
        data.type ===
        'player:currentTime'
      ) {

        if (finished) {
          return;
        }


        finished =
          true;


        window.removeEventListener(
          'message',
          handler
        );


        callback?.(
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


  setTimeout(
    () => {

      if (finished) {
        return;
      }


      finished =
        true;


      window.removeEventListener(
        'message',
        handler
      );


      callback?.(0);

    },
    700
  );
}


// =====================================================
// SYNC STATE
// =====================================================

function syncVideoToState(
  state
) {

  const position =
    Math.max(
      0,
      Number(
        state.position
      ) || 0
    );


  applyingRemote =
    true;

  syncingState =
    true;


  if (
    currentSource?.type ===
    'file'
  ) {

    syncFileToState(
      position,
      state.playing
    );
  }


  if (
    currentSource?.type ===
    'youtube'
  ) {

    syncYouTubeToState(
      position,
      state.playing
    );
  }


  if (
    currentSource?.type ===
    'rutube'
  ) {

    syncRutubeToState(
      position,
      state.playing
    );
  }


  setTimeout(
    () => {

      applyingRemote =
        false;

      syncingState =
        false;

    },
    500
  );
}


// =====================================================
// SYNC FILE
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

    video
      .play()
      .catch(() => {});

  } else {

    video.pause();
  }
}


// =====================================================
// SYNC YOUTUBE
// =====================================================

function syncYouTubeToState(
  position,
  playing
) {

  if (!youtubePlayer) {
    return;
  }


  if (!youtubeReady) {

    setTimeout(
      () => {

        syncYouTubeToState(
          position,
          playing
        );

      },
      500
    );

    return;
  }


  try {

    const current =
      youtubePlayer
        .getCurrentTime();


    if (
      Math.abs(
        current -
        position
      ) > 0.5
    ) {

      youtubePlayer.seekTo(
        position,
        true
      );
    }


    if (playing) {

      youtubePlayer
        .playVideo();

    } else {

      youtubePlayer
        .pauseVideo();
    }

  } catch {}
}


// =====================================================
// SYNC RUTUBE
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
      time:
        position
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
// REQUEST ROOM STATE
// =====================================================

function requestRoomState() {

  if (!roomId) {
    return;
  }


  socket.emit(
    'request-state'
  );
}


setTimeout(
  () => {

    requestRoomState();

  },
  1000
);


setInterval(
  () => {

    if (
      !roomId ||
      document.hidden
    ) {
      return;
    }


    requestRoomState();

  },
  10000
);


// =====================================================
// SOCKET SYNC
// =====================================================

socket.on(
  'sync',
  state => {

    applyingRemote =
      true;


    const position =
      Math.max(
        0,
        Number(
          state.position
        ) || 0
      );


    // -----------------------------
    // FILE
    // -----------------------------

    if (
      currentSource?.type ===
      'file'
    ) {

      if (video) {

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
          state.type ===
          'play'
        ) {

          video
            .play()
            .catch(() => {});
        }


        if (
          state.type ===
          'pause'
        ) {

          video.pause();
        }
      }
    }


    // -----------------------------
    // YOUTUBE
    // -----------------------------

    if (
      currentSource?.type ===
      'youtube'
    ) {

      if (
        youtubePlayer &&
        youtubeReady
      ) {

        try {

          youtubePlayer.seekTo(
            position,
            true
          );


          if (
            state.type ===
            'play'
          ) {

            youtubePlayer
              .playVideo();
          }


          if (
            state.type ===
            'pause'
          ) {

            youtubePlayer
              .pauseVideo();
          }

        } catch {}
      }
    }


    // -----------------------------
    // RUTUBE
    // -----------------------------

    if (
      currentSource?.type ===
      'rutube'
    ) {

      sendRutubeCommand(
        'player:setCurrentTime',
        {
          time:
            position
        }
      );


      if (
        state.type ===
        'play'
      ) {

        sendRutubeCommand(
          'player:play'
        );
      }


      if (
        state.type ===
        'pause'
      ) {

        sendRutubeCommand(
          'player:pause'
        );
      }
    }


    setTimeout(
      () => {

        applyingRemote =
          false;

      },
      400
    );
  }
);


// =====================================================
// MP4 PLAY
// =====================================================

video?.addEventListener(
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


// =====================================================
// MP4 PAUSE
// =====================================================

video?.addEventListener(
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


// =====================================================
// MP4 SEEK
// =====================================================

video?.addEventListener(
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


// =====================================================
// USERS
// =====================================================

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


// =====================================================
// ERROR
// =====================================================

function showSourceError(
  text
) {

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
// DESTROY PLAYERS
// =====================================================

function destroyPlayers() {

  // -----------------------------
  // YouTube
  // -----------------------------

  if (youtubePlayer) {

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


  // -----------------------------
  // RUTUBE
  // -----------------------------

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


  if (rutubeFrame) {

    try {
      rutubeFrame.remove();
    } catch {}
  }


  rutubeFrame =
    null;

  rutubeReady =
    false;


  // -----------------------------
  // EMBED
  // -----------------------------

  if (embedPlayer) {

    embedPlayer.innerHTML =
      '';

    embedPlayer.hidden =
      true;

    embedPlayer.style.display =
      'none';
  }
}


// =====================================================
// CHAT
// =====================================================

$('chatForm').onsubmit =
  e => {

    e.preventDefault();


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


// =====================================================
// ESCAPE HTML
// =====================================================

function escapeHtml(
  value
) {

  return String(value)
    .replace(
      /[&<>'"]/g,
      character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
      }[character])
    );
}


// =====================================================
// INITIAL ROOM
// =====================================================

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


if (initialRoom) {

  $('room').value =
    initialRoom;


  $('lobbyError').textContent =
    'Комната найдена. Введи имя и нажми «Войти».';
}
