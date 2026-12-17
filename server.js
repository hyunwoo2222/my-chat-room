
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "space1234";

app.use(express.static(__dirname));

let hostId = null;
let roomOpen = true;

const members = new Map();
const pending = new Map();

function isHost(socket) {
  return socket.id === hostId;
}

function updateMembers() {
  io.emit("membersUpdate", Array.from(members.values()));
}

function updatePending() {
  if (!hostId) return;

  io.to(hostId).emit(
    "pendingUpdate",
    Array.from(pending.entries()).map(([id, user]) => ({
      id,
      nickname: user.nickname
    }))
  );
}

io.on("connection", (socket) => {

  // 방장 입장
  socket.on("hostLogin", (password) => {
    if (!roomOpen) {
      socket.emit("errorMessage", "이미 닫힌 채팅방입니다.");
      return;
    }

    if (password !== ADMIN_PASSWORD) {
      socket.emit("errorMessage", "방장 암호가 틀렸습니다.");
      return;
    }

    if (hostId && hostId !== socket.id) {
      socket.emit("errorMessage", "이미 방장이 입장해 있습니다.");
      return;
    }

    hostId = socket.id;
    members.set(socket.id, {
      nickname: "방장",
      isHost: true
    });

    socket.emit("hostAccepted");
    updateMembers();
    updatePending();
  });

  // 일반 사용자 입장 요청
  socket.on("requestJoin", (nickname) => {
    if (!roomOpen) {
      socket.emit("errorMessage", "채팅방이 닫혔습니다.");
      return;
    }

    if (!hostId || !io.sockets.sockets.has(hostId)) {
      socket.emit("errorMessage", "방장이 먼저 입장해야 합니다.");
      return;
    }

    if (typeof nickname !== "string") return;

    nickname = nickname.trim().slice(0, 15);

    if (!nickname) {
      socket.emit("errorMessage", "닉네임을 입력해 주세요.");
      return;
    }

    pending.set(socket.id, { nickname });

    socket.emit("waiting");
    updatePending();
  });

  // 방장이 입장 수락
  socket.on("approveUser", (userId) => {
    if (!isHost(socket)) return;

    const user = pending.get(userId);
    const target = io.sockets.sockets.get(userId);

    if (!user || !target || !roomOpen) return;

    pending.delete(userId);

    members.set(userId, {
      nickname: user.nickname,
      isHost: false
    });

    target.emit("joinAccepted");
    updatePending();
    updateMembers();
  });

  // 방장이 입장 거절
  socket.on("rejectUser", (userId) => {
    if (!isHost(socket)) return;

    const target = io.sockets.sockets.get(userId);

    pending.delete(userId);

    if (target) {
      target.emit("joinRejected");
    }

    updatePending();
  });

  // 메시지 전송
  socket.on("sendMessage", (message) => {
    if (!members.has(socket.id)) return;
    if (typeof message !== "string") return;

    message = message.trim().slice(0, 1000);
    if (!message) return;

    const user = members.get(socket.id);

    io.emit("newMessage", {
      nickname: user.nickname,
      message,
      isHost: user.isHost,
      time: new Date().toLocaleTimeString("ko-KR", {
        hour: "2-digit",
        minute: "2-digit"
      })
    });
  });

  // 방 닫기
  socket.on("closeRoom", () => {
    if (!isHost(socket)) return;

    roomOpen = false;

    io.emit("roomClosed");
    io.disconnectSockets(true);

    members.clear();
    pending.clear();
    hostId = null;
  });

  // 연결 종료
  socket.on("disconnect", () => {
    if (socket.id === hostId) {
      hostId = null;
    }

    members.delete(socket.id);
    pending.delete(socket.id);

    updateMembers();
    updatePending();
  });

});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Space X server running on port ${PORT}`);
});
