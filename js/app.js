import { firebaseConfig } from "../config/firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getDatabase,
  ref,
  push,
  set,
  update,
  remove,
  onValue,
  onChildAdded,
  onDisconnect,
  serverTimestamp,
  query,
  limitToLast
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";

const isConfigMissing =
  !firebaseConfig.apiKey ||
  firebaseConfig.apiKey === "SUA_API_KEY" ||
  !firebaseConfig.databaseURL ||
  firebaseConfig.databaseURL.includes("SEU_PROJETO");

const configWarning = document.getElementById("config-warning");
if (isConfigMissing) {
  configWarning.classList.remove("hidden");
}

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

// Referências de DOM
const joinScreen = document.getElementById("join-screen");
const lobbyApp = document.getElementById("lobby-app");
const joinForm = document.getElementById("join-form");
const nicknameInput = document.getElementById("nickname");
const roleSelect = document.getElementById("role");
const roomCodeInput = document.getElementById("room-code");

const displayRoom = document.getElementById("display-room");
const copyRoomBtn = document.getElementById("copy-room-btn");
const matchBanner = document.getElementById("match-banner");
const matchStatusText = document.getElementById("match-status-text");
const readyCounter = document.getElementById("ready-counter");
const playersList = document.getElementById("players-list");
const readyBtn = document.getElementById("ready-btn");
const leaveBtn = document.getElementById("leave-btn");

const userBadge = document.getElementById("user-badge");
const messagesContainer = document.getElementById("messages-container");
const chatForm = document.getElementById("chat-form");
const messageInput = document.getElementById("message-input");
const quickButtons = document.querySelectorAll(".quick-btn");

// Estado local da sessão
let currentUser = null;
let currentRoom = null;
let playerRef = null;
let messagesRef = null;
let unsubscribePlayers = null;
let unsubscribeMessages = null;
let isReady = false;

function sanitizeRoomCode(raw) {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  return cleaned || "SQUAD-01";
}

function formatTime(timestamp) {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function sendSystemMessage(text) {
  if (!messagesRef) return;
  push(messagesRef, {
    type: "system",
    text,
    timestamp: serverTimestamp()
  });
}

function sendChatMessage(text) {
  const cleanText = text.trim();
  if (!cleanText || !messagesRef || !currentUser) return;

  push(messagesRef, {
    type: "chat",
    senderId: currentUser.id,
    senderName: currentUser.name,
    senderRole: currentUser.role,
    text: cleanText,
    timestamp: serverTimestamp()
  });
}

function renderPlayers(playersObj) {
  playersList.innerHTML = "";
  const entries = playersObj ? Object.entries(playersObj) : [];
  let readyCount = 0;

  entries.forEach(([id, player]) => {
    if (player.ready) readyCount++;

    const li = document.createElement("li");
    li.className = `player-item ${player.ready ? "is-ready" : ""}`;

    const infoDiv = document.createElement("div");
    infoDiv.className = "player-info";

    const nameSpan = document.createElement("span");
    nameSpan.className = "player-name";
    nameSpan.textContent = id === currentUser?.id ? `${player.name} (Você)` : player.name;

    const roleSpan = document.createElement("span");
    roleSpan.className = "player-role";
    roleSpan.textContent = player.role;

    infoDiv.appendChild(nameSpan);
    infoDiv.appendChild(roleSpan);

    const statusSpan = document.createElement("span");
    statusSpan.className = `player-status ${player.ready ? "status-ready" : "status-waiting"}`;
    statusSpan.textContent = player.ready ? "PRONTO" : "AGUARDANDO";

    li.appendChild(infoDiv);
    li.appendChild(statusSpan);
    playersList.appendChild(li);
  });

  const total = entries.length;
  readyCounter.textContent = `${readyCount}/${total} prontos`;

  if (total > 0 && readyCount === total) {
    matchBanner.classList.remove("waiting");
    matchBanner.classList.add("all-ready");
    matchStatusText.textContent = "TODOS PRONTOS! Iniciando partida...";
  } else {
    matchBanner.classList.remove("all-ready");
    matchBanner.classList.add("waiting");
    matchStatusText.textContent = "Aguardando jogadores prontos...";
  }
}

function renderMessage(msg) {
  const div = document.createElement("div");

  if (msg.type === "system") {
    div.className = "msg system";
    div.textContent = msg.text;
  } else {
    const isSelf = msg.senderId === currentUser?.id || msg.senderName === currentUser?.name;
    div.className = `msg ${isSelf ? "self" : "other"}`;

    const meta = document.createElement("div");
    meta.className = "msg-meta";

    const author = document.createElement("span");
    author.className = "msg-author";
    author.textContent = msg.senderName;

    const role = document.createElement("span");
    role.className = "msg-role";
    role.textContent = msg.senderRole || "Jogador";

    const time = document.createElement("span");
    time.className = "msg-time";
    time.textContent = formatTime(msg.timestamp);

    meta.appendChild(author);
    meta.appendChild(role);
    meta.appendChild(time);

    const textEl = document.createElement("div");
    textEl.className = "msg-text";
    textEl.textContent = msg.text;

    div.appendChild(meta);
    div.appendChild(textEl);
  }

  messagesContainer.appendChild(div);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

async function joinRoom(name, role, roomCode) {
  currentRoom = roomCode;
  isReady = false;
  updateReadyButtonUI();

  const playersRef = ref(db, `rooms/${currentRoom}/players`);
  messagesRef = ref(db, `rooms/${currentRoom}/messages`);

  // Cria entrada única para este jogador na sala
  playerRef = push(playersRef);
  currentUser = {
    id: playerRef.key,
    name,
    role
  };

  // Remove automaticamente o jogador do Realtime Database caso ele feche a aba
  onDisconnect(playerRef).remove();

  await set(playerRef, {
    name,
    role,
    ready: false,
    joinedAt: serverTimestamp()
  });

  // Atualiza UI
  displayRoom.textContent = currentRoom;
  userBadge.textContent = `${name} • ${role}`;
  messagesContainer.innerHTML = "";
  joinScreen.classList.add("hidden");
  lobbyApp.classList.remove("hidden");

  // Escuta jogadores online em tempo real
  unsubscribePlayers = onValue(playersRef, (snapshot) => {
    renderPlayers(snapshot.val());
  });

  // Escuta últimas 60 mensagens da sala em tempo real
  const recentMessagesQuery = query(messagesRef, limitToLast(60));
  unsubscribeMessages = onChildAdded(recentMessagesQuery, (snapshot) => {
    renderMessage(snapshot.val());
  });

  sendSystemMessage(`${name} (${role}) entrou na sala.`);
  messageInput.focus();
}

function updateReadyButtonUI() {
  if (isReady) {
    readyBtn.classList.add("active");
    readyBtn.textContent = "PRONTO! (CLIQUE PARA CANCELAR)";
  } else {
    readyBtn.classList.remove("active");
    readyBtn.textContent = "MARCAR COMO PRONTO";
  }
}

async function leaveRoom() {
  if (currentUser && messagesRef) {
    sendSystemMessage(`${currentUser.name} saiu da sala.`);
  }
  if (playerRef) {
    await onDisconnect(playerRef).cancel();
    await remove(playerRef);
  }
  if (unsubscribePlayers) unsubscribePlayers();
  if (unsubscribeMessages) unsubscribeMessages();

  currentUser = null;
  currentRoom = null;
  playerRef = null;
  messagesRef = null;
  isReady = false;

  lobbyApp.classList.add("hidden");
  joinScreen.classList.remove("hidden");
}

// Eventos
joinForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (isConfigMissing) {
    alert("Primeiro cole suas credenciais do Firebase no arquivo app.js.");
    return;
  }

  const name = nicknameInput.value.trim();
  const role = roleSelect.value;
  const room = sanitizeRoomCode(roomCodeInput.value);

  if (!name) return;

  try {
    await joinRoom(name, role, room);
  } catch (err) {
    console.error("Erro ao conectar no Firebase:", err);
    alert("Erro ao conectar no Realtime Database. Verifique o firebaseConfig e as regras do banco.");
  }
});

chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  sendChatMessage(messageInput.value);
  messageInput.value = "";
  messageInput.focus();
});

quickButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    sendChatMessage(btn.dataset.msg);
  });
});

readyBtn.addEventListener("click", async () => {
  if (!playerRef || !currentUser) return;
  isReady = !isReady;
  updateReadyButtonUI();
  await update(playerRef, { ready: isReady });
  sendSystemMessage(
    isReady
      ? `${currentUser.name} está PRONTO para a partida.`
      : `${currentUser.name} cancelou o status de pronto.`
  );
});

leaveBtn.addEventListener("click", leaveRoom);

copyRoomBtn.addEventListener("click", async () => {
  if (!currentRoom) return;
  try {
    await navigator.clipboard.writeText(currentRoom);
    copyRoomBtn.textContent = "Copiado!";
    setTimeout(() => (copyRoomBtn.textContent = "Copiar"), 1500);
  } catch {
    alert(`Código da sala: ${currentRoom}`);
  }
});