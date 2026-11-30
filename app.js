const socket = io();

const $ = id => document.getElementById(id);

let roomId = null;
let applyingRemote = false;
let syncingState = false;

const video = $('video');

function roomUrl(id) {
  return `${location.origin}/room/${encodeURIComponent(id)}`;
}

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

// =========================
// СОЗДАНИЕ КОМНАТЫ
// =========================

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

// =========================
// ВХОД В КОМНАТУ
// =========================

$('join').onclick = () => {
  const id = $('room').value.trim().toUpperCase();

  if (id.length < 4) {
    $('lobbyError').textContent = 'Введи код комнаты.';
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

// =========================
// КОПИРОВАНИЕ ССЫЛКИ
// =========================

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

// =========================
// ЗАГРУЗКА ВИДЕО
// =========================

$('load').onclick = () => {
  const url = $('videoUrl').value.trim();

  if (url) {
    socket.emit('set-video', { url });
  }
};

// =========================
// СОСТОЯНИЕ КОМНАТЫ
// =========================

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

// =========================
// СИНХРОНИЗАЦИЯ ВИДЕО
// =========================

function syncVideoToState(state) {
  if (!video) return;

  syncingState = true;
  applyingRemote = true;

  const targetPosition = Math.max(
    0,
    Number(state.position) || 0
  );

  // Если видео уже примерно там же,
  // не делаем лишний скачок
  if (
    !Number.isFinite(video.currentTime) ||
    Math.abs(video.currentTime - targetPosition) > 0.25
  ) {
    video.currentTime = targetPosition;
  }

  if (state.playing) {
    video.play().catch(() => {});
  } else {
    video.pause();
  }

  setTimeout(() => {
    applyingRemote = false;
    syncingState = false;
  }, 150);
}

// =========================
// ПОЛУЧЕНИЕ АКТУАЛЬНОГО СОСТОЯНИЯ
// =========================

// После подключения к комнате
// дополнительно просим сервер дать
// самое свежее состояние.
function requestRoomState() {
  if (!roomId) return;

  socket.emit('request-state');
}

// =========================
// ПОВТОРНАЯ СИНХРОНИЗАЦИЯ
// =========================

// Запрашиваем состояние через небольшую
// задержку после входа.
setTimeout(() => {
  requestRoomState();
}, 1000);

// Периодическая проверка состояния.
// Если клиент немного отстал,
// сервер вернёт актуальную позицию.
setInterval(() => {
  if (!roomId || document.hidden) return;

  requestRoomState();
}, 10000);

// =========================
// PLAY / PAUSE / SEEK
// =========================

socket.on('sync', s => {
  applyingRemote = true;

  const position = Math.max(
    0,
    Number(s.position) || 0
  );

  video.currentTime = position;

  if (s.type === 'play') {
    video.play().catch(() => {});
  }

  if (s.type === 'pause') {
    video.pause();
  }

  setTimeout(() => {
    applyingRemote = false;
  }, 100);
});

// =========================
// УЧАСТНИКИ
// =========================

socket.on('users', renderUsers);

function renderUsers(users) {
  $('count').textContent = users.length;

  $('users').innerHTML = users
    .map(
      x => `<span>${escapeHtml(x)}</span>`
    )
    .join('');
}

// =========================
// ЗАГРУЗКА ИСТОЧНИКА
// =========================

function loadSource(url, cb) {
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

  $('empty').style.display = 'none';
  $('videoUrl').value = url;
}

// =========================
// СОБЫТИЯ VIDEO
// =========================

video.addEventListener('play', () => {
  if (
    !applyingRemote &&
    !syncingState
  ) {
    socket.emit(
      'play',
      {
        position: video.currentTime
      }
    );
  }
});

video.addEventListener('pause', () => {
  if (
    !applyingRemote &&
    !syncingState
  ) {
    socket.emit(
      'pause',
      {
        position: video.currentTime
      }
    );
  }
});

video.addEventListener('seeked', () => {
  if (
    !applyingRemote &&
    !syncingState
  ) {
    socket.emit(
      'seek',
      {
        position: video.currentTime
      }
    );
  }
});

// =========================
// ЧАТ
// =========================

$('chatForm').onsubmit = e => {
  e.preventDefault();

  const text = $('chatInput')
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

socket.on('chat', m => {
  addMessage(
    m.name,
    m.text
  );
});

function addMessage(name, text) {
  const d = document.createElement('div');

  d.className = 'msg';

  d.innerHTML = `
    <b>${escapeHtml(name)}</b>
    <p>${escapeHtml(text)}</p>
  `;

  $('chat').appendChild(d);

  $('chat').scrollTop =
    $('chat').scrollHeight;
}

// =========================
// БЕЗОПАСНЫЙ HTML
// =========================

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

// =========================
// ОПРЕДЕЛЕНИЕ КОМНАТЫ ИЗ URL
// =========================

const qp =
  new URLSearchParams(location.search);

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
  (oldRoom
    ? oldRoom.toUpperCase()
    : '');

if (initialRoom) {
  $('room').value =
    initialRoom;

  $('lobbyError').textContent =
    'Комната найдена. Введи имя и нажми «Войти».';
}
