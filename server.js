const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 10000;

/* =========================
   EXPRESS
========================= */

app.use(express.static(__dirname));

app.get('/room/:id', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/health', (req, res) => {
  res.status(200).send('OK');
});

/* =========================
   ROOMS
========================= */

const rooms = new Map();

function createRoom(id) {
  const room = {
    id,
    videoUrl: '',
    playing: false,
    position: 0,
    updatedAt: Date.now(),
    users: new Map()
  };

  rooms.set(id, room);

  return room;
}

function getRoom(id) {
  return rooms.get(id);
}

function generateRoomId() {
  let id;

  do {
    id = Math.random()
      .toString(36)
      .substring(2, 8)
      .toUpperCase();
  } while (rooms.has(id));

  return id;
}

/* =========================
   SNAPSHOT
========================= */

function snapshot(room) {
  let position = Number(room.position) || 0;

  if (room.playing) {
    position += (Date.now() - room.updatedAt) / 1000;
  }

  return {
    videoUrl: room.videoUrl,
    playing: room.playing,
    position,
    users: Array.from(room.users.values()).map(user => user.name)
  };
}

/* =========================
   SOCKET.IO
========================= */

io.on('connection', socket => {
  console.log('Client connected:', socket.id);

  /* =========================
     CREATE ROOM
  ========================= */

  socket.on('create-room', (data, callback) => {
    const name =
      String(data?.name || 'Guest').trim() || 'Guest';

    const id = generateRoomId();
    const room = createRoom(id);

    room.users.set(socket.id, {
      name
    });

    socket.join(id);
    socket.data.roomId = id;
    socket.data.name = name;

    callback?.({
      id
    });

    io.to(id).emit(
      'users',
      Array.from(room.users.values()).map(
        user => user.name
      )
    );

    socket.emit(
      'state',
      snapshot(room)
    );
  });

  /* =========================
     JOIN ROOM
  ========================= */

  socket.on('join-room', (data, callback) => {
    const id =
      String(data?.id || '')
        .trim()
        .toUpperCase();

    const name =
      String(data?.name || 'Guest').trim() || 'Guest';

    if (!id) {
      callback?.({
        error: 'Введите код комнаты.'
      });

      return;
    }

    const room = getRoom(id);

    if (!room) {
      callback?.({
        error: 'Комната не найдена.'
      });

      return;
    }

    room.users.set(socket.id, {
      name
    });

    socket.join(id);
    socket.data.roomId = id;
    socket.data.name = name;

    callback?.({
      ok: true
    });

    io.to(id).emit(
      'users',
      Array.from(room.users.values()).map(
        user => user.name
      )
    );

    socket.emit(
      'state',
      snapshot(room)
    );
  });

  /* =========================
     REQUEST CURRENT STATE
  ========================= */

  socket.on('request-state', () => {
    const roomId = socket.data.roomId;

    if (!roomId) {
      return;
    }

    const room = getRoom(roomId);

    if (!room) {
      return;
    }

    socket.emit(
      'state',
      snapshot(room)
    );
  });

  /* =========================
     SET VIDEO
  ========================= */

  socket.on('set-video', data => {
    const roomId = socket.data.roomId;

    if (!roomId) {
      return;
    }

    const room = getRoom(roomId);

    if (!room) {
      return;
    }

    const url =
      String(data?.url || '').trim();

    if (!url) {
      return;
    }

    room.videoUrl = url;
    room.playing = false;
    room.position = 0;
    room.updatedAt = Date.now();

    io.to(roomId).emit(
      'state',
      snapshot(room)
    );
  });

  /* =========================
     PLAY
  ========================= */

  socket.on('play', data => {
    const roomId = socket.data.roomId;

    if (!roomId) {
      return;
    }

    const room = getRoom(roomId);

    if (!room) {
      return;
    }

    const position =
      Number(data?.position);

    room.position =
      Number.isFinite(position)
        ? Math.max(0, position)
        : room.position;

    room.playing = true;
    room.updatedAt = Date.now();

    socket.to(roomId).emit('sync', {
      type: 'play',
      position: room.position
    });
  });

  /* =========================
     PAUSE
  ========================= */

  socket.on('pause', data => {
    const roomId = socket.data.roomId;

    if (!roomId) {
      return;
    }

    const room = getRoom(roomId);

    if (!room) {
      return;
    }

    if (room.playing) {
      room.position +=
        (Date.now() - room.updatedAt) / 1000;
    }

    const position =
      Number(data?.position);

    if (Number.isFinite(position)) {
      room.position = Math.max(0, position);
    }

    room.playing = false;
    room.updatedAt = Date.now();

    socket.to(roomId).emit('sync', {
      type: 'pause',
      position: room.position
    });
  });

  /* =========================
     SEEK
  ========================= */

  socket.on('seek', data => {
    const roomId = socket.data.roomId;

    if (!roomId) {
      return;
    }

    const room = getRoom(roomId);

    if (!room) {
      return;
    }

    const position =
      Number(data?.position);

    if (!Number.isFinite(position)) {
      return;
    }

    room.position = Math.max(0, position);
    room.updatedAt = Date.now();

    socket.to(roomId).emit('sync', {
      type: 'seek',
      position: room.position
    });
  });

  /* =========================
     CHAT
  ========================= */

  socket.on('chat', data => {
    const roomId = socket.data.roomId;

    if (!roomId) {
      return;
    }

    const room = getRoom(roomId);

    if (!room) {
      return;
    }

    const text =
      String(data?.text || '').trim();

    if (!text) {
      return;
    }

    if (text.length > 1000) {
      return;
    }

    const name =
      socket.data.name || 'Guest';

    io.to(roomId).emit('chat', {
      name,
      text
    });
  });

  /* =========================
     DISCONNECT
  ========================= */

  socket.on('disconnect', () => {
    console.log(
      'Client disconnected:',
      socket.id
    );

    const roomId =
      socket.data.roomId;

    if (!roomId) {
      return;
    }

    const room = getRoom(roomId);

    if (!room) {
      return;
    }

    room.users.delete(socket.id);

    io.to(roomId).emit(
      'users',
      Array.from(room.users.values()).map(
        user => user.name
      )
    );

    /*
      Удаляем пустую комнату,
      чтобы память не заполнялась.
    */

    if (room.users.size === 0) {
      rooms.delete(roomId);
      console.log(
        'Room deleted:',
        roomId
      );
    }
  });
});

/* =========================
   SERVER
========================= */

server.listen(PORT, () => {
  console.log(
    `Watch Together server running on port ${PORT}`
  );
});
