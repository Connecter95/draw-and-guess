const socket = io();

const state = {
  playerId: null,
  roomName: "",
  drawerId: null,
  hostId: null,
  currentWord: null,
  wordHint: "",
  roundStatus: "waiting",
  choiceOptions: [],
  canvasStrokes: [],
  roundEndsAt: null,
  color: "#0f172a",
  size: 5
};

const joinPanel = document.getElementById("join-panel");
const gamePanel = document.getElementById("game-panel");
const joinForm = document.getElementById("join-form");
const joinError = document.getElementById("join-error");
const roomLabel = document.getElementById("room-label");
const statusText = document.getElementById("status-text");
const timerText = document.getElementById("timer-text");
const wordText = document.getElementById("word-text");
const playersList = document.getElementById("players-list");
const messages = document.getElementById("messages");
const guessForm = document.getElementById("guess-form");
const guessInput = document.getElementById("guess-input");
const choiceBox = document.getElementById("choice-box");
const choiceButtons = document.getElementById("choice-buttons");
const skipButton = document.getElementById("skip-button");
const endGameButton = document.getElementById("end-game-button");
const clearButton = document.getElementById("clear-button");
const leaveButton = document.getElementById("leave-button");
const gameOverModal = document.getElementById("game-over-modal");
const scoreboardList = document.getElementById("scoreboard-list");
const playAgainButton = document.getElementById("play-again-button");
const modalLeaveButton = document.getElementById("modal-leave-button");
const colorInput = document.getElementById("color-input");
const sizeInput = document.getElementById("size-input");
const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");

let drawing = false;
let lastPoint = null;
let roundTimer = null;

function resizeCanvasForDisplay() {
  const ratio = window.devicePixelRatio || 1;
  const displayWidth = canvas.clientWidth;
  const displayHeight = canvas.clientHeight || Math.round(displayWidth * (2 / 3));

  canvas.style.height = `${displayHeight}px`;
  canvas.width = displayWidth * ratio;
  canvas.height = displayHeight * ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  redrawCanvas(state.canvasStrokes);
}

function renderMessage(message) {
  const item = document.createElement("div");
  item.className = `message${message.isSystem ? " system" : ""}`;
  item.innerHTML = `<strong>${message.sender}</strong><span>${message.text}</span>`;
  messages.appendChild(item);
  messages.scrollTop = messages.scrollHeight;
}

function clearMessages() {
  messages.innerHTML = "";
}

function redrawCanvas(strokes) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  ctx.clearRect(0, 0, width, height);

  strokes.forEach(drawStroke);
}

function drawStroke(stroke) {
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(stroke.from.x, stroke.from.y);
  ctx.lineTo(stroke.to.x, stroke.to.y);
  ctx.stroke();
}

function pointerPosition(event) {
  const rect = canvas.getBoundingClientRect();
  const clientX = event.clientX;
  const clientY = event.clientY;

  return {
    x: clientX - rect.left,
    y: clientY - rect.top
  };
}

function formatTimeLeft() {
  if (!state.roundEndsAt || state.roundStatus !== "drawing") {
    return "Timer: --";
  }

  const remainingMs = Math.max(0, state.roundEndsAt - Date.now());
  const seconds = Math.ceil(remainingMs / 1000);
  const minutesPart = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secondsPart = String(seconds % 60).padStart(2, "0");
  return `Timer: ${minutesPart}:${secondsPart}`;
}

function syncTimer() {
  if (roundTimer) {
    clearInterval(roundTimer);
    roundTimer = null;
  }

  timerText.textContent = formatTimeLeft();

  if (state.roundEndsAt && state.roundStatus === "drawing") {
    roundTimer = window.setInterval(() => {
      timerText.textContent = formatTimeLeft();
      if (Date.now() >= state.roundEndsAt) {
        clearInterval(roundTimer);
        roundTimer = null;
      }
    }, 250);
  }
}

function clearSavedSession() {
  sessionStorage.removeItem("sketch-clash-player");
  sessionStorage.removeItem("sketch-clash-room");
}

function hideGameOverModal() {
  gameOverModal.classList.add("hidden");
  gameOverModal.setAttribute("aria-hidden", "true");
}

function showGameOverModal(scoreboard) {
  scoreboardList.innerHTML = "";

  scoreboard.forEach((entry, index) => {
    const item = document.createElement("li");
    item.textContent = `${index + 1}. ${entry.nickname} - ${entry.score} pts`;
    scoreboardList.appendChild(item);
  });

  gameOverModal.classList.remove("hidden");
  gameOverModal.setAttribute("aria-hidden", "false");
  playAgainButton.classList.toggle("hidden", !isMeHost());
}

function leaveRoom() {
  clearSavedSession();
  hideGameOverModal();
  socket.emit("room:leave");
  window.location.reload();
}

function isMeDrawer() {
  return state.drawerId === state.playerId;
}

function isMeHost() {
  return state.hostId === state.playerId;
}

function updateRoundUI(roomState) {
  state.drawerId = roomState.drawerId;
  state.hostId = roomState.hostId;
  state.currentWord = roomState.round.word;
  state.wordHint = roomState.round.wordHint;
  state.roundStatus = roomState.round.status;
  state.roundEndsAt = roomState.round.endsAt;

  const drawer = roomState.players.find((player) => player.id === roomState.drawerId);
  const drawerName = drawer ? drawer.nickname : "Waiting for drawer";

  if (roomState.round.status === "choosing") {
    statusText.textContent = `${drawerName} is choosing a word`;
  } else if (roomState.round.status === "drawing") {
    statusText.textContent = `${drawerName} is drawing`;
  } else if (roomState.round.status === "finished") {
    statusText.textContent = "Round finished";
  } else {
    statusText.textContent = "Waiting for players...";
  }

  if (roomState.round.word) {
    const value = isMeDrawer() ? roomState.round.word : roomState.round.wordHint;
    const prefix = isMeDrawer() ? "Your word" : "Word hint";
    wordText.textContent = `${prefix}: ${value}`;
  } else {
    wordText.textContent = "Word hint: -";
  }

  clearButton.classList.toggle("hidden", !isMeDrawer());
  skipButton.classList.toggle("hidden", !isMeHost() || roomState.round.status === "waiting");
  endGameButton.classList.toggle("hidden", !isMeHost() || roomState.gameStatus === "ended");
  choiceBox.classList.toggle("hidden", !(isMeDrawer() && roomState.round.status === "choosing"));
  guessInput.disabled = isMeDrawer() || roomState.gameStatus === "ended";
  guessInput.placeholder = isMeDrawer()
    ? "You are drawing right now"
    : roomState.gameStatus === "ended"
      ? "Game ended"
      : "Type your guess...";
  syncTimer();
}

function updatePlayers(players) {
  playersList.innerHTML = "";

  players.forEach((player) => {
    const item = document.createElement("li");
    const tags = [];
    if (player.isHost) tags.push("Host");
    if (player.isDrawer) tags.push("Drawer");

    item.innerHTML = `
      <div>
        <strong>${player.nickname}</strong>
        <div class="player-meta">${tags.join(" | ") || "Player"}</div>
      </div>
      <span>${player.score} pts</span>
    `;
    playersList.appendChild(item);
  });
}

function updateChoices(options) {
  state.choiceOptions = options;
  choiceButtons.innerHTML = "";
  choiceBox.classList.toggle("hidden", options.length === 0);

  options.forEach((option) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = option;
    button.addEventListener("click", () => {
      socket.emit("round:choose", { word: option }, (response) => {
        if (!response.ok) {
          joinError.textContent = response.error;
        }
      });
    });
    choiceButtons.appendChild(button);
  });
}

function setJoinedUI(joined) {
  joinPanel.classList.toggle("hidden", joined);
  gamePanel.classList.toggle("hidden", !joined);
}

function handleJoinedRoom(nickname, roomName) {
  state.playerId = socket.id;
  state.roomName = roomName.toUpperCase();
  roomLabel.textContent = state.roomName;
  setJoinedUI(true);
  clearMessages();
  joinError.textContent = "";
  sessionStorage.setItem("sketch-clash-player", nickname);
  sessionStorage.setItem("sketch-clash-room", roomName);
  hideGameOverModal();
}

joinForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const formData = new FormData(joinForm);
  const nickname = String(formData.get("nickname") || "").trim();
  const roomName = String(formData.get("room") || "").trim();

  socket.emit("room:join", { nickname, roomName }, (response) => {
    if (!response.ok) {
      joinError.textContent = response.error;
      return;
    }

    handleJoinedRoom(nickname, roomName);
  });
});

guessForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = guessInput.value.trim();
  if (!text) {
    return;
  }

  socket.emit("chat:guess", { text }, (response) => {
    if (!response.ok) {
      joinError.textContent = response.error;
      return;
    }

    guessInput.value = "";
  });
});

skipButton.addEventListener("click", () => {
  socket.emit("round:skip");
});

endGameButton.addEventListener("click", () => {
  socket.emit("game:end");
});

clearButton.addEventListener("click", () => {
  socket.emit("canvas:clear");
});

leaveButton.addEventListener("click", () => {
  leaveRoom();
});

playAgainButton.addEventListener("click", () => {
  socket.emit("game:restart");
});

modalLeaveButton.addEventListener("click", () => {
  leaveRoom();
});

colorInput.addEventListener("input", () => {
  state.color = colorInput.value;
});

sizeInput.addEventListener("input", () => {
  state.size = Number(sizeInput.value);
});

function startDraw(event) {
  if (!isMeDrawer() || state.roundStatus !== "drawing") {
    return;
  }

  event.preventDefault();
  drawing = true;
  lastPoint = pointerPosition(event);
  canvas.setPointerCapture?.(event.pointerId);
}

function moveDraw(event) {
  if (!drawing || !lastPoint || !isMeDrawer() || state.roundStatus !== "drawing") {
    return;
  }

  event.preventDefault();
  const nextPoint = pointerPosition(event);
  const stroke = {
    from: lastPoint,
    to: nextPoint,
    color: state.color,
    size: state.size
  };

  state.canvasStrokes.push(stroke);
  drawStroke(stroke);
  socket.emit("canvas:stroke", stroke);
  lastPoint = nextPoint;
}

function endDraw(event) {
  if (event?.pointerId !== undefined) {
    canvas.releasePointerCapture?.(event.pointerId);
  }
  drawing = false;
  lastPoint = null;
}

canvas.addEventListener("pointerdown", startDraw);
canvas.addEventListener("pointermove", moveDraw);
canvas.addEventListener("pointerup", endDraw);
canvas.addEventListener("pointerleave", endDraw);
canvas.addEventListener("pointercancel", endDraw);
window.addEventListener("resize", resizeCanvasForDisplay);

socket.on("connect", () => {
  state.playerId = socket.id;

  const savedNickname = sessionStorage.getItem("sketch-clash-player");
  const savedRoom = sessionStorage.getItem("sketch-clash-room");
  if (savedNickname && savedRoom) {
    socket.emit("room:join", { nickname: savedNickname, roomName: savedRoom }, (response) => {
      if (response.ok) {
        handleJoinedRoom(savedNickname, savedRoom);
      }
    });
  }
});

socket.on("room:state", (roomState) => {
  roomLabel.textContent = roomState.roomName;
  state.canvasStrokes = [...roomState.canvas];
  updatePlayers(roomState.players);
  updateRoundUI(roomState);
  redrawCanvas(state.canvasStrokes);

  if (roomState.gameStatus === "ended" && roomState.finalScoreboard?.length) {
    showGameOverModal(roomState.finalScoreboard);
  } else {
    hideGameOverModal();
  }
});

socket.on("round:choices", (options) => {
  updateChoices(options);
});

socket.on("canvas:stroke", (stroke) => {
  state.canvasStrokes.push(stroke);
  drawStroke(stroke);
});

socket.on("canvas:clear", () => {
  state.canvasStrokes = [];
  redrawCanvas(state.canvasStrokes);
});

socket.on("chat:message", (message) => {
  renderMessage(message);
});

resizeCanvasForDisplay();
