const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3001;
const ROOM_PLAYER_LIMIT = 8;
const WORDS_PER_ROUND = 3;
const ROUND_DURATION_MS = 60_000;

const WORD_BANK = [
  "apple",
  "astronaut",
  "backpack",
  "balloon",
  "banana",
  "bicycle",
  "butterfly",
  "campfire",
  "castle",
  "cat",
  "chocolate",
  "clock",
  "cloud",
  "crown",
  "dinosaur",
  "dragon",
  "elephant",
  "firetruck",
  "flower",
  "guitar",
  "hamburger",
  "helicopter",
  "ice cream",
  "island",
  "jellyfish",
  "kangaroo",
  "keyboard",
  "ladder",
  "lantern",
  "lion",
  "lollipop",
  "mermaid",
  "meteor",
  "monkey",
  "mountain",
  "mushroom",
  "octopus",
  "pancake",
  "penguin",
  "pirate",
  "pizza",
  "planet",
  "rainbow",
  "rocket",
  "robot",
  "sandwich",
  "shark",
  "snowman",
  "spaceship",
  "spider",
  "starfish",
  "submarine",
  "sunflower",
  "sword",
  "telescope",
  "tiger",
  "toothbrush",
  "tractor",
  "treasure",
  "umbrella",
  "unicorn",
  "volcano",
  "watermelon",
  "wizard",
  "yacht",
  "zebra"
];

const rooms = new Map();

app.use(express.static(path.join(__dirname, "public")));

function normalizeRoomName(roomName) {
  return String(roomName || "").trim().toUpperCase();
}

function normalizeNickname(nickname) {
  return String(nickname || "").trim().slice(0, 20);
}

function createRoom(roomName) {
  const room = {
    name: roomName,
    players: [],
    hostId: null,
    drawerId: null,
    gameStatus: "active",
    finalScoreboard: null,
    round: {
      status: "waiting",
      word: null,
      wordHint: "",
      options: [],
      winnerId: null,
      endsAt: null
    },
    canvas: [],
    roundTimeout: null
  };

  rooms.set(roomName, room);
  return room;
}

function getRoom(roomName) {
  return rooms.get(roomName) || createRoom(roomName);
}

function publicPlayer(player, room) {
  return {
    id: player.id,
    nickname: player.nickname,
    score: player.score,
    isHost: room.hostId === player.id,
    isDrawer: room.drawerId === player.id
  };
}

function getPublicState(room, viewerId) {
  const isDrawer = room.drawerId === viewerId;
  const revealWord = room.round.status === "finished" || isDrawer;

  return {
    roomName: room.name,
    gameStatus: room.gameStatus,
    finalScoreboard: room.finalScoreboard,
    players: room.players.map((player) => publicPlayer(player, room)),
    hostId: room.hostId,
    drawerId: room.drawerId,
    round: {
      status: room.round.status,
      word: revealWord ? room.round.word : null,
      wordHint: room.round.wordHint,
      winnerId: room.round.winnerId,
      endsAt: room.round.endsAt
    },
    canvas: room.canvas
  };
}

function broadcastRoomState(room) {
  room.players.forEach((player) => {
    io.to(player.socketId).emit("room:state", getPublicState(room, player.id));
  });
}

function sendSystemMessage(room, text) {
  io.to(room.name).emit("chat:message", {
    id: `system-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    sender: "System",
    text,
    isSystem: true
  });
}

function chooseRandomWords(count) {
  const pool = [...WORD_BANK];
  const selected = [];

  while (selected.length < count && pool.length > 0) {
    const index = Math.floor(Math.random() * pool.length);
    selected.push(pool.splice(index, 1)[0]);
  }

  return selected;
}

function resetRoundState() {
  return {
    status: "waiting",
    word: null,
    wordHint: "",
    options: [],
    winnerId: null,
    endsAt: null
  };
}

function buildHint(word) {
  if (!word) {
    return "";
  }

  return word
    .split("")
    .map((char) => (char === " " ? " " : "_"))
    .join(" ");
}

function getPlayer(room, playerId) {
  return room.players.find((player) => player.id === playerId) || null;
}

function getNextDrawerId(room, winnerId) {
  if (winnerId && getPlayer(room, winnerId)) {
    return winnerId;
  }

  if (room.players.length === 0) {
    return null;
  }

  if (!room.drawerId) {
    return room.players[0].id;
  }

  const currentIndex = room.players.findIndex((player) => player.id === room.drawerId);
  const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % room.players.length;
  return room.players[nextIndex].id;
}

function resetCanvas(room) {
  room.canvas = [];
  io.to(room.name).emit("canvas:clear");
}

function clearRoundTimer(room) {
  if (room.roundTimeout) {
    clearTimeout(room.roundTimeout);
    room.roundTimeout = null;
  }
}

function buildScoreboard(room) {
  return [...room.players]
    .map((player) => ({
      id: player.id,
      nickname: player.nickname,
      score: player.score
    }))
    .sort((left, right) => right.score - left.score || left.nickname.localeCompare(right.nickname));
}

function startChoosingPhase(room, drawerId = null) {
  clearRoundTimer(room);
  room.gameStatus = "active";
  room.finalScoreboard = null;
  room.drawerId = drawerId || getNextDrawerId(room, null);
  room.round = {
    status: "choosing",
    word: null,
    wordHint: "",
    options: [],
    winnerId: null,
    endsAt: null
  };
  resetCanvas(room);

  const drawer = getPlayer(room, room.drawerId);
  if (!drawer) {
    room.round = resetRoundState();
    broadcastRoomState(room);
    return;
  }

  room.round.options = chooseRandomWords(WORDS_PER_ROUND);
  io.to(drawer.socketId).emit("round:choices", room.round.options);
  sendSystemMessage(room, `${drawer.nickname} is choosing a word to draw.`);
  broadcastRoomState(room);
}

function endGame(room, reasonText = "The host ended the game.") {
  clearRoundTimer(room);
  room.gameStatus = "ended";
  room.finalScoreboard = buildScoreboard(room);
  room.round = resetRoundState();
  resetCanvas(room);
  sendSystemMessage(room, reasonText);
  broadcastRoomState(room);
}

function restartGame(room) {
  room.players.forEach((player) => {
    player.score = 0;
  });
  room.hostId = room.players[0]?.id || null;
  room.drawerId = room.players[0]?.id || null;
  startChoosingPhase(room, room.drawerId);
}

function scheduleRoundTimer(room) {
  clearRoundTimer(room);
  room.round.endsAt = Date.now() + ROUND_DURATION_MS;
  room.roundTimeout = setTimeout(() => {
    if (!rooms.has(room.name)) {
      return;
    }

    sendSystemMessage(room, "Time is up.");
    finishRound(room, null);
  }, ROUND_DURATION_MS);
}

function finishRound(room, winnerId = null) {
  if (!room.round.word) {
    return;
  }

  clearRoundTimer(room);
  room.round.status = "finished";
  room.round.winnerId = winnerId;
  room.round.endsAt = null;

  const winningPlayer = winnerId ? getPlayer(room, winnerId) : null;

  if (winningPlayer) {
    winningPlayer.score += 1;
    sendSystemMessage(
      room,
      `${winningPlayer.nickname} guessed the word "${room.round.word}" and won the round.`
    );
  } else {
    sendSystemMessage(room, `Round ended. The word was "${room.round.word}".`);
  }

  broadcastRoomState(room);

  setTimeout(() => {
    if (!rooms.has(room.name)) {
      return;
    }
    startChoosingPhase(room, getNextDrawerId(room, winnerId));
  }, 2500);
}

function maybeDeleteRoom(room) {
  if (room.players.length === 0) {
    rooms.delete(room.name);
  }
}

function ensureHostAndDrawer(room) {
  if (!room.hostId || !getPlayer(room, room.hostId)) {
    room.hostId = room.players[0]?.id || null;
  }

  if (!room.drawerId || !getPlayer(room, room.drawerId)) {
    room.drawerId = room.players[0]?.id || null;
  }
}

io.on("connection", (socket) => {
  socket.on("room:join", ({ nickname, roomName }, callback = () => {}) => {
    const normalizedNickname = normalizeNickname(nickname);
    const normalizedRoomName = normalizeRoomName(roomName);

    if (!normalizedNickname || !normalizedRoomName) {
      callback({ ok: false, error: "Nickname and room name are required." });
      return;
    }

    const room = getRoom(normalizedRoomName);

    if (room.players.length >= ROOM_PLAYER_LIMIT) {
      callback({ ok: false, error: "This room is full." });
      return;
    }

    const duplicateNickname = room.players.some(
      (player) => player.nickname.toLowerCase() === normalizedNickname.toLowerCase()
    );

    if (duplicateNickname) {
      callback({ ok: false, error: "Nickname already taken in this room." });
      return;
    }

    const player = {
      id: socket.id,
      socketId: socket.id,
      nickname: normalizedNickname,
      score: 0
    };

    socket.data.roomName = normalizedRoomName;
    socket.data.playerId = player.id;

    socket.join(normalizedRoomName);
    room.players.push(player);
    ensureHostAndDrawer(room);

    if (room.gameStatus === "ended") {
      room.finalScoreboard = buildScoreboard(room);
    } else if (room.players.length === 1 && room.round.status === "waiting") {
      startChoosingPhase(room, player.id);
    } else if (room.round.status === "choosing" && room.drawerId === player.id) {
      io.to(player.socketId).emit("round:choices", room.round.options);
    }

    sendSystemMessage(room, `${player.nickname} joined room ${room.name}.`);
    broadcastRoomState(room);

    callback({ ok: true });
  });

  socket.on("round:choose", ({ word }, callback = () => {}) => {
    const room = rooms.get(socket.data.roomName);
    if (
      !room ||
      room.gameStatus !== "active" ||
      room.drawerId !== socket.data.playerId ||
      room.round.status !== "choosing"
    ) {
      callback({ ok: false, error: "You cannot choose a word right now." });
      return;
    }

    if (!room.round.options.includes(word)) {
      callback({ ok: false, error: "Invalid word choice." });
      return;
    }

    room.round.status = "drawing";
    room.round.word = word;
    room.round.wordHint = buildHint(word);
    room.round.options = [];
    room.round.winnerId = null;
    scheduleRoundTimer(room);
    resetCanvas(room);

    const drawer = getPlayer(room, room.drawerId);
    sendSystemMessage(room, `${drawer?.nickname || "Drawer"} started drawing.`);
    broadcastRoomState(room);
    callback({ ok: true });
  });

  socket.on("canvas:stroke", (stroke) => {
    const room = rooms.get(socket.data.roomName);
    if (
      !room ||
      room.gameStatus !== "active" ||
      room.drawerId !== socket.data.playerId ||
      room.round.status !== "drawing"
    ) {
      return;
    }

    room.canvas.push(stroke);
    socket.to(room.name).emit("canvas:stroke", stroke);
  });

  socket.on("canvas:clear", () => {
    const room = rooms.get(socket.data.roomName);
    if (!room || room.gameStatus !== "active" || room.drawerId !== socket.data.playerId) {
      return;
    }

    resetCanvas(room);
    room.canvas = [];
  });

  socket.on("chat:guess", ({ text }, callback = () => {}) => {
    const room = rooms.get(socket.data.roomName);
    const player = room ? getPlayer(room, socket.data.playerId) : null;
    const guess = String(text || "").trim();

    if (!room || !player || !guess || room.gameStatus !== "active") {
      callback({ ok: false, error: "Guess cannot be empty." });
      return;
    }

    const isCorrectGuess =
      room.round.status === "drawing" &&
      room.drawerId !== player.id &&
      guess.toLowerCase() === room.round.word.toLowerCase();

    if (isCorrectGuess) {
      io.to(room.name).emit("chat:message", {
        id: `guess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        sender: player.nickname,
        text: "guessed the secret word!",
        isSystem: true
      });
      finishRound(room, player.id);
    } else {
      io.to(room.name).emit("chat:message", {
        id: `guess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        sender: player.nickname,
        text: guess,
        isSystem: false
      });
    }

    callback({ ok: true });
  });

  socket.on("round:skip", () => {
    const room = rooms.get(socket.data.roomName);
    if (!room || room.gameStatus !== "active" || room.hostId !== socket.data.playerId) {
      return;
    }

    finishRound(room, null);
  });

  socket.on("game:end", () => {
    const room = rooms.get(socket.data.roomName);
    if (!room || room.hostId !== socket.data.playerId) {
      return;
    }

    endGame(room);
  });

  socket.on("game:restart", () => {
    const room = rooms.get(socket.data.roomName);
    if (!room || room.hostId !== socket.data.playerId || room.players.length === 0) {
      return;
    }

    restartGame(room);
  });

  socket.on("room:leave", () => {
    const room = rooms.get(socket.data.roomName);
    if (!room) {
      return;
    }

    socket.leave(room.name);
    socket.removeAllListeners("canvas:stroke");
    socket.disconnect(true);
  });

  socket.on("disconnect", () => {
    const room = rooms.get(socket.data.roomName);
    if (!room) {
      return;
    }

    const leavingPlayer = getPlayer(room, socket.data.playerId);
    room.players = room.players.filter((player) => player.id !== socket.data.playerId);

    if (leavingPlayer) {
      sendSystemMessage(room, `${leavingPlayer.nickname} left the room.`);
    }

    if (room.players.length === 0) {
      clearRoundTimer(room);
      maybeDeleteRoom(room);
      return;
    }

    const wasDrawer = room.drawerId === socket.data.playerId;
    ensureHostAndDrawer(room);

    if (wasDrawer) {
      if (room.round.word) {
        finishRound(room, null);
      } else if (room.gameStatus === "ended") {
        room.finalScoreboard = buildScoreboard(room);
        broadcastRoomState(room);
      } else {
        startChoosingPhase(room, room.drawerId);
      }
    } else {
      if (room.gameStatus === "ended") {
        room.finalScoreboard = buildScoreboard(room);
      }
      broadcastRoomState(room);
    }
  });
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

server.listen(PORT, () => {
  console.log(`Draw and Guess game is running on http://localhost:${PORT}`);
});
