// Harbor Cup — Lantern League Soccer
// An original 5-a-side night match under harbor floodlights.
// You coach the Harbor Teal boots on the pitch: WASD/arrows move the
// ringed player, Shift sprints, Space shoots toward the mouse (or the
// far goal), X passes to the best-placed teammate. Ninety game minutes
// run in about two and a half real minutes; most goals lifts the cup.

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");

// Logical stage. Everything is drawn in these coordinates and scaled
// to fit the window, so screenshots and play look identical anywhere.
const W = 1280;
const H = 720;
const PITCH = { x: 96, y: 118, w: 1088, h: 512 };
const GOAL_H = 132; // goal mouth height, centred on each short side
const MATCH_SECONDS = 150; // real seconds for a 90-minute match

const TEAL = { name: "HARBOR", short: "HAR", shirt: "#12b5a5", trim: "#eafffb", shorts: "#0b3b4a", skin: ["#f2c79b", "#c98a5e", "#8a5a3b", "#f7d7b5", "#a96f47"] };
const EMBER = { name: "EMBER", short: "EMB", shirt: "#ff7a3c", trim: "#2b1408", shorts: "#3a1c10", skin: ["#e8b088", "#f2c79b", "#7c4a2d", "#d99c6c", "#f7d7b5"] };

// Formation spots as fractions of the pitch, defending the left goal.
// The Ember side mirrors them. Index 0 is always the goalkeeper.
const FORMATION = [
  { x: 0.045, y: 0.50, role: "GK" },
  { x: 0.24, y: 0.26, role: "DF" },
  { x: 0.24, y: 0.74, role: "DF" },
  { x: 0.44, y: 0.50, role: "MF" },
  { x: 0.62, y: 0.42, role: "FW" },
];

const params = new URLSearchParams(location.search);
const shot = params.get("shot");

let mode = "title"; // title | play | goal | fulltime
let players = [];
let ball = null;
let score = [0, 0];
let clock = 0; // game minutes, 0..90
let lastScorer = -1;
let modeTimer = 0;
let banner = "";
let confetti = [];
let crowd = [];
let mouse = { x: W * 0.8, y: H / 2 };
const keys = new Set();
let controlled = null;
let kickoffTeam = 0;
let whistle = 0;

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCrowd() {
  const rnd = mulberry(20261208);
  crowd = [];
  const palette = ["#ffd166", "#8ecae6", "#f4f1de", "#e07a5f", "#81b29a", "#f2cc8f", "#a8dadc"];
  for (let i = 0; i < 1500; i++) {
    const top = rnd() < 0.62;
    crowd.push({
      x: 24 + rnd() * (W - 48),
      y: top ? 58 + rnd() * 46 : H - 52 + rnd() * 38,
      r: 2.4 + rnd() * 2.6,
      c: palette[Math.floor(rnd() * palette.length)],
      bob: rnd() * Math.PI * 2,
    });
  }
}

function homeSpot(team, i) {
  const f = FORMATION[i];
  const fx = team === 0 ? f.x : 1 - f.x;
  return { x: PITCH.x + fx * PITCH.w, y: PITCH.y + f.y * PITCH.h };
}

function makePlayers() {
  players = [];
  for (let team = 0; team < 2; team++) {
    for (let i = 0; i < FORMATION.length; i++) {
      const s = homeSpot(team, i);
      players.push({
        team, idx: i, role: FORMATION[i].role,
        x: s.x, y: s.y, vx: 0, vy: 0,
        face: team === 0 ? 0 : Math.PI,
        runPhase: Math.random() * 6,
        kickCool: 0, celebrate: 0,
      });
    }
  }
}

function resetKickoff(conceded) {
  makePlayers();
  ball = { x: W / 2, y: PITCH.y + PITCH.h / 2, vx: 0, vy: 0, spin: 0, trail: [] };
  // The team that conceded (or Harbor at the start) takes the kickoff:
  // nudge its forward onto the centre spot.
  const taker = players.find((p) => p.team === conceded && p.role === "FW");
  if (taker) { taker.x = W / 2 - (conceded === 0 ? 26 : -26); taker.y = ball.y; }
  controlled = players.find((p) => p.team === 0 && p.role === "MF");
  confetti = [];
}

function startMatch() {
  score = [0, 0];
  clock = 0;
  kickoffTeam = 0;
  resetKickoff(0);
  mode = "play";
  banner = "";
  say("Kickoff. Harbor in teal attack right.");
}

function say(text) { if (statusEl) statusEl.textContent = text; }

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// --- sound: tiny synthesized whistle / kick / cheer, no audio files ---
let audioCtx = null;
function beep(freq, dur, type = "sine", gain = 0.05, slide = 0) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(t); osc.stop(t + dur);
  } catch { /* sound is decoration; never break the match */ }
}
const sKick = () => beep(150, 0.09, "triangle", 0.08, -70);
const sPost = () => beep(880, 0.18, "square", 0.03);
const sWhistle = (n = 1) => { for (let i = 0; i < n; i++) setTimeout(() => beep(2350, 0.22, "square", 0.025), i * 300); };
const sCheer = () => { beep(523, 0.5, "triangle", 0.06); setTimeout(() => beep(659, 0.5, "triangle", 0.06), 140); setTimeout(() => beep(784, 0.8, "triangle", 0.07), 300); };

// --- input ---
addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
  if (mode === "title" && (k === "enter" || k === " ")) startMatch();
  else if (mode === "fulltime" && (k === "enter" || k === "r")) startMatch();
  else if (mode === "play" && k === " ") shoot();
  else if (mode === "play" && k === "x") pass();
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener("pointermove", (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = ((e.clientX - r.left) / r.width) * W;
  mouse.y = ((e.clientY - r.top) / r.height) * H;
});
canvas.addEventListener("pointerdown", () => {
  if (mode === "title" || mode === "fulltime") startMatch();
  else if (mode === "play") shoot();
});

function nearestTeammate(p) {
  let best = null, bd = 1e9;
  for (const q of players) {
    if (q.team !== p.team || q === p || q.role === "GK") continue;
    const d = dist(p, q) + (q.x < p.x && p.team === 0 ? 160 : 0);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

function kick(p, tx, ty, power) {
  const dx = tx - ball.x, dy = ty - ball.y;
  const d = Math.hypot(dx, dy) || 1;
  ball.vx = (dx / d) * power;
  ball.vy = (dy / d) * power;
  p.kickCool = 0.35;
  p.face = Math.atan2(dy, dx);
  sKick();
}

function shoot() {
  if (!controlled || dist(controlled, ball) > 46) return;
  // Aim at the mouse when it is in the attacking half, else pick a corner.
  const goalX = PITCH.x + PITCH.w;
  const aimY = mouse.x > W / 2 ? clamp(mouse.y, PITCH.y + PITCH.h / 2 - GOAL_H / 2 + 12, PITCH.y + PITCH.h / 2 + GOAL_H / 2 - 12)
    : PITCH.y + PITCH.h / 2 + (ball.y < PITCH.y + PITCH.h / 2 ? 44 : -44);
  kick(controlled, goalX + 30, aimY, 760);
}

function pass() {
  if (!controlled || dist(controlled, ball) > 46) return;
  const mate = nearestTeammate(controlled);
  if (mate) kick(controlled, mate.x + mate.vx * 0.25, mate.y + mate.vy * 0.25, 430);
}

// --- AI + physics ---
function moveToward(p, tx, ty, speed, dt) {
  const dx = tx - p.x, dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 4) { p.vx *= 0.8; p.vy *= 0.8; return; }
  const s = Math.min(speed, d / Math.max(dt, 0.001));
  p.vx = (dx / d) * s;
  p.vy = (dy / d) * s;
  p.face = Math.atan2(dy, dx);
}

function updateAI(p, dt) {
  const home = homeSpot(p.team, p.idx);
  const ballShift = (ball.x - W / 2) * 0.22;
  if (p.role === "GK") {
    const gx = p.team === 0 ? PITCH.x + 34 : PITCH.x + PITCH.w - 34;
    const gy = clamp(ball.y, PITCH.y + PITCH.h / 2 - GOAL_H / 2, PITCH.y + PITCH.h / 2 + GOAL_H / 2);
    moveToward(p, gx, gy, 300, dt);
    // Clear anything that reaches the keeper's gloves.
    if (dist(p, ball) < 34 && p.kickCool <= 0) {
      const dir = p.team === 0 ? 1 : -1;
      kick(p, p.x + dir * 420, PITCH.y + (ball.y < PITCH.y + PITCH.h / 2 ? 90 : PITCH.h - 90), 640);
    }
    return;
  }
  const mates = players.filter((q) => q.team === p.team && q.role !== "GK");
  const closest = mates.reduce((a, b) => (dist(a, ball) < dist(b, ball) ? a : b));
  const iAmClosest = closest === p;
  const hasBall = dist(p, ball) < 30 && p.kickCool <= 0;

  if (p.team === 1 && hasBall) {
    // Ember on the ball: shoot in range, otherwise dribble at goal.
    const goalX = PITCH.x;
    if (ball.x < PITCH.x + 330) {
      kick(p, goalX - 30, PITCH.y + PITCH.h / 2 + (Math.random() * 80 - 40), 700);
    } else {
      moveToward(p, goalX, PITCH.y + PITCH.h / 2, 215, dt);
      ball.vx = p.vx * 1.05; ball.vy = p.vy * 1.05;
    }
    return;
  }
  if (p.team === 0 && hasBall && p !== controlled) {
    // A Harbor teammate who wins it lays it toward the ringed player.
    const mate = nearestTeammate(p);
    if (mate && Math.random() < 0.8) kick(p, mate.x, mate.y, 420);
    return;
  }
  if (iAmClosest && p !== controlled) {
    moveToward(p, ball.x, ball.y, p.team === 1 ? 238 : 228, dt);
  } else {
    moveToward(p, home.x + ballShift, home.y + (ball.y - (PITCH.y + PITCH.h / 2)) * 0.12, 185, dt);
  }
}

function update(dt) {
  if (mode === "goal") {
    modeTimer -= dt;
    for (const c of confetti) { c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 260 * dt; c.rot += c.vr * dt; }
    for (const p of players) if (p.team === lastScorer) p.celebrate += dt;
    if (modeTimer <= 0) { resetKickoff(1 - lastScorer); mode = "play"; }
    return;
  }
  if (mode !== "play") return;

  clock += (dt / MATCH_SECONDS) * 90;
  if (clock >= 90) {
    clock = 90;
    mode = "fulltime";
    sWhistle(3);
    say(`Full time. Harbor ${score[0]}, Ember ${score[1]}.`);
    return;
  }

  // Switch control to the Harbor outfielder nearest the ball.
  const outfield = players.filter((p) => p.team === 0 && p.role !== "GK");
  controlled = outfield.reduce((a, b) => (dist(a, ball) < dist(b, ball) ? a : b));

  // Human movement.
  let mx = 0, my = 0;
  if (keys.has("a") || keys.has("arrowleft")) mx -= 1;
  if (keys.has("d") || keys.has("arrowright")) mx += 1;
  if (keys.has("w") || keys.has("arrowup")) my -= 1;
  if (keys.has("s") || keys.has("arrowdown")) my += 1;
  const sprint = keys.has("shift");
  if (mx || my) {
    const d = Math.hypot(mx, my);
    const speed = sprint ? 330 : 245;
    controlled.vx = (mx / d) * speed;
    controlled.vy = (my / d) * speed;
    controlled.face = Math.atan2(my, mx);
  } else { controlled.vx *= 0.75; controlled.vy *= 0.75; }
  // Dribbling: a gentle touch keeps the ball just ahead of the boots.
  if (dist(controlled, ball) < 30 && controlled.kickCool <= 0 && (mx || my)) {
    ball.vx = controlled.vx * 1.12;
    ball.vy = controlled.vy * 1.12;
  }

  for (const p of players) {
    p.kickCool = Math.max(0, p.kickCool - dt);
    if (p !== controlled) updateAI(p, dt);
    p.x = clamp(p.x + p.vx * dt, PITCH.x - 26, PITCH.x + PITCH.w + 26);
    p.y = clamp(p.y + p.vy * dt, PITCH.y - 14, PITCH.y + PITCH.h + 14);
    if (Math.hypot(p.vx, p.vy) > 24) p.runPhase += dt * Math.hypot(p.vx, p.vy) * 0.055;
  }
  // Soft separation so players never stack into one sprite.
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 0 && d < 30) {
        const push = (30 - d) / 2;
        a.x -= (dx / d) * push; a.y -= (dy / d) * push;
        b.x += (dx / d) * push; b.y += (dy / d) * push;
      }
    }
  }

  // Ball physics.
  ball.trail.unshift({ x: ball.x, y: ball.y });
  if (ball.trail.length > 14) ball.trail.pop();
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  const friction = Math.pow(0.32, dt); // grass slows the ball
  ball.vx *= friction; ball.vy *= friction;
  ball.spin += Math.hypot(ball.vx, ball.vy) * dt * 0.05;

  const cy = PITCH.y + PITCH.h / 2;
  const inMouth = Math.abs(ball.y - cy) < GOAL_H / 2;
  // Top / bottom touchlines bounce (a friendly arcade rule: no throw-ins).
  if (ball.y < PITCH.y + 10) { ball.y = PITCH.y + 10; ball.vy = Math.abs(ball.vy) * 0.72; }
  if (ball.y > PITCH.y + PITCH.h - 10) { ball.y = PITCH.y + PITCH.h - 10; ball.vy = -Math.abs(ball.vy) * 0.72; }
  // Goals and posts.
  if (ball.x < PITCH.x - 6 && inMouth) return goal(1);
  if (ball.x > PITCH.x + PITCH.w + 6 && inMouth) return goal(0);
  if (ball.x < PITCH.x + 10 && !inMouth) { ball.x = PITCH.x + 10; ball.vx = Math.abs(ball.vx) * 0.72; sPost(); }
  if (ball.x > PITCH.x + PITCH.w - 10 && !inMouth) { ball.x = PITCH.x + PITCH.w - 10; ball.vx = -Math.abs(ball.vx) * 0.72; sPost(); }
  ball.x = clamp(ball.x, PITCH.x - 44, PITCH.x + PITCH.w + 44);
}

function goal(team) {
  score[team]++;
  lastScorer = team;
  mode = "goal";
  modeTimer = 2.6;
  banner = team === 0 ? "GOAL — HARBOR!" : "GOAL — EMBER";
  say(`${banner} Harbor ${score[0]}, Ember ${score[1]}.`);
  sCheer(); sWhistle(1);
  const rnd = mulberry(score[0] * 100 + score[1] * 7 + 3);
  const colors = team === 0 ? ["#12b5a5", "#ffd166", "#eafffb", "#8ecae6"] : ["#ff7a3c", "#ffd166", "#fff3e6", "#e07a5f"];
  confetti = Array.from({ length: 170 }, () => ({
    x: ball.x + (rnd() - 0.5) * 260,
    y: ball.y - rnd() * 180,
    vx: (rnd() - 0.5) * 260,
    vy: -60 - rnd() * 220,
    rot: rnd() * 6.28, vr: (rnd() - 0.5) * 12,
    c: colors[Math.floor(rnd() * colors.length)],
    s: 5 + rnd() * 7,
  }));
}

// --- drawing ---
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawStadium(t) {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#0a1e33");
  sky.addColorStop(0.55, "#0d2b3a");
  sky.addColorStop(1, "#07131f");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Harbor skyline + lanterns behind the far stand.
  ctx.fillStyle = "#0e2a42";
  const rnd = mulberry(77);
  for (let x = 0; x < W; x += 46) {
    const hgt = 22 + rnd() * 34;
    ctx.fillRect(x, 58 - hgt, 40, hgt);
  }
  ctx.fillStyle = "#ffd166";
  for (let i = 0; i < 90; i++) {
    const x = rnd() * W, y = 14 + rnd() * 38;
    ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.4 + i));
    ctx.fillRect(x, y, 3, 3);
  }
  ctx.globalAlpha = 1;

  // Stands and crowd.
  ctx.fillStyle = "#12324a";
  ctx.fillRect(0, 52, W, 58);
  ctx.fillRect(0, H - 58, W, 58);
  for (const c of crowd) {
    const bounce = mode === "goal" ? Math.abs(Math.sin(t * 9 + c.bob)) * 5 : Math.sin(t * 2 + c.bob) * 1.2;
    ctx.fillStyle = c.c;
    ctx.beginPath();
    ctx.arc(c.x, c.y - bounce, c.r, 0, 6.29);
    ctx.fill();
  }
  // Banner boards.
  ctx.fillStyle = "#0b3b4a";
  ctx.fillRect(0, 104, W, 14);
  ctx.fillStyle = "#eafffb";
  ctx.font = "700 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("LANTERN LEAGUE  •  HARBOR CUP FINAL  •  TEAL vs EMBER  •  LANTERN LEAGUE  •  HARBOR CUP FINAL  •  TEAL vs EMBER", W / 2, 115);

  // Floodlight glow.
  for (const fx of [70, W - 70]) {
    const glow = ctx.createRadialGradient(fx, 66, 6, fx, 66, 340);
    glow.addColorStop(0, "rgba(255,244,200,0.5)");
    glow.addColorStop(1, "rgba(255,244,200,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(fx - 340, 0, 680, 420);
    ctx.fillStyle = "#f8f4d8";
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) ctx.fillRect(fx - 26 + c * 14, 52 + r * 12, 10, 8);
  }
}

function drawPitch() {
  const { x, y, w, h } = PITCH;
  // Mowing stripes.
  const stripes = 12;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? "#1d7a4c" : "#228a56";
    ctx.fillRect(x + (w / stripes) * i, y, w / stripes + 1, h);
  }
  // Worn centre patch + vignette.
  const vg = ctx.createRadialGradient(W / 2, y + h / 2, 120, W / 2, y + h / 2, 760);
  vg.addColorStop(0, "rgba(255,255,220,0.10)");
  vg.addColorStop(1, "rgba(0,0,0,0.20)");
  ctx.fillStyle = vg;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = "rgba(255,255,255,0.92)";
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
  ctx.beginPath(); ctx.moveTo(W / 2, y); ctx.lineTo(W / 2, y + h); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, y + h / 2, 86, 0, 6.29); ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(W / 2, y + h / 2, 5, 0, 6.29); ctx.fill();
  // Boxes, spots, arcs, corners.
  for (const side of [0, 1]) {
    const gx = side === 0 ? x : x + w;
    const dir = side === 0 ? 1 : -1;
    ctx.strokeRect(Math.min(gx, gx + dir * 150), y + h / 2 - 150, 150, 300);
    ctx.strokeRect(Math.min(gx, gx + dir * 62), y + h / 2 - 78, 62, 156);
    ctx.beginPath(); ctx.arc(gx + dir * 108, y + h / 2, 4, 0, 6.29); ctx.fill();
    ctx.beginPath();
    ctx.arc(gx + dir * 108, y + h / 2, 62, side === 0 ? -0.93 : Math.PI - 0.93, side === 0 ? 0.93 : Math.PI + 0.93);
    ctx.stroke();
  }
  for (const [cx, cy, a0] of [[x, y, 0], [x + w, y, Math.PI / 2], [x + w, y + h, Math.PI], [x, y + h, -Math.PI / 2]]) {
    ctx.beginPath(); ctx.arc(cx, cy, 16, a0, a0 + Math.PI / 2); ctx.stroke();
  }
  drawGoal(x, -1);
  drawGoal(x + w, 1);
}

function drawGoal(gx, dir) {
  const cy = PITCH.y + PITCH.h / 2;
  const depth = 34;
  const x0 = dir < 0 ? gx - depth : gx;
  // Net.
  ctx.fillStyle = "rgba(240,248,255,0.16)";
  ctx.fillRect(x0, cy - GOAL_H / 2, depth, GOAL_H);
  ctx.strokeStyle = "rgba(255,255,255,0.4)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath(); ctx.moveTo(x0 + (depth / 4) * i, cy - GOAL_H / 2); ctx.lineTo(x0 + (depth / 4) * i, cy + GOAL_H / 2); ctx.stroke();
  }
  for (let i = 0; i <= 8; i++) {
    const yy = cy - GOAL_H / 2 + (GOAL_H / 8) * i;
    ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x0 + depth, yy); ctx.stroke();
  }
  // Posts.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(gx - 3, cy - GOAL_H / 2 - 4, 6, GOAL_H + 8);
  ctx.beginPath(); ctx.arc(gx, cy - GOAL_H / 2, 6, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(gx, cy + GOAL_H / 2, 6, 0, 6.29); ctx.fill();
}

function drawPlayer(p, t) {
  const kit = p.team === 0 ? TEAL : EMBER;
  const isKeeper = p.role === "GK";
  const shirt = isKeeper ? (p.team === 0 ? "#ffd166" : "#7c5cff") : kit.shirt;
  const moving = Math.hypot(p.vx, p.vy) > 24;
  const swing = moving ? Math.sin(p.runPhase) * 9 : 0;
  const hop = mode === "goal" && p.team === lastScorer ? Math.abs(Math.sin(t * 8 + p.idx)) * 10 : 0;

  // Shadow.
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 20, 17, 6, 0, 0, 6.29); ctx.fill();

  if (p === controlled && mode === "play") {
    ctx.strokeStyle = "#ffe45e";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 20, 24 + Math.sin(t * 6) * 2, 9, 0, 0, 6.29); ctx.stroke();
    ctx.fillStyle = "#ffe45e";
    ctx.beginPath();
    ctx.moveTo(p.x - 7, p.y - 44); ctx.lineTo(p.x + 7, p.y - 44); ctx.lineTo(p.x, p.y - 34);
    ctx.closePath(); ctx.fill();
  }

  ctx.save();
  ctx.translate(p.x, p.y - hop);
  // Legs + boots.
  ctx.strokeStyle = kit.skin[p.idx];
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-4, 8); ctx.lineTo(-5 + swing, 20); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(4, 8); ctx.lineTo(5 - swing, 20); ctx.stroke();
  ctx.fillStyle = "#14181f";
  ctx.beginPath(); ctx.ellipse(-5 + swing, 22, 6, 3.4, 0, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.ellipse(5 - swing, 22, 6, 3.4, 0, 0, 6.29); ctx.fill();
  // Shorts.
  ctx.fillStyle = kit.shorts;
  roundRect(-10, 0, 20, 12, 4); ctx.fill();
  // Arms.
  ctx.strokeStyle = shirt;
  ctx.lineWidth = 6;
  const armSwing = mode === "goal" && p.team === lastScorer ? -16 : swing * 0.7;
  ctx.beginPath(); ctx.moveTo(-11, -12); ctx.lineTo(-17, -2 + armSwing * 0.4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(11, -12); ctx.lineTo(17, -2 - armSwing * 0.4); ctx.stroke();
  // Shirt with sash + number.
  ctx.fillStyle = shirt;
  roundRect(-12, -22, 24, 24, 7); ctx.fill();
  ctx.save();
  roundRect(-12, -22, 24, 24, 7); ctx.clip();
  ctx.fillStyle = kit.trim;
  ctx.globalAlpha = 0.85;
  ctx.translate(0, -10); ctx.rotate(-0.6); ctx.fillRect(-18, -3, 36, 6);
  ctx.restore();
  ctx.fillStyle = p.team === 0 ? "#06303a" : "#fff3e6";
  ctx.font = "800 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(String(p.idx + 1), 0, -6);
  // Head + hair.
  ctx.fillStyle = kit.skin[p.idx];
  ctx.beginPath(); ctx.arc(0, -31, 9.5, 0, 6.29); ctx.fill();
  ctx.fillStyle = ["#2b2118", "#111111", "#5a3a1e", "#20242c", "#3a2a18"][p.idx];
  ctx.beginPath(); ctx.arc(0, -34.5, 9.5, Math.PI, 6.29); ctx.fill();
  ctx.restore();
}

function drawBall() {
  for (let i = ball.trail.length - 1; i > 2; i--) {
    const tr = ball.trail[i];
    ctx.fillStyle = `rgba(255,255,255,${0.05 + (14 - i) * 0.012})`;
    ctx.beginPath(); ctx.arc(tr.x, tr.y, 9 - i * 0.4, 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.beginPath(); ctx.ellipse(ball.x, ball.y + 9, 11, 4, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(ball.x, ball.y, 10.5, 0, 6.29); ctx.fill();
  ctx.strokeStyle = "#c9d4dc"; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.fillStyle = "#14202b";
  for (let i = 0; i < 5; i++) {
    const a = ball.spin + (i / 5) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(ball.x + Math.cos(a) * 6, ball.y + Math.sin(a) * 6, 2.6, 0, 6.29);
    ctx.fill();
  }
  ctx.beginPath(); ctx.arc(ball.x, ball.y, 3, 0, 6.29); ctx.fill();
}

function drawScoreboard() {
  const mins = Math.floor(clock);
  const secs = Math.floor((clock - mins) * 60);
  const clockText = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  ctx.fillStyle = "rgba(5,18,28,0.88)";
  roundRect(W / 2 - 252, 8, 504, 46, 12); ctx.fill();
  ctx.strokeStyle = "rgba(255,209,102,0.7)"; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = TEAL.shirt;
  ctx.font = "800 22px system-ui, sans-serif";
  ctx.fillText(`${TEAL.short}  ${score[0]}`, W / 2 - 150, 40);
  ctx.fillStyle = "#ffd166";
  ctx.font = "800 24px ui-monospace, monospace";
  ctx.fillText(clockText, W / 2, 40);
  ctx.fillStyle = EMBER.shirt;
  ctx.font = "800 22px system-ui, sans-serif";
  ctx.fillText(`${score[1]}  ${EMBER.short}`, W / 2 + 150, 40);
  ctx.fillStyle = "rgba(234,255,251,0.75)";
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.fillText("HARBOR CUP FINAL", W / 2 - 150, 22);
  ctx.fillText(clock >= 45 ? "2ND HALF" : "1ST HALF", W / 2 + 150, 22);
}

function drawControlsHint() {
  ctx.fillStyle = "rgba(5,18,28,0.72)";
  roundRect(W / 2 - 330, H - 44, 660, 32, 10); ctx.fill();
  ctx.fillStyle = "#eafffb";
  ctx.font = "600 15px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("WASD / arrows move   •   Shift sprint   •   Space / click shoot   •   X pass", W / 2, H - 23);
}

function drawTitle(t) {
  ctx.fillStyle = "rgba(4,14,24,0.45)";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffd166";
  ctx.font = "700 26px system-ui, sans-serif";
  ctx.fillText("L A N T E R N   L E A G U E", W / 2, 196);
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 96px system-ui, sans-serif";
  ctx.shadowColor = "rgba(18,181,165,0.8)";
  ctx.shadowBlur = 28;
  ctx.fillText("HARBOR CUP", W / 2, 292);
  ctx.shadowBlur = 0;
  ctx.font = "700 30px system-ui, sans-serif";
  ctx.fillStyle = TEAL.shirt;
  ctx.fillText("HARBOR TEAL", W / 2 - 190, 356);
  ctx.fillStyle = "#ffffff";
  ctx.fillText("vs", W / 2, 356);
  ctx.fillStyle = EMBER.shirt;
  ctx.fillText("EMBER ORANGE", W / 2 + 205, 356);
  ctx.fillStyle = "#eafffb";
  ctx.font = "600 21px system-ui, sans-serif";
  ctx.fillText("Five a side under the harbor lights. Ninety minutes, one cup.", W / 2, 410);
  const pulse = 0.75 + Math.sin(t * 4) * 0.25;
  ctx.globalAlpha = pulse;
  ctx.fillStyle = "#ffe45e";
  ctx.font = "800 27px system-ui, sans-serif";
  ctx.fillText("Press Enter or click to kick off", W / 2, 478);
  ctx.globalAlpha = 1;
  drawControlsHint();
}

function drawGoalBanner(t) {
  for (const c of confetti) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    ctx.fillStyle = c.c;
    ctx.fillRect(-c.s / 2, -c.s / 4, c.s, c.s / 2);
    ctx.restore();
  }
  ctx.textAlign = "center";
  ctx.fillStyle = lastScorer === 0 ? TEAL.shirt : EMBER.shirt;
  ctx.font = "900 92px system-ui, sans-serif";
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 18;
  ctx.fillText(banner, W / 2, 300 + Math.sin(t * 7) * 5);
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 34px system-ui, sans-serif";
  ctx.fillText(`HARBOR ${score[0]} — ${score[1]} EMBER`, W / 2, 358);
}

function drawFulltime() {
  ctx.fillStyle = "rgba(4,14,24,0.55)";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  // Cup.
  const cx = W / 2, cy = 238;
  ctx.fillStyle = "#ffd166";
  ctx.beginPath();
  ctx.moveTo(cx - 52, cy - 66); ctx.lineTo(cx + 52, cy - 66);
  ctx.quadraticCurveTo(cx + 48, cy + 8, cx + 14, cy + 22);
  ctx.lineTo(cx + 14, cy + 48); ctx.lineTo(cx + 34, cy + 48);
  ctx.lineTo(cx + 34, cy + 64); ctx.lineTo(cx - 34, cy + 64);
  ctx.lineTo(cx - 34, cy + 48); ctx.lineTo(cx - 14, cy + 48);
  ctx.lineTo(cx - 14, cy + 22);
  ctx.quadraticCurveTo(cx - 48, cy + 8, cx - 52, cy - 66);
  ctx.fill();
  ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.arc(cx - 62, cy - 34, 24, Math.PI * 0.5, Math.PI * 1.55); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx + 62, cy - 34, 24, -Math.PI * 0.55, Math.PI * 0.5); ctx.stroke();
  ctx.fillStyle = "#b8860b";
  ctx.font = "900 34px system-ui, sans-serif";
  ctx.fillText("★", cx, cy - 16);

  ctx.fillStyle = "#ffffff";
  ctx.font = "900 72px system-ui, sans-serif";
  ctx.fillText("FULL TIME", W / 2, 412);
  ctx.font = "800 40px system-ui, sans-serif";
  ctx.fillStyle = TEAL.shirt;
  ctx.fillText(`HARBOR ${score[0]}`, W / 2 - 170, 472);
  ctx.fillStyle = "#ffffff";
  ctx.fillText("—", W / 2, 472);
  ctx.fillStyle = EMBER.shirt;
  ctx.fillText(`${score[1]} EMBER`, W / 2 + 170, 472);
  ctx.fillStyle = "#ffe45e";
  ctx.font = "700 28px system-ui, sans-serif";
  const verdict = score[0] > score[1] ? "Harbor lift the Lantern Cup!"
    : score[0] < score[1] ? "Ember take the cup. Run it back?"
    : "Honours even under the lanterns.";
  ctx.fillText(verdict, W / 2, 528);
  ctx.fillStyle = "#eafffb";
  ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText("Press Enter or click for a rematch", W / 2, 574);
}

function render(t) {
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  drawStadium(t);
  drawPitch();
  const sorted = [...players].sort((a, b) => a.y - b.y);
  for (const p of sorted) drawPlayer(p, t);
  drawBall();
  drawScoreboard();
  if (mode === "title") drawTitle(t);
  else if (mode === "goal") drawGoalBanner(t);
  else if (mode === "fulltime") drawFulltime();
  else drawControlsHint();
}

// --- screenshot scenes: posed, deterministic frames of the real game ---
function poseShot(name) {
  resetKickoff(0);
  if (name === "cover") {
    mode = "title";
    clock = 0; score = [0, 0];
  } else if (name === "play") {
    mode = "play";
    clock = 63.4; score = [1, 1];
    // Harbor break down the right: ringed forward on the ball at the
    // edge of the box, support arriving, Ember scrambling back.
    const fw = players.find((p) => p.team === 0 && p.role === "FW");
    const mf = players.find((p) => p.team === 0 && p.role === "MF");
    fw.x = 952; fw.y = 402; fw.vx = 240; fw.vy = -40; fw.face = -0.2;
    mf.x = 820; mf.y = 512; mf.vx = 200; mf.vy = -60;
    ball.x = 986; ball.y = 392; ball.vx = 260; ball.vy = -46;
    ball.trail = Array.from({ length: 12 }, (_, i) => ({ x: 986 - i * 13, y: 392 + i * 2.4 }));
    const emberDf = players.filter((p) => p.team === 1 && p.role === "DF");
    emberDf[0].x = 1032; emberDf[0].y = 330; emberDf[0].vx = -160; emberDf[0].vy = 90;
    emberDf[1].x = 1006; emberDf[1].y = 486; emberDf[1].vx = -140; emberDf[1].vy = -70;
    const emberGk = players.find((p) => p.team === 1 && p.role === "GK");
    emberGk.x = PITCH.x + PITCH.w - 40; emberGk.y = 356;
    controlled = fw;
  } else if (name === "goal") {
    mode = "goal";
    clock = 78.2; score = [2, 1]; lastScorer = 0;
    banner = "GOAL — HARBOR!";
    ball.x = PITCH.x + PITCH.w + 18; ball.y = PITCH.y + PITCH.h / 2 - 30;
    ball.trail = Array.from({ length: 12 }, (_, i) => ({ x: ball.x - i * 16, y: ball.y + i * 3 }));
    const fw = players.find((p) => p.team === 0 && p.role === "FW");
    fw.x = 1010; fw.y = 430;
    const mf = players.find((p) => p.team === 0 && p.role === "MF");
    mf.x = 930; mf.y = 500;
    const rnd = mulberry(42);
    const colors = ["#12b5a5", "#ffd166", "#eafffb", "#8ecae6"];
    confetti = Array.from({ length: 170 }, () => ({
      x: 760 + rnd() * 460, y: 140 + rnd() * 330,
      vx: 0, vy: 0, rot: rnd() * 6.28, vr: 0,
      c: colors[Math.floor(rnd() * colors.length)], s: 5 + rnd() * 7,
    }));
  } else if (name === "end") {
    mode = "fulltime";
    clock = 90; score = [2, 1];
  }
}

function resize() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.width = Math.round(W * scale * devicePixelRatio);
  canvas.height = Math.round(H * scale * devicePixelRatio);
  canvas.style.width = `${Math.round(W * scale)}px`;
  canvas.style.height = `${Math.round(H * scale)}px`;
  canvas.style.left = `${Math.round((innerWidth - W * scale) / 2)}px`;
  canvas.style.top = `${Math.round((innerHeight - H * scale) / 2)}px`;
  canvas.style.position = "fixed";
}
addEventListener("resize", resize);
resize();

makeCrowd();
resetKickoff(0);
if (shot) poseShot(shot);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  if (!shot) update(dt);
  render(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
