const socket = io();
const $ = id => document.getElementById(id);
let roomId = null, applyingRemote = false;
const video = $('video');

function roomUrl(id) { return `${location.origin}/room/${encodeURIComponent(id)}`; }

function enterRoom(id) {
  roomId = id;
  $('roomCode').textContent = id;
  $('lobby').hidden = true;
  $('app').hidden = false;
  history.replaceState({}, '', `/room/${encodeURIComponent(id)}`);
}

$('create').onclick = () => {
  socket.emit('create-room', { name: $('name').value.trim() || 'Guest' }, r => {
    if (r?.id) {
      enterRoom(r.id);
      navigator.clipboard?.writeText(roomUrl(r.id)).catch(() => {});
    }
  });
};

$('join').onclick = () => {
  const id = $('room').value.trim().toUpperCase();
  if (id.length < 4) { $('lobbyError').textContent = 'Введи код комнаты.'; return; }
  socket.emit('join-room', { id, name: $('name').value.trim() || 'Guest' }, r => {
    if (r?.error) $('lobbyError').textContent = r.error;
    else { $('lobbyError').textContent = ''; enterRoom(id); }
  });
};

$('copy').onclick = async () => {
  const url = roomUrl(roomId);
  try { await navigator.clipboard.writeText(url); $('copy').textContent = 'Скопировано'; }
  catch { window.prompt('Скопируй ссылку:', url); }
  setTimeout(() => $('copy').textContent = 'Копировать', 1200);
};

$('load').onclick = () => { const url = $('videoUrl').value.trim(); if (url) socket.emit('set-video', { url }); };

socket.on('state', s => {
  renderUsers(s.users || []);
  if (s.videoUrl) loadSource(s.videoUrl, () => { video.currentTime = s.position || 0; if (s.playing) video.play().catch(() => {}); });
});

socket.on('sync', s => {
  applyingRemote = true;
  video.currentTime = s.position || 0;
  if (s.type === 'play') video.play().catch(() => {});
  if (s.type === 'pause') video.pause();
  setTimeout(() => applyingRemote = false, 100);
});

socket.on('users', renderUsers);
socket.on('chat', m => addMessage(m.name, m.text));
function renderUsers(users) { $('count').textContent = users.length; $('users').innerHTML = users.map(x => `<span>${escapeHtml(x)}</span>`).join(''); }
function loadSource(url, cb) {
  if (video.src !== url) { video.src = url; video.load(); video.addEventListener('loadedmetadata', () => cb?.(), { once: true }); }
  else cb?.();
  $('empty').style.display = 'none'; $('videoUrl').value = url;
}
video.addEventListener('play', () => { if (!applyingRemote) socket.emit('play', { position: video.currentTime }); });
video.addEventListener('pause', () => { if (!applyingRemote) socket.emit('pause', { position: video.currentTime }); });
video.addEventListener('seeked', () => { if (!applyingRemote) socket.emit('seek', { position: video.currentTime }); });
$('chatForm').onsubmit = e => { e.preventDefault(); const text = $('chatInput').value.trim(); if (text) { socket.emit('chat', { text }); $('chatInput').value = ''; } };
function addMessage(name, text) { const d = document.createElement('div'); d.className = 'msg'; d.innerHTML = `<b>${escapeHtml(name)}</b><p>${escapeHtml(text)}</p>`; $('chat').appendChild(d); $('chat').scrollTop = $('chat').scrollHeight; }
function escapeHtml(s) { return String(s).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }

const qp = new URLSearchParams(location.search);
const oldRoom = qp.get('room');
const pathMatch = location.pathname.match(/^\/room\/([A-Za-z0-9]+)$/);
const pathRoom = pathMatch ? pathMatch[1].toUpperCase() : null;
const initialRoom = pathRoom || (oldRoom ? oldRoom.toUpperCase() : '');
if (initialRoom) { $('room').value = initialRoom; $('lobbyError').textContent = 'Комната найдена. Введи имя и нажми «Войти».'; }
