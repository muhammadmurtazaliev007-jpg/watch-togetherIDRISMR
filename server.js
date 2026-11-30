const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.use(express.static(__dirname));

// Позволяет открывать комнаты напрямую по ссылке: /room/ABC123
app.get('/room/:id', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const rooms = new Map();

function makeRoomId() {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function getRoom(id) {
  if (!rooms.has(id)) {
    rooms.set(id, {
      videoUrl: '',
      playing: false,
      position: 0,
      updatedAt: Date.now(),
      users: new Map()
    });
  }

  return rooms.get(id);
}

// Возвращает максимально актуальное состояние комнаты
function snapshot(room) {
  const elapsed = room.playing
    ? (Date.now() - room.updatedAt) / 1000
    : 0;

  return {
    videoUrl: room.videoUrl,
    playing: room.playing,
    position: Math.max(0, room.position + elapsed),
    users: [...room.users.values()]
  };
}

io.on('connection', socket => {

  // =========================
  // СОЗДАНИЕ КОМНАТЫ
  // =========================
  socket.on('create-room', ({ name } = {}, cb) => {
    let id = makeRoomId();

    while (rooms.has(id)) {
      id = makeRoomId();
    }

    socket.join(id);
    socket.data.roomId = id;

    const room = getRoom(id);

    room.users.set(
      socket.id,
      String(name || 'Guest').slice(0, 24)
    );

    cb?.({ id });

    socket.emit('state', snapshot(room));

    io.to(id).emit(
      'users',
      [...room.users.values()]
    );
  });

  // =========================
  // ВХОД В КОМНАТУ
  // =========================
  socket.on('join-room', ({ id, name } = {}, cb) => {
    id = String(id || '').trim().toUpperCase();

    if (!rooms.has(id)) {
      return cb?.({
        error: 'Комната не найдена.'
      });
    }

    const room = getRoom(id);

    socket.join(id);
    socket.data.roomId = id;

    room.users.set(
      socket.id,
      String(name || 'Guest').slice(0, 24)
    );

    cb?.({ ok: true });

    // Сразу отправляем актуальное состояние
    socket.emit('state', snapshot(room));

    io.to(id).emit(
      'users',
      [...room.users.values()]
    );
  });

  // =========================
  // ПОВТОРНЫЙ ЗАПРОС СОСТОЯНИЯ
  // =========================
  socket.on('request-state', () => {
    const room = rooms.get(socket.data.roomId);

    if (!room) return;

    socket.emit('state', snapshot(room));
  });

  // =========================
  // УСТАНОВКА ВИДЕО
  // =========================
  socket.on('set-video', ({ url } = {}) => {
    const room = rooms.get(socket.data.roomId);

    if (!room) return;

    room.videoUrl = String(url || '').trim();
    room.position = 0;
    room.playing = false;
    room.updatedAt = Date.now();

    io.to(socket.data.roomId).emit(
      'state',
      snapshot(room)
    );
  });

  // =========================
  // PLAY
  // =========================
  socket.on('play', ({ position } = {}) => {
    const room = rooms.get(socket.data.roomId);

    if (!room) return;

    room.position = Number(position) || 0;
    room.playing = true;
    room.updatedAt = Date.now();

    socket.to(socket.data.roomId).emit(
      'sync',
      {
        type: 'play',
        position: room.position
      }
    );
  });

  // =========================
  // PAUSE
  // =========================
  socket.on('pause', ({ position } = {}) => {
    const room = rooms.get(socket.data.roomId);

    if (!room) return;

    room.position = Number(position) || 0;
    room.playing = false;
    room.updatedAt = Date.now();

    socket.to(socket.data.roomId).emit(
      'sync',
      {
        type: 'pause',
        position: room.position
      }
    );
  });

  // =========================
  // ПЕРЕМОТКА
  // =========================
  socket.on('seek', ({ position } = {}) => {
    const room = rooms.get(socket.data.roomId);

    if (!room) return;

    room.position = Math.max(
      0,
      Number(position) || 0
    );

    room.updatedAt = Date.now();

    io.to(socket.data.roomId).emit(
      'sync',
      {
        type: 'seek',
        position: room.position
      }
    );
  });

  // =========================
  // ЧАТ
  // =========================
  socket.on('chat', ({ text } = {}) => {
    const room = rooms.get(socket.data.roomId);

    if (!room) return;

    const message = String(text || '')
      .trim()
      .slice(0, 500);

    if (!message) return;

    io.to(socket.data.roomId).emit(
      'chat',
      {
        name: room.users.get(socket.id) || 'Guest',
        text: message,
        time: Date.now()
      }
    );
  });

  // =========================
  // ОТКЛЮЧЕНИЕ
  // =========================
  socket.on('disconnect', () => {
    const id = socket.data.roomId;
    const room = rooms.get(id);

    if (!room) return;

    room.users.delete(socket.id);

    io.to(id).emit(
      'users',
      [...room.users.values()]
    );

    // Удаляем пустую комнату
    if (room.users.size === 0) {
      rooms.delete(id);
    }
  });
});

// =========================
// ЗАПУСК СЕРВЕРА
// =========================
server.listen(PORT, () => {
  console.log(
    `Watch Together running on http://localhost:${PORT}`
  );
});
