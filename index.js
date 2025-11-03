// server/index.js
require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const MessageStore = require('./services/messageStore');

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' } // in prod replace '*' with allowed origin
});

// Simple in-memory message store (demo)
const store = new MessageStore();

// Optional: attach Redis adapter for scaling
// const { createAdapter } = require('@socket.io/redis-adapter');
// const { createClient } = require('redis');
// (async () => {
//   const pubClient = createClient({ url: process.env.REDIS_URL });
//   const subClient = pubClient.duplicate();
//   await Promise.all([pubClient.connect(), subClient.connect()]);
//   io.adapter(createAdapter(pubClient, subClient));
// })();

// --- REST endpoints (optional) ---
app.post('/login', (req, res) => {
  // Very simple demo login: client sends { username }, server signs JWT
  const { username } = req.body;
  if (!username) return res.status(400).send({ error: 'username required' });
  const token = jwt.sign({ username }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.send({ token });
});

// --- Socket.IO auth middleware (token via query or auth) ---
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth && socket.handshake.auth.token
               || socket.handshake.query && socket.handshake.query.token;
    if (!token) return next(new Error('Authentication error: token required'));
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    socket.user = { username: payload.username };
    next();
  } catch (err) {
    next(new Error('Authentication error: invalid token'));
  }
});

// --- Socket events ---
io.on('connection', (socket) => {
  const user = socket.user.username;
  console.log(`${user} connected [id=${socket.id}]`);

  // presence broadcast
  io.emit('presence', { user, status: 'online' });

  // join room
  socket.on('join', (room, ack) => {
    socket.join(room);
    const history = store.getRoomHistory(room);
    if (ack) ack({ ok: true, history });
    socket.to(room).emit('system', { message: `${user} joined ${room}` });
  });

  // leave room
  socket.on('leave', (room) => {
    socket.leave(room);
    socket.to(room).emit('system', { message: `${user} left ${room}` });
  });

  // public room message
  socket.on('message', (payload, ack) => {
    // payload: { room, text }
    try {
      if (!payload || !payload.room || !payload.text) throw new Error('Invalid payload');
      const msg = { id: store.nextId(), room: payload.room, from: user, text: payload.text, ts: Date.now() };
      store.addMessageToRoom(payload.room, msg);
      // broadcast to room including sender
      io.to(payload.room).emit('message', msg);
      if (ack) ack({ ok: true, id: msg.id });
    } catch (e) {
      if (ack) ack({ ok: false, error: e.message });
    }
  });

  // direct/private message to socket id or username
  socket.on('direct', (payload, ack) => {
    // payload: { toUser, text }
    try {
      const msg = { id: store.nextId(), from: user, to: payload.toUser, text: payload.text, ts: Date.now() };
      // find sockets for that username
      const sockets = Array.from(io.sockets.sockets.values()).filter(s => s.user.username === payload.toUser);
      sockets.forEach(s => s.emit('direct', msg));
      if (ack) ack({ ok: true });
    } catch (e) {
      if (ack) ack({ ok: false, error: e.message });
    }
  });

  // typing indicator
  socket.on('typing', ({ room, isTyping }) => {
    socket.to(room).emit('typing', { user, isTyping });
  });

  // disconnect
  socket.on('disconnect', (reason) => {
    console.log(`${user} disconnected: ${reason}`);
    io.emit('presence', { user, status: 'offline' });
  });
});

// Start server
const port = process.env.PORT || 3000;
httpServer.listen(port, () => console.log(`Socket.IO server running on http://localhost:${port}`));
