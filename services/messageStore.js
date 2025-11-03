// server/services/messageStore.js
const fs = require('fs');
const path = require('path');

class MessageStore {
  constructor(file = path.join(__dirname, '../data/messages.json')) {
    this.file = file;
    this._load();
    this._idCounter = this.db.lastId || 1;
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      this.db = JSON.parse(raw);
    } catch {
      this.db = { rooms: {}, lastId: 1 };
      this._persist();
    }
  }

  _persist() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.db, null, 2));
  }

  nextId() {
    return ++this._idCounter;
  }

  addMessageToRoom(room, msg) {
    if (!this.db.rooms[room]) this.db.rooms[room] = [];
    this.db.rooms[room].push(msg);
    // keep last 100 messages only
    if (this.db.rooms[room].length > 100) this.db.rooms[room].shift();
    this.db.lastId = this._idCounter;
    this._persist();
  }

  getRoomHistory(room) {
    return this.db.rooms[room] || [];
  }
}

module.exports = MessageStore;
