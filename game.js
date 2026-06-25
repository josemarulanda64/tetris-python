'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

// === SKINS ===
const SKIN_COLORS = {
  retro:  [null,'#4dd0e1','#ffd54f','#ba68c8','#81c784','#e57373','#90caf9','#ffb74d','#9e9e9e'],
  neon:   [null,'#00ffff','#ffff00','#ff00ff','#00ff88','#ff2244','#4488ff','#ff8800','#aaaaaa'],
  pastel: [null,'#b2ebf2','#fff9c4','#e1bee7','#c8e6c9','#ffcdd2','#bbdefb','#ffe0b2','#e0e0e0'],
  pixel:  [null,'#4dd0e1','#ffd54f','#ba68c8','#81c784','#e57373','#90caf9','#ffb74d','#9e9e9e'],
};

let currentSkin = localStorage.getItem('tetris-skin') || 'retro';
function getColors() { return SKIN_COLORS[currentSkin] || SKIN_COLORS.retro; }

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
  [[8,8,8],[8,0,8],[8,8,8]],                  // N
];

const LINE_SCORES = [0, 100, 300, 500, 800];

// === DOM REFS ===
const canvas      = document.getElementById('board');
const ctx         = canvas.getContext('2d');
const nextCanvas  = document.getElementById('next-canvas');
const nextCtx     = nextCanvas.getContext('2d');
const scoreEl     = document.getElementById('score');
const linesEl     = document.getElementById('lines');
const levelEl     = document.getElementById('level');
const overlay     = document.getElementById('overlay');
const panelPause    = document.getElementById('panel-pause');
const panelControls = document.getElementById('panel-controls');
const panelGameover = document.getElementById('panel-gameover');
const overlayScoreEl      = document.getElementById('overlay-score');
const startLevelDisplay   = document.getElementById('start-level-display');
const nameEntry           = document.getElementById('name-entry');
const playerNameInput     = document.getElementById('player-name');
const scoresList          = document.getElementById('scores-list');

// === HIGH SCORES ===
const HS_KEY = 'tetris-highscores';

function getHighScores() {
  try { return JSON.parse(localStorage.getItem(HS_KEY)) || []; }
  catch { return []; }
}

function isNewHighScore(s) {
  const hs = getHighScores();
  return hs.length < 5 || s > (hs[hs.length - 1]?.score ?? 0);
}

function saveHighScore(name) {
  const hs = getHighScores();
  hs.push({ name, score, maxCombo, maxLinesClear });
  hs.sort((a, b) => b.score - a.score);
  localStorage.setItem(HS_KEY, JSON.stringify(hs.slice(0, 5)));
}

function renderScores(highlightScore) {
  const hs = getHighScores();
  scoresList.innerHTML = '';
  if (!hs.length) {
    const li = document.createElement('li');
    li.innerHTML = '<span class="hs-name" style="color:var(--label)">Sin récords aún</span>';
    scoresList.appendChild(li);
    return;
  }
  let highlighted = false;
  hs.forEach((entry, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="hs-rank">${i + 1}.</span><span class="hs-name">${entry.name}</span><span class="hs-score">${entry.score.toLocaleString()}</span>`;
    if (!highlighted && highlightScore !== undefined && entry.score === highlightScore) {
      li.classList.add('highlight');
      highlighted = true;
    }
    scoresList.appendChild(li);
  });
}

// === GAME STATE ===
let board, current, next, score, lines, level;
let paused, gameOver, lastTime, dropAccum, dropInterval, animId;
let combo, maxCombo, maxLinesClear;
let startLevel = (() => {
  const v = parseInt(localStorage.getItem('tetris-start-level'), 10);
  return isNaN(v) ? 1 : Math.max(1, Math.min(15, v));
})();

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 8) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c, ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  for (const kick of [0, -1, 1, -2, 2])
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    combo++;
    maxCombo = Math.max(maxCombo, combo);
    maxLinesClear = Math.max(maxLinesClear, cleared);
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    if (combo > 1) score += 50 * (combo - 1) * level;
    level = Math.max(startLevel, Math.floor(lines / 10) + startLevel);
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    updateHUD();
  } else {
    combo = 0;
  }
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  clearLines();
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) endGame();
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

// === DRAWING ===
function roundRect(c, x, y, w, h, r) {
  if (w < 2 * r) r = w / 2;
  if (h < 2 * r) r = h / 2;
  c.beginPath();
  c.moveTo(x + r, y);
  c.lineTo(x + w - r, y);
  c.arcTo(x + w, y, x + w, y + r, r);
  c.lineTo(x + w, y + h - r);
  c.arcTo(x + w, y + h, x + w - r, y + h, r);
  c.lineTo(x + r, y + h);
  c.arcTo(x, y + h, x, y + h - r, r);
  c.lineTo(x, y + r);
  c.arcTo(x, y, x + r, y, r);
  c.closePath();
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const color = getColors()[colorIndex];
  context.globalAlpha = alpha ?? 1;

  if (currentSkin === 'neon') {
    context.shadowColor = color;
    context.shadowBlur = 14;
    context.fillStyle = color;
    context.fillRect(x * size + 2, y * size + 2, size - 4, size - 4);
    context.shadowBlur = 0;
    context.fillStyle = 'rgba(255,255,255,0.22)';
    context.fillRect(
      x * size + Math.floor(size * 0.28),
      y * size + Math.floor(size * 0.28),
      Math.floor(size * 0.26),
      Math.floor(size * 0.26)
    );
  } else if (currentSkin === 'pastel') {
    context.fillStyle = color;
    roundRect(context, x * size + 3, y * size + 3, size - 6, size - 6, 6);
    context.fill();
    context.fillStyle = 'rgba(255,255,255,0.45)';
    roundRect(context, x * size + 4, y * size + 4, size - 8, 5, 3);
    context.fill();
  } else if (currentSkin === 'pixel') {
    context.fillStyle = color;
    context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
    const step = (size - 2) / 3;
    context.fillStyle = 'rgba(0,0,0,0.18)';
    for (let pi = 0; pi < 3; pi++)
      for (let pj = 0; pj < 3; pj++)
        context.fillRect(
          x * size + 1 + pi * step + step * 0.25,
          y * size + 1 + pj * step + step * 0.25,
          step * 0.5, step * 0.5
        );
    context.fillStyle = 'rgba(255,255,255,0.38)';
    context.fillRect(x * size + 1, y * size + 1, size - 2, 3);
    context.fillRect(x * size + 1, y * size + 1, 3, size - 2);
    context.fillStyle = 'rgba(0,0,0,0.22)';
    context.fillRect(x * size + 2, y * size + size - 3, size - 3, 2);
    context.fillRect(x * size + size - 3, y * size + 2, 2, size - 3);
  } else { // retro
    context.fillStyle = color;
    context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
    context.fillStyle = 'rgba(255,255,255,0.12)';
    context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  }

  context.shadowBlur = 0;
  context.shadowColor = 'transparent';
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--grid-line').trim();
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath(); ctx.moveTo(c * BLOCK, 0); ctx.lineTo(c * BLOCK, ROWS * BLOCK); ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath(); ctx.moveTo(0, r * BLOCK); ctx.lineTo(COLS * BLOCK, r * BLOCK); ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

// === OVERLAY ===
function showPanel(name) {
  panelPause.classList.toggle('hidden', name !== 'pause');
  panelControls.classList.toggle('hidden', name !== 'controls');
  panelGameover.classList.toggle('hidden', name !== 'gameover');
  overlay.classList.remove('hidden');
}

function hideOverlay() {
  overlay.classList.add('hidden');
}

// === GAME FLOW ===
function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayScoreEl.textContent =
    `Puntuación: ${score.toLocaleString()}\nCombo máx: ×${maxCombo}  ·  Líneas máx: ${maxLinesClear}`;
  showPanel('gameover');
  renderScores(undefined);
  if (isNewHighScore(score)) {
    nameEntry.classList.remove('hidden');
    playerNameInput.value = '';
    setTimeout(() => playerNameInput.focus(), 60);
  } else {
    nameEntry.classList.add('hidden');
  }
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    lastTime = performance.now();
    hideOverlay();
    animId = requestAnimationFrame(loop);
  } else {
    cancelAnimationFrame(animId);
    startLevelDisplay.textContent = startLevel;
    showPanel('pause');
  }
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  level = startLevel;
  combo = 0;
  maxCombo = 0;
  maxLinesClear = 0;
  paused = false;
  gameOver = false;
  dropInterval = Math.max(100, 1000 - (startLevel - 1) * 90);
  dropAccum = 0;
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  hideOverlay();
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  if (gameOver) return;
  draw();
  animId = requestAnimationFrame(loop);
}

// === KEYBOARD ===
document.addEventListener('keydown', e => {
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (!gameOver) {
      // Escape from controls view goes back to pause menu
      if (paused && !panelControls.classList.contains('hidden')) {
        showPanel('pause');
        return;
      }
      togglePause();
      return;
    }
  }
  if (paused || gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
    default: return;
  }
  updateHUD();
});

// === PAUSE MENU ===
document.getElementById('btn-resume').addEventListener('click', togglePause);
document.getElementById('btn-restart-pause').addEventListener('click', init);
document.getElementById('btn-controls').addEventListener('click', () => showPanel('controls'));
document.getElementById('btn-back').addEventListener('click', () => showPanel('pause'));

document.getElementById('btn-level-down').addEventListener('click', () => {
  startLevel = Math.max(1, startLevel - 1);
  localStorage.setItem('tetris-start-level', startLevel);
  startLevelDisplay.textContent = startLevel;
});
document.getElementById('btn-level-up').addEventListener('click', () => {
  startLevel = Math.min(15, startLevel + 1);
  localStorage.setItem('tetris-start-level', startLevel);
  startLevelDisplay.textContent = startLevel;
});

// === GAME OVER ===
document.getElementById('btn-restart').addEventListener('click', init);

document.getElementById('btn-save-score').addEventListener('click', () => {
  const name = playerNameInput.value.trim() || 'Anónimo';
  saveHighScore(name);
  nameEntry.classList.add('hidden');
  renderScores(score);
});

document.getElementById('btn-reset-scores').addEventListener('click', () => {
  localStorage.removeItem(HS_KEY);
  renderScores(undefined);
});

playerNameInput.addEventListener('keydown', e => {
  if (e.code === 'Enter') document.getElementById('btn-save-score').click();
  e.stopPropagation();
});

// === SKIN SELECTOR ===
function applySkin(skin) {
  currentSkin = skin;
  localStorage.setItem('tetris-skin', skin);
  [...document.body.classList].filter(c => c.startsWith('skin-')).forEach(c => document.body.classList.remove(c));
  document.body.classList.add(`skin-${skin}`);
  document.querySelectorAll('.skin-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.skin === skin);
  });
  if (board) { draw(); drawNext(); }
}

document.querySelectorAll('.skin-btn').forEach(btn => {
  btn.addEventListener('click', () => applySkin(btn.dataset.skin));
});

// === LIGHT / DARK THEME ===
const themeToggle = document.getElementById('theme-toggle');
const toggleIcon  = themeToggle.querySelector('.toggle-icon');
const toggleLabel = themeToggle.querySelector('.toggle-label');

function applyTheme(isLight) {
  if (isLight) {
    document.body.classList.add('light-mode');
    toggleIcon.textContent = '☀';
    toggleLabel.textContent = 'DARK';
  } else {
    document.body.classList.remove('light-mode');
    toggleIcon.textContent = '☾';
    toggleLabel.textContent = 'LIGHT';
  }
}

applyTheme(localStorage.getItem('tetris-theme') === 'light');

themeToggle.addEventListener('click', () => {
  const isLight = !document.body.classList.contains('light-mode');
  applyTheme(isLight);
  localStorage.setItem('tetris-theme', isLight ? 'light' : 'dark');
});

// === STARTUP ===
applySkin(currentSkin);
startLevelDisplay.textContent = startLevel;
init();
