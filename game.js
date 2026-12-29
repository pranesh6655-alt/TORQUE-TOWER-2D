(() => {
  'use strict';

  // Logical coordinate system (aspect ratio 3:4)
  const LOGICAL_WIDTH = 600;
  const LOGICAL_HEIGHT = 800;
  const MAX_DELTA = 0.05; // Clamp dt to 50ms to prevent huge jumps on tab switch
  const VIEWPORT_PADDING = 32; // Matches .game-shell horizontal/vertical padding (16px * 2)

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('Could not initialize 2D rendering context.');
  }

  // Core timing & render state
  const state = {
    lastTimestamp: 0,
    elapsed: 0,
    deltaTime: 0,
    fps: 0,
    fpsAccumTime: 0,
    fpsFrameCount: 0,
    dpr: 1,
    displayWidth: LOGICAL_WIDTH,
    displayHeight: LOGICAL_HEIGHT,
  };

  /**
   * Resizes the canvas to fit the viewport while preserving aspect ratio
   * and scaling the backing buffer by devicePixelRatio for crisp rendering.
   */
  function resizeCanvas() {
    const availW = Math.max(1, window.innerWidth - VIEWPORT_PADDING);
    const availH = Math.max(1, window.innerHeight - VIEWPORT_PADDING);
    const aspect = LOGICAL_WIDTH / LOGICAL_HEIGHT;

    let displayWidth = availW;
    let displayHeight = displayWidth / aspect;

    if (displayHeight > availH) {
      displayHeight = availH;
      displayWidth = displayHeight * aspect;
    }

    const dpr = Math.max(1, window.devicePixelRatio || 1);

    state.dpr = dpr;
    state.displayWidth = displayWidth;
    state.displayHeight = displayHeight;

    // CSS display size
    canvas.style.width = `${Math.floor(displayWidth)}px`;
    canvas.style.height = `${Math.floor(displayHeight)}px`;

    // High-DPI backing store size
    canvas.width = Math.round(displayWidth * dpr);
    canvas.height = Math.round(displayHeight * dpr);

    // Map logical units (600x800) directly onto the backing store
    const scaleX = canvas.width / LOGICAL_WIDTH;
    const scaleY = canvas.height / LOGICAL_HEIGHT;
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  }

  /**
   * Updates game state using delta time in seconds.
   * @param {number} dt
   */
  function update(dt) {
    state.deltaTime = dt;
    state.elapsed += dt;

    // Smoothed FPS counter updated every 0.25s
    state.fpsAccumTime += dt;
    state.fpsFrameCount += 1;
    if (state.fpsAccumTime >= 0.25) {
      state.fps = Math.round(state.fpsFrameCount / state.fpsAccumTime);
      state.fpsAccumTime = 0;
      state.fpsFrameCount = 0;
    }
  }

  /**
   * Draws a subtle background grid to verify crisp line rendering.
   */
  function drawGrid() {
    const spacing = 40;
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;

    ctx.beginPath();
    for (let x = spacing; x < LOGICAL_WIDTH; x += spacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, LOGICAL_HEIGHT);
    }
    for (let y = spacing; y < LOGICAL_HEIGHT; y += spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(LOGICAL_WIDTH, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Draws a small rotating torque indicator to confirm live animation and dt tracking.
   */
  function drawLoopIndicator(cx, cy, radius, angle) {
    ctx.save();
    ctx.translate(cx, cy);

    // Outer reference ring
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Rotating pivot arm
    ctx.rotate(angle);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-radius * 0.72, 0);
    ctx.lineTo(radius * 0.72, 0);
    ctx.stroke();

    // End weights
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(-radius * 0.72, 0, 6, 0, Math.PI * 2);
    ctx.arc(radius * 0.72, 0, 6, 0, Math.PI * 2);
    ctx.fill();

    // Center fulcrum
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /**
   * Renders the current frame in logical coordinates (600x800).
   */
  function render() {
    // Clear logical viewport
    ctx.fillStyle = '#111822';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    drawGrid();

    // Center placeholder card
    const cx = LOGICAL_WIDTH / 2;
    const cy = LOGICAL_HEIGHT / 2;

    drawLoopIndicator(cx, cy - 36, 46, state.elapsed * 1.4);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 40px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText('TORQUE TOWER', cx, cy + 56);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 16px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText('Phase 1: Canvas & Game Loop Ready', cx, cy + 94);

    // Lightweight diagnostic readout
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.7)';
    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(`FPS: ${state.fps}`, 18, 16);
    ctx.fillText(`dt:  ${(state.deltaTime * 1000).toFixed(2)} ms`, 18, 34);
    ctx.fillText(`DPR: ${state.dpr.toFixed(2)}x`, 18, 52);
  }

  /**
   * Main requestAnimationFrame loop.
   * @param {DOMHighResTimeStamp} timestamp
   */
  function gameLoop(timestamp) {
    if (state.lastTimestamp === 0) {
      state.lastTimestamp = timestamp;
    }

    const rawDelta = (timestamp - state.lastTimestamp) / 1000;
    state.lastTimestamp = timestamp;
    const dt = Math.min(Math.max(rawDelta, 0), MAX_DELTA);

    update(dt);
    render();

    requestAnimationFrame(gameLoop);
  }

  function init() {
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    requestAnimationFrame(gameLoop);
  }

  init();
})();
