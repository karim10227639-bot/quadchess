
import http from "node:http";
import crypto from "node:crypto";

/** QuadChess: four-sided turn-based chess. Pure authoritative rules. */
export const meta = { game: "QuadChess", minPlayers: 4, maxPlayers: 4 };
const FILES = 14;
const COLORS = ["yellow", "red", "black", "blue"];
const BACK = ["r", "n", "b", "q", "k", "b", "n", "r"];
const inside = (x, y) => x >= 0 && x < FILES && y >= 0 && y < FILES;
const validSquare = (x, y) => inside(x, y) && ((x >= 3 && x <= 10) || (y >= 3 && y <= 10));
const dirs = {
  n: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  q: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]],
  k: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]
};
const idAt = (b, x, y) => b[y * FILES + x];
const setAt = (b, x, y, p) => { b[y * FILES + x] = p; };

function initialBoard() {
  const b = Array(FILES * FILES).fill(null);
  for (let x = 0; x < 8; x++) {
    const xx = x + 3;
    setAt(b, xx, 13, { type: BACK[x], owner: 0 });
    setAt(b, xx, 12, { type: "p", owner: 0 });
    setAt(b, xx, 0, { type: BACK[x], owner: 2 });
    setAt(b, xx, 1, { type: "p", owner: 2 });
  }
  for (let y = 0; y < 8; y++) {
    const yy = y + 3;
    setAt(b, 0, yy, { type: BACK[y], owner: 1 });
    setAt(b, 1, yy, { type: "p", owner: 1 });
    setAt(b, 13, yy, { type: BACK[y], owner: 3 });
    setAt(b, 12, yy, { type: "p", owner: 3 });
  }
  return b;
}

export function setup(players) {
  return {
    board: initialBoard(),
    players: [...players],
    colors: COLORS,
    turn: 0,
    mode: "ffa",
    ply: 0,
    alive: [true, true, true, true],
    lastMove: null,
    result: null
  };
}

function forward(owner) {
  return [[0, -1], [1, 0], [0, 1], [-1, 0]][owner];
}

function opponents(state, owner, other) {
  return state.mode === "teams" ? owner % 2 !== other % 2 : owner !== other;
}

function attacked(state, x, y, byOwner) {
  const b = state.board;
  for (let yy = 0; yy < FILES; yy++) {
    for (let xx = 0; xx < FILES; xx++) {
      const p = idAt(b, xx, yy);
      if (!p || p.owner !== byOwner) continue;
      const dx = x - xx, dy = y - yy, t = p.type;
      if (t === "p") {
        const [fx, fy] = forward(p.owner);
        if ((fx === 0 && Math.abs(dx) === 1 && dy === fy) || (fy === 0 && dx === fx && Math.abs(dy) === 1)) return true;
      } else if (t === "n") {
        if (dirs.n.some(([a, c]) => a === dx && c === dy)) return true;
      } else if (t === "k") {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === 1) return true;
      } else {
        for (const [sx, sy] of dirs[t] || []) {
          const aligned = sx === 0 ? dx === 0 && dy * sy > 0 : sy === 0 ? dy === 0 && dx * sx > 0 : dx * sx > 0 && dy * sy > 0 && Math.abs(dx) === Math.abs(dy);
          if (!aligned) continue;
          const steps = Math.max(Math.abs(dx), Math.abs(dy));
          let clear = true;
          for (let k = 1; k < steps; k++) {
            if (idAt(b, xx + sx * k, yy + sy * k)) { clear = false; break; }
          }
          if (clear) return true;
        }
      }
    }
  }
  return false;
}

function kingPos(state, owner) {
  for (let i = 0; i < state.board.length; i++) {
    const p = state.board[i];
    if (p && p.owner === owner && p.type === "k") return [i % FILES, Math.floor(i / FILES)];
  }
  return null;
}

function inCheck(state, owner) {
  const k = kingPos(state, owner);
  if (!k) return true;
  return state.alive.some((a, o) => a && opponents(state, owner, o) && attacked(state, k[0], k[1], o));
}

function pseudo(state, owner) {
  const out = [], b = state.board;
  const add = (x, y, nx, ny) => {
    if (!validSquare(nx, ny)) return false;
    const target = idAt(b, nx, ny);
    if (target && !opponents(state, owner, target.owner)) return false;
    if (target && target.type === "k") return false;
    out.push({ from: [x, y], to: [nx, ny] });
    return !target;
  };
  for (let y = 0; y < FILES; y++) {
    for (let x = 0; x < FILES; x++) {
      const p = idAt(b, x, y);
      if (!p || p.owner !== owner) continue;
      if (p.type === "p") {
        const [fx, fy] = forward(owner), nx = x + fx, ny = y + fy;
        if (validSquare(nx, ny) && !idAt(b, nx, ny)) {
          add(x, y, nx, ny);
          const sx = x + fx * 2, sy = y + fy * 2;
          if ((owner === 0 && y === 12) || (owner === 2 && y === 1) || (owner === 1 && x === 1) || (owner === 3 && x === 12)) {
            if (validSquare(sx, sy) && !idAt(b, sx, sy)) add(x, y, sx, sy);
          }
        }
        for (const side of [-1, 1]) {
          const cx = x + (fx === 0 ? side : fx), cy = y + (fy === 0 ? side : fy);
          if (validSquare(cx, cy)) {
            const t = idAt(b, cx, cy);
            if (t && opponents(state, owner, t.owner) && t.type !== "k") out.push({ from: [x, y], to: [cx, cy] });
          }
        }
      } else {
        for (const [dx, dy] of dirs[p.type] || []) {
          let nx = x + dx, ny = y + dy;
          while (validSquare(nx, ny)) {
            const clear = add(x, y, nx, ny);
            if (!clear || p.type === "n" || p.type === "k") break;
            nx += dx; ny += dy;
          }
        }
      }
    }
  }
  return out;
}

function simulate(state, owner, move) {
  const b = [...state.board];
  const p = idAt(b, ...move.from);
  setAt(b, ...move.from, null);
  const piece = { ...p };
  const promo = ["q", "r", "b", "n"].includes(move.promotion) ? move.promotion : "q";
  if (p.type === "p" && ((owner === 0 && move.to[1] === 0) || (owner === 2 && move.to[1] === 13) || (owner === 1 && move.to[0] === 13) || (owner === 3 && move.to[0] === 0))) {
    piece.type = promo;
  }
  setAt(b, ...move.to, piece);
  return { ...state, board: b };
}

function legalMoves(state, owner) {
  return pseudo(state, owner).filter(m => !inCheck(simulate(state, owner, m), owner));
}

function nextAlive(state, from) {
  for (let n = 1; n <= 4; n++) {
    const i = (from + n) % 4;
    if (state.alive[i]) return i;
  }
  return from;
}

function evaluate(state) {
  const active = state.alive.map((a, i) => (a ? i : -1)).filter(i => i >= 0);
  if (state.mode === "teams") {
    const teams = active.map(i => i % 2);
    if (new Set(teams).size === 1) return { over: true, winnerTeam: teams[0], winner: null };
  } else if (active.length <= 1) {
    return { over: true, winner: active[0] ?? null };
  }
  return { over: false };
}

export function validateAction(state, playerId, action) {
  const owner = state.players.indexOf(playerId);
  if (owner < 0 || !state.alive[owner]) return { ok: false, error: "You are not an active player." };
  if (action?.type === "mode") {
    if (owner !== 0 || state.ply !== 0) return { ok: false, error: "Only the room creator can choose the mode before the first move." };
    if (!["teams", "ffa"].includes(action.mode)) return { ok: false, error: "Choose 2v2 or free-for-all." };
    return { ok: true };
  }
  if (state.result?.over) return { ok: false, error: "The game has ended." };
  if (owner !== state.turn) return { ok: false, error: "Wait for your turn." };
  const f = action?.from, t = action?.to;
  if (!Array.isArray(f) || !Array.isArray(t) || f.length !== 2 || t.length !== 2 || ![...f, ...t].every(Number.isInteger)) {
    return { ok: false, error: "Invalid move coordinates." };
  }
  if (!legalMoves(state, owner).some(m => m.from[0] === f[0] && m.from[1] === f[1] && m.to[0] === t[0] && m.to[1] === t[1])) {
    return { ok: false, error: "That move is not legal." };
  }
  return { ok: true };
}

export function applyAction(state, playerId, action) {
  const owner = state.players.indexOf(playerId);
  if (action.type === "mode") return { ...state, mode: action.mode };
  const next = simulate(state, owner, action);
  const captured = idAt(state.board, ...action.to);
  const alive = [...state.alive];
  const ply = state.ply + 1;
  for (let n = 1; n <= 4; n++) {
    const candidate = (owner + n) % 4;
    if (!alive[candidate]) continue;
    if (legalMoves({ ...next, alive }, candidate).length === 0) {
      alive[candidate] = false;
      const b = [...next.board];
      for (let i = 0; i < b.length; i++) if (b[i]?.owner === candidate) b[i] = null;
      next.board = b;
    }
  }
  const interim = {
    ...next,
    alive,
    turn: nextAlive({ ...next, alive }, owner),
    ply,
    lastMove: { from: action.from, to: action.to, owner, captured: captured ? captured.owner : null }
  };
  return { ...interim, result: evaluate(interim) };
}

export function isGameOver(state) {
  return state.result?.over ? state.result : { over: false };
}

export function viewFor(state, playerId) {
  const you = state.players.indexOf(playerId);
  return {
    board: state.board,
    players: state.players.map((id, i) => ({ id, seat: i, color: COLORS[i], alive: state.alive[i], connected: true, team: i % 2 })),
    you, turn: state.turn, mode: state.mode, ply: state.ply, yourTurn: you === state.turn,
    lastMove: state.lastMove,
    inCheck: state.alive.map((a, i) => (a ? inCheck(state, i) : false)),
    legal: you === state.turn ? legalMoves(state, you) : [],
    result: state.result
  };
}

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>QuadChess</title>
<style>
:root { --board-size: min(92vw, 88vh, 1020px); }
* { box-sizing: border-box; }
body { margin: 0; padding: 12px; font-family: system-ui, -apple-system, sans-serif; background: #14171c; color: #f3f4f6; }
.app { max-width: 1280px; margin: 0 auto; display: flex; flex-direction: column; gap: 10px; }
.topbar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; }
.controls { display: flex; flex-wrap: wrap; gap: 8px; }
button, select { padding: 8px 12px; border-radius: 6px; border: 1px solid #374151; background: #1f2937; color: #f9fafb; font-size: 14px; cursor: pointer; }
button:disabled { opacity: .45; cursor: not-allowed; }
.muted { color: #9ca3af; font-size: 13px; }
.status { font-size: 16px; font-weight: 600; }
.board-wrap { display: flex; justify-content: center; align-items: center; width: 100%; }
#board { display: grid; grid-template-columns: repeat(14, 1fr); grid-template-rows: repeat(14, 1fr); width: var(--board-size); height: var(--board-size); aspect-ratio: 1 / 1; }
.sq { display: grid; place-items: center; padding: 0; border: 0; border-radius: 0; background: transparent; font-size: calc(var(--board-size) / 18.5); line-height: 1; cursor: pointer; }
.sq.out { background: transparent; cursor: default; }
.sq.light { background: #e8d5b5; }
.sq.dark { background: #9c7248; }
.sq.last-from { box-shadow: inset 0 0 0 999px rgba(250, 204, 21, .28); }
.sq.last-to { box-shadow: inset 0 0 0 999px rgba(250, 204, 21, .48); }
.sq.sel { outline: 3px solid #22c55e; outline-offset: -3px; }
.sq.target { box-shadow: inset 0 0 0 4px rgba(34, 197, 94, .85); }
.sq.capture { box-shadow: inset 0 0 0 4px rgba(239, 68, 68, .9); }
.sq.in-check { box-shadow: inset 0 0 0 4px #dc2626; }
.piece { user-select: none; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, .45)); }
.p0 { color: #facc15; } .p1 { color: #ef4444; } .p2 { color: #111827; } .p3 { color: #3b82f6; }
.seats { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
.seat { padding: 8px 10px; border-radius: 8px; background: #1f2937; border: 1px solid #374151; }
.seat.active { border-color: #22c55e; }
.seat.in-check { border-color: #ef4444; }
.seatHead { display: flex; justify-content: space-between; font-weight: 600; }
.message { margin: 0; font-size: 14px; color: #d1d5db; }
.message.error { color: #f87171; }
@media (max-width: 768px) { :root { --board-size: min(96vw, 72vh); } }
</style>
</head>
<body>
<main class="app">
  <header class="topbar">
    <div>
      <strong id="roomlabel">ROOM</strong>
      <div id="meta" class="muted">Connecting…</div>
    </div>
    <div class="controls">
      <select id="mode" aria-label="Game mode">
        <option value="ffa">Free-for-All</option>
        <option value="teams">2v2 Teams</option>
      </select>
      <button id="setmode" type="button">Set Mode</button>
      <button id="copy" type="button">Copy Link</button>
      <button id="reset" type="button">Reset</button>
    </div>
  </header>
  <div id="status" class="status">Connecting…</div>
  <section class="board-wrap"><div id="board" aria-label="QuadChess board"></div></section>
  <section id="seats" class="seats"></section>
  <p id="message" class="message"></p>
</main>
<script>
const params = new URLSearchParams(location.search);
const localMode = params.get("local") === "1";
const safeParseJSON = (raw, fallback) => { try { return JSON.parse(raw); } catch { return fallback; } };

let localRoom = localStorage.getItem("quadchess:localRoom");
if (localMode && !localRoom) { localRoom = crypto.randomUUID().slice(0, 8); localStorage.setItem("quadchess:localRoom", localRoom); }
let onlineRoom = localStorage.getItem("quadchess:onlineRoom");
if (!onlineRoom) { onlineRoom = crypto.randomUUID().slice(0, 8); localStorage.setItem("quadchess:onlineRoom", onlineRoom); }

const room = params.get("room") || (localMode ? "local-" + localRoom : onlineRoom);
const boardEl = document.querySelector("#board"), statusEl = document.querySelector("#status"), metaEl = document.querySelector("#meta");
const seatsEl = document.querySelector("#seats"), messageEl = document.querySelector("#message"), modeEl = document.querySelector("#mode");
const roomLabelEl = document.querySelector("#roomlabel"), setModeBtn = document.querySelector("#setmode");

const glyph = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const names = ["Yellow · South", "Red · West", "Black · North", "Blue · East"];
const colorNames = ["Yellow", "Red", "Black", "Blue"];
const sockets = [], retries = [];
let last = null, selected = null;

function ids() {
  if (!localMode) {
    let id = localStorage.getItem("quadchess:player");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("quadchess:player", id); }
    return [id];
  }
  let saved = safeParseJSON(localStorage.getItem("quadchess:localPlayers"), null);
  if (!Array.isArray(saved) || saved.length !== 4 || saved.some(x => typeof x !== "string" || !x)) {
    saved = Array.from({ length: 4 }, () => crypto.randomUUID());
    localStorage.setItem("quadchess:localPlayers", JSON.stringify(saved));
  }
  return saved;
}
const playerIds = ids();

function send(data, seat = last?.view?.turn ?? 0) {
  let socketIndex = 0;
  if (localMode) {
    const playerIdForSeat = last?.view?.players?.[seat]?.id;
    const found = playerIds.indexOf(playerIdForSeat);
    socketIndex = found >= 0 ? found : seat;
  }
  const ws = sockets[socketIndex];
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

function connectOne(id, index) {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(proto + "//" + location.host + "/ws/" + encodeURIComponent(room));
  sockets[index] = ws;
  retries[index] = retries[index] ?? 0;

  ws.addEventListener("open", () => {
    retries[index] = 0;
    ws.send(JSON.stringify({ type: "join", playerId: id }));
  });

  ws.addEventListener("message", e => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === "state") {
      const changed = !last || last.status !== m.status || last.view?.ply !== m.view?.ply || last.view?.mode !== m.view?.mode || last.view?.turn !== m.view?.turn;
      if (!localMode || m.view?.yourTurn || changed) { last = m; selected = null; }
      render(last);
    } else if (m.type === "error" && messageEl) {
      messageEl.textContent = m.error;
      messageEl.classList.add("error");
    }
  });

  ws.addEventListener("close", () => {
    if (statusEl) statusEl.textContent = "Disconnected — reconnecting…";
    const delay = Math.min(1000 * 2 ** retries[index]++, 20000);
    setTimeout(() => connectOne(id, index), delay);
  });
}

function getYouSeat(msg, view) {
  if (typeof view?.you === "number" && view.you >= 0) return view.you;
  if (typeof msg?.you === "number" && msg.you >= 0) return msg.you;
  if (typeof msg?.you === "string" && Array.isArray(view?.players)) return view.players.findIndex(p => p.id === msg.you);
  return -1;
}

function render(msg) {
  if (!msg) return;
  const { status, view, result, connected = 0, seats = [] } = msg;
  const you = getYouSeat(msg, view);

  if (metaEl && !localMode) metaEl.textContent = connected + " connected · " + seats.length + "/4 seated";
  if (roomLabelEl && !localMode) roomLabelEl.textContent = "ROOM " + room.toUpperCase();
  if (modeEl) modeEl.value = view?.mode || "ffa";
  if (setModeBtn) setModeBtn.disabled = you !== 0 || (view?.ply ?? 0) > 0;

  if (statusEl) {
    if (status === "waiting") statusEl.textContent = "Waiting for players · " + seats.length + "/4 joined";
    else if (status === "over") statusEl.textContent = view?.mode === "teams" ? ("Game over · " + (result?.winnerTeam === 0 ? "Yellow + Black" : "Red + Blue") + " win") : ("Game over · " + (colorNames[result?.winner] ?? "Draw") + " wins");
    else statusEl.textContent = view?.yourTurn ? "Your turn" : "Waiting for the next move";
  }

  if (seatsEl) {
    seatsEl.innerHTML = "";
    for (let i = 0; i < 4; i++) {
      const s = seats[i], v = view?.players?.[i], checked = Boolean(view?.inCheck?.[i]);
      const el = document.createElement("div");
      el.className = "seat" + (view?.turn === i && status === "playing" ? " active" : "") + (checked ? " in-check" : "");
      el.innerHTML = "<div class='seatHead'><span>" + names[i] + "</span><span>" + (v?.alive === false ? "Eliminated" : s ? "Joined" : "Waiting") + "</span></div><small>" + (i === you ? "You · " : "") + (view?.mode === "teams" ? (i % 2 === 0 ? "Team A" : "Team B") : "Independent") + (checked ? " · CHECK" : "") + "</small>";
      seatsEl.append(el);
    }
  }

  if (boardEl) {
    boardEl.innerHTML = "";
    const legal = view?.legal || [], lastMove = view?.lastMove;
    for (let y = 0; y < 14; y++) {
      for (let x = 0; x < 14; x++) {
        const cell = document.createElement("button");
        cell.type = "button";
        const piece = view?.board?.[y * 14 + x];
        cell.className = "sq";
        if (!((x >= 3 && x <= 10) || (y >= 3 && y <= 10))) {
          cell.classList.add("out"); cell.disabled = true; boardEl.append(cell); continue;
        }
        cell.classList.add((x + y) % 2 === 0 ? "light" : "dark");
        if (lastMove?.from?.[0] === x && lastMove?.from?.[1] === y) cell.classList.add("last-from");
        if (lastMove?.to?.[0] === x && lastMove?.to?.[1] === y) cell.classList.add("last-to");
        if (piece?.type === "k" && view?.inCheck?.[piece.owner]) cell.classList.add("in-check");
        if (selected && selected[0] === x && selected[1] === y) cell.classList.add("sel");
        if (legal.some(m => m.from[0] === selected?.[0] && m.from[1] === selected?.[1] && m.to[0] === x && m.to[1] === y)) {
          cell.classList.add(piece ? "capture" : "target");
        }
        if (piece) {
          const span = document.createElement("span");
          span.className = "piece p" + piece.owner;
          span.textContent = glyph[piece.type];
          cell.append(span);
        }
        cell.disabled = status !== "playing" || (!localMode && !view?.yourTurn);
        cell.addEventListener("click", () => onSquare(x, y));
        boardEl.append(cell);
      }
    }
  }

  if (messageEl) {
    if (status === "waiting") messageEl.textContent = "Share the invite link with three friends. All four seats are needed to start.";
    else if (status === "over") messageEl.textContent = "The match is complete. Start a new game to play again.";
    else messageEl.textContent = view?.yourTurn ? (view?.inCheck?.[you] ? "You are in check — move your king or block/capture the threat." : "Select one of your pieces, then choose a highlighted destination.") : "Waiting for another player to finish their move.";
    messageEl.classList.remove("error");
  }
}

function onSquare(x, y) {
  if (!last?.view) return;
  const v = last.view, p = v.board[y * 14 + x];
  if (selected) {
    const m = (v.legal || []).find(a => a.from[0] === selected[0] && a.from[1] === selected[1] && a.to[0] === x && a.to[1] === y);
    if (m) { send({ type: "action", action: m }, localMode ? v.turn : v.you); selected = null; return; }
  }
  selected = (p && p.owner === v.turn && (localMode || v.yourTurn)) ? [x, y] : null;
  render(last);
}

document.querySelector("#copy")?.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(location.href); if (messageEl) messageEl.textContent = "Invite link copied."; }
  catch { if (messageEl) messageEl.textContent = location.href; }
});
document.querySelector("#reset")?.addEventListener("click", () => { send({ type: "reset" }, 0); selected = null; });
setModeBtn?.addEventListener("click", () => { if (modeEl) send({ type: "action", action: { type: "mode", mode: modeEl.value } }, 0); });

if (localMode) {
  if (metaEl) metaEl.textContent = "Local pass-and-play · all four seats on this device";
  if (roomLabelEl) roomLabelEl.textContent = "LOCAL GAME";
}
playerIds.forEach((id, i) => connectOne(id, i));
</script>
</body>
</html>`;

function decodeFrame(buf) {
  if (buf.length < 2) return null;
  const fin = (buf[0] & 0x80) !== 0;
  const opcode = buf[0] & 0x0f;
  let len = buf[1] & 0x7f;
  const masked = (buf[1] & 0x80) !== 0;
  let offset = 2;
  if (len === 126) { if (buf.length < 4) return null; len = buf.readUInt16BE(2); offset = 4; }
  else if (len === 127) { if (buf.length < 10) return null; len = Number(buf.readBigUInt64BE(2)); offset = 10; }
  const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
  if (masked) offset += 4;
  if (buf.length < offset + len) return null;
  const payload = Buffer.from(buf.subarray(offset, offset + len));
  if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i % 4];
  return { fin, opcode, payload, totalBytes: offset + len };
}

function encodeFrame(text) {
  const data = Buffer.from(text, "utf8");
  if (data.length < 126) return Buffer.concat([Buffer.from([0x81, data.length]), data]);
  if (data.length < 65536) {
    const header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126; header.writeUInt16BE(data.length, 2);
    return Buffer.concat([header, data]);
  }
  const header = Buffer.alloc(10);
  header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(data.length), 2);
  return Buffer.concat([header, data]);
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(HTML);
});

const rooms = new Map();
const getRoom = name => {
  if (!rooms.has(name)) rooms.set(name, { players: [], clients: new Map(), state: null, status: "waiting" });
  return rooms.get(name);
};

function broadcast(room) {
  const seats = room.players.map(id => ({ id }));
  const connected = room.clients.size;
  const result = room.state ? isGameOver(room.state) : null;
  for (const [sock, playerId] of room.clients.entries()) {
    if (sock.destroyed) continue;
    const view = room.state ? viewFor(room.state, playerId) : null;
    sock.write(encodeFrame(JSON.stringify({ type: "state", status: room.status, you: playerId, connected, seats, result, view })));
  }
}

server.on("upgrade", (req, socket) => {
  const match = (req.url || "").match(/^\/ws\/([^/?#]+)/);
  const key = req.headers["sec-websocket-key"];
  if (!match || !key) { socket.destroy(); return; }

  const accept = crypto.createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");

  const room = getRoom(decodeURIComponent(match[1]));
  let buffer = Buffer.alloc(0);

  const cleanup = () => { room.clients.delete(socket); broadcast(room); };

  socket.on("data", chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const frame = decodeFrame(buffer);
      if (!frame) break;
      buffer = buffer.subarray(frame.totalBytes);
      if (frame.opcode === 0x8) { socket.end(Buffer.from([0x88, 0x00])); cleanup(); return; }
      if (frame.opcode === 0x9) { socket.write(Buffer.concat([Buffer.from([0x8a, frame.payload.length]), frame.payload])); continue; }
      if (frame.opcode !== 0x1) continue;

      let msg;
      try { msg = JSON.parse(frame.payload.toString("utf8")); } catch { continue; }

      if (msg.type === "join" && typeof msg.playerId === "string" && msg.playerId) {
        room.clients.set(socket, msg.playerId);
        if (!room.players.includes(msg.playerId) && room.players.length < 4) room.players.push(msg.playerId);
        if (room.players.length === 4 && !room.state) { room.state = setup(room.players); room.status = "playing"; }
        broadcast(room);
      } else if (msg.type === "reset") {
        if (room.players.length === 4) { room.state = setup(room.players); room.status = "playing"; }
        else { room.state = null; room.status = "waiting"; }
        broadcast(room);
      } else if (msg.type === "action") {
        const playerId = room.clients.get(socket);
        if (!room.state || !playerId) continue;
        const check = validateAction(room.state, playerId, msg.action);
        if (!check.ok) { socket.write(encodeFrame(JSON.stringify({ type: "error", error: check.error }))); continue; }
        room.state = applyAction(room.state, playerId, msg.action);
        if (isGameOver(room.state).over) room.status = "over";
        broadcast(room);
      }
    }
  });

  socket.on("close", cleanup);
  socket.on("error", cleanup);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`QuadChess running on port ${PORT}`);
});