(() => {
  'use strict';

  // Logical coordinate system (aspect ratio 3:4)
  const LOGICAL_WIDTH = 600;
  const LOGICAL_HEIGHT = 800;
  const MAX_DELTA = 0.05; // Clamp dt to 50ms to prevent huge jumps on tab switch
  const VIEWPORT_PADDING = 32; // Matches .game-shell horizontal/vertical padding (16px * 2)

  // Global game states
  const GAME_STATE = Object.freeze({
    MENU: 'MENU',
    PLAYING: 'PLAYING',
    LEVEL_COMPLETE: 'LEVEL_COMPLETE',
    WIN: 'WIN',
    GAME_OVER: 'GAME_OVER',
  });

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('Could not initialize 2D rendering context.');
  }

  // Unique ID generator for entities
  let nextEntityId = 1;
  function generateId(prefix) {
    const id = `${prefix}_${nextEntityId}`;
    nextEntityId += 1;
    return id;
  }

  // ---------------------------------------------------------------------------
  // Entity Data Structures (Factories)
  // ---------------------------------------------------------------------------

  /**
   * Creates a platform / beam entity.
   * Coordinates (x, y) represent the platform center in logical space.
   */
  function createPlatform(options = {}) {
    return {
      id: options.id ?? generateId('platform'),
      x: options.x ?? LOGICAL_WIDTH / 2,
      y: options.y ?? LOGICAL_HEIGHT / 2,
      width: options.width ?? 220,
      height: options.height ?? 20,
      angle: options.angle ?? 0,
      angularVelocity: options.angularVelocity ?? 0,
      angularAcceleration: options.angularAcceleration ?? 0,
      torque: options.torque ?? 0,
      inertia: options.inertia ?? 1,
      damping: options.damping ?? 0.98,
      minAngle: options.minAngle ?? -Math.PI / 3,
      maxAngle: options.maxAngle ?? Math.PI / 3,
      pivotId: options.pivotId ?? null,
      kind: options.kind ?? 'dynamic', // 'dynamic' | 'static' | 'target'
      friction: options.friction ?? 0.6,
      restitution: options.restitution ?? 0.2,
      color: options.color ?? '#334155',
      strokeColor: options.strokeColor ?? '#64748b',
      visible: options.visible ?? true,
    };
  }

  /**
   * Creates a pivot / fulcrum anchor entity.
   */
  function createPivot(options = {}) {
    return {
      id: options.id ?? generateId('pivot'),
      x: options.x ?? LOGICAL_WIDTH / 2,
      y: options.y ?? LOGICAL_HEIGHT / 2,
      radius: options.radius ?? 10,
      platformId: options.platformId ?? null,
      locked: options.locked ?? false,
      minAngle: options.minAngle ?? -Math.PI / 3,
      maxAngle: options.maxAngle ?? Math.PI / 3,
      damping: options.damping ?? 0.98,
      color: options.color ?? '#f8fafc',
      strokeColor: options.strokeColor ?? '#0f172a',
    };
  }

  /**
   * Creates an interactive force point (impulse / torque application node).
   */
  function createForcePoint(options = {}) {
    return {
      id: options.id ?? generateId('force'),
      x: options.x ?? LOGICAL_WIDTH / 2,
      y: options.y ?? LOGICAL_HEIGHT / 2,
      radius: options.radius ?? 20,
      platformId: options.platformId ?? null,
      localOffset: options.localOffset ? { x: options.localOffset.x, y: options.localOffset.y } : { x: 0, y: 0 },
      forceMagnitude: options.forceMagnitude ?? 500,
      direction: options.direction ?? -1, // -1 upward / CCW, +1 downward / CW (or vector in later phases)
      active: options.active ?? true,
      hovered: false,
      pressed: false,
      cooldown: options.cooldown ?? 0.25,
      cooldownTimer: 0,
      maxUses: options.maxUses ?? Infinity,
      usesLeft: options.usesLeft ?? (options.maxUses ?? Infinity),
      color: options.color ?? '#f59e0b',
    };
  }

  /**
   * Creates a mechanical or interactive switch entity.
   */
  function createSwitch(options = {}) {
    return {
      id: options.id ?? generateId('switch'),
      x: options.x ?? LOGICAL_WIDTH / 2,
      y: options.y ?? LOGICAL_HEIGHT / 2,
      radius: options.radius ?? 16,
      targetId: options.targetId ?? null,
      targetType: options.targetType ?? null, // 'platform' | 'pivot' | 'forcePoint'
      mode: options.mode ?? 'toggle', // 'toggle' | 'momentary' | 'trigger'
      isActive: options.isActive ?? false,
      hovered: false,
      triggersOnce: options.triggersOnce ?? false,
      hasTriggered: false,
      label: options.label ?? '',
      colorOff: options.colorOff ?? '#64748b',
      colorOn: options.colorOn ?? '#22c55e',
    };
  }

  /**
   * Creates a projectile / weight entity.
   */
  function createProjectile(options = {}) {
    return {
      id: options.id ?? generateId('projectile'),
      x: options.x ?? LOGICAL_WIDTH / 2,
      y: options.y ?? 100,
      vx: options.vx ?? 0,
      vy: options.vy ?? 0,
      radius: options.radius ?? 16,
      width: options.width ?? 32,
      height: options.height ?? 32,
      shape: options.shape ?? 'circle', // 'circle' | 'box'
      mass: options.mass ?? 1,
      restitution: options.restitution ?? 0.3,
      friction: options.friction ?? 0.5,
      gravityScale: options.gravityScale ?? 1,
      active: options.active ?? true,
      grounded: false,
      sleeping: false,
      attachedPlatformId: options.attachedPlatformId ?? null,
      color: options.color ?? '#38bdf8',
      trail: [],
    };
  }

  /**
   * Creates a clean container for all active level entities.
   */
  function createEmptyWorld() {
    return {
      platforms: [],
      pivots: [],
      forcePoints: [],
      switches: [],
      projectiles: [],
    };
  }

  // ---------------------------------------------------------------------------
  // Global Game State
  // ---------------------------------------------------------------------------

  const state = {
    gameState: GAME_STATE.MENU,
    stateElapsed: 0,
    currentLevel: 0,
    score: 0,
    world: createEmptyWorld(),

    // Timing & render metrics
    lastTimestamp: 0,
    elapsed: 0,
    deltaTime: 0,
    fps: 0,
    fpsAccumTime: 0,
    fpsFrameCount: 0,
    dpr: 1,
    displayWidth: LOGICAL_WIDTH,
    displayHeight: LOGICAL_HEIGHT,

    // Visual click feedback ripples (cleared as they fade)
    ripples: [],
  };

  /**
   * Transitions to a validated global game state.
   * @param {string} nextState
   */
  function setGameState(nextState) {
    if (!Object.values(GAME_STATE).includes(nextState)) {
      throw new Error(`Invalid game state: "${nextState}"`);
    }
    if (state.gameState === nextState) return;
    state.gameState = nextState;
    state.stateElapsed = 0;
  }

  /**
   * Clears all entities in the current world.
   */
  function resetWorld() {
    state.world = createEmptyWorld();
  }

  // ---------------------------------------------------------------------------
  // Centralized Input Handler (Mouse / Touch / Hover)
  // ---------------------------------------------------------------------------

  const input = {
    x: 0,
    y: 0,
    isInside: false,
    isDown: false,
    pointerId: null,
    pointerType: '',
    downPos: { x: 0, y: 0 },
    lastClick: null,
    justPressed: false,
    justReleased: false,
    clickQueue: [],

    /**
     * Converts viewport client coordinates into logical canvas space (600x800).
     */
    clientToLogical(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        return { x: 0, y: 0 };
      }
      const x = ((clientX - rect.left) / rect.width) * LOGICAL_WIDTH;
      const y = ((clientY - rect.top) / rect.height) * LOGICAL_HEIGHT;
      return { x, y };
    },

    /**
     * Returns queued click/tap events collected since the previous frame and clears the queue.
     */
    consumeClicks() {
      if (this.clickQueue.length === 0) return [];
      const events = this.clickQueue.slice();
      this.clickQueue.length = 0;
      return events;
    },

    /**
     * Clears single-frame edge flags after each update step.
     */
    endFrame() {
      this.justPressed = false;
      this.justReleased = false;
    },

    handlePointerMove(event) {
      const pos = this.clientToLogical(event.clientX, event.clientY);
      this.x = pos.x;
      this.y = pos.y;
      this.isInside = pos.x >= 0 && pos.x <= LOGICAL_WIDTH && pos.y >= 0 && pos.y <= LOGICAL_HEIGHT;
      this.pointerType = event.pointerType || 'mouse';
    },

    handlePointerDown(event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();

      const pos = this.clientToLogical(event.clientX, event.clientY);
      this.x = pos.x;
      this.y = pos.y;
      this.isInside = true;
      this.isDown = true;
      this.justPressed = true;
      this.pointerId = event.pointerId;
      this.pointerType = event.pointerType || 'mouse';
      this.downPos = { x: pos.x, y: pos.y };

      if (canvas.setPointerCapture) {
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // Ignore if capture is unavailable for synthetic events
        }
      }
    },

    handlePointerUp(event) {
      if (this.pointerId !== null && event.pointerId !== this.pointerId) return;

      const pos = this.clientToLogical(event.clientX, event.clientY);
      const inside = pos.x >= 0 && pos.x <= LOGICAL_WIDTH && pos.y >= 0 && pos.y <= LOGICAL_HEIGHT;

      this.x = pos.x;
      this.y = pos.y;
      this.isInside = inside;
      this.justReleased = true;

      if (this.isDown && inside) {
        const clickEvent = {
          x: pos.x,
          y: pos.y,
          pointerType: event.pointerType || this.pointerType || 'mouse',
          timestamp: performance.now(),
        };
        this.lastClick = clickEvent;
        this.clickQueue.push(clickEvent);
      }

      this.isDown = false;
      this.pointerId = null;

      if (canvas.releasePointerCapture) {
        try {
          canvas.releasePointerCapture(event.pointerId);
        } catch {
          // Ignore if pointer was not captured
        }
      }
    },

    handlePointerCancel(event) {
      if (this.pointerId !== null && event.pointerId !== this.pointerId) return;
      this.isDown = false;
      this.pointerId = null;
      this.isInside = false;
    },

    handlePointerLeave() {
      if (!this.isDown) {
        this.isInside = false;
      }
    },

    attach() {
      canvas.addEventListener('pointermove', (e) => this.handlePointerMove(e));
      canvas.addEventListener('pointerdown', (e) => this.handlePointerDown(e));
      canvas.addEventListener('pointerup', (e) => this.handlePointerUp(e));
      canvas.addEventListener('pointercancel', (e) => this.handlePointerCancel(e));
      canvas.addEventListener('pointerleave', () => this.handlePointerLeave());
    },
  };

  // Lightweight geometry hit-test helpers for interactive entities
  function hitTestCircle(px, py, cx, cy, radius) {
    const dx = px - cx;
    const dy = py - cy;
    return dx * dx + dy * dy <= radius * radius;
  }

  function hitTestRect(px, py, rx, ry, width, height) {
    return px >= rx && px <= rx + width && py >= ry && py <= ry + height;
  }

  // ---------------------------------------------------------------------------
  // Canvas Sizing & HiDPI Scaling
  // ---------------------------------------------------------------------------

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

    canvas.style.width = `${Math.floor(displayWidth)}px`;
    canvas.style.height = `${Math.floor(displayHeight)}px`;

    canvas.width = Math.round(displayWidth * dpr);
    canvas.height = Math.round(displayHeight * dpr);

    const scaleX = canvas.width / LOGICAL_WIDTH;
    const scaleY = canvas.height / LOGICAL_HEIGHT;
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // Update & Input Dispatch
  // ---------------------------------------------------------------------------

  function updateHoverStates() {
    if (!input.isInside) {
      for (const fp of state.world.forcePoints) {
        fp.hovered = false;
        fp.pressed = false;
      }
      for (const sw of state.world.switches) sw.hovered = false;
      return;
    }

    for (const fp of state.world.forcePoints) {
      fp.hovered = fp.active && hitTestCircle(input.x, input.y, fp.x, fp.y, fp.radius);
      fp.pressed = fp.hovered && input.isDown;
    }

    for (const sw of state.world.switches) {
      sw.hovered = hitTestCircle(input.x, input.y, sw.x, sw.y, sw.radius);
    }
  }

  function updateRipples(dt) {
    for (let i = state.ripples.length - 1; i >= 0; i -= 1) {
      const ripple = state.ripples[i];
      ripple.age += dt;
      if (ripple.age >= ripple.duration) {
        state.ripples.splice(i, 1);
      }
    }
  }

  /**
   * Updates game state using delta time in seconds.
   * @param {number} dt
   */
  function update(dt) {
    state.deltaTime = dt;
    state.elapsed += dt;
    state.stateElapsed += dt;

    // Smoothed FPS counter updated every 0.25s
    state.fpsAccumTime += dt;
    state.fpsFrameCount += 1;
    if (state.fpsAccumTime >= 0.25) {
      state.fps = Math.round(state.fpsFrameCount / state.fpsAccumTime);
      state.fpsAccumTime = 0;
      state.fpsFrameCount = 0;
    }

    updateHoverStates();

    // Process captured clicks/taps
    const clicks = input.consumeClicks();
    for (const click of clicks) {
      state.ripples.push({
        x: click.x,
        y: click.y,
        age: 0,
        duration: 0.45,
      });
    }

    updateRipples(dt);
    input.endFrame();
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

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

  function drawLoopIndicator(cx, cy, radius, angle) {
    ctx.save();
    ctx.translate(cx, cy);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(angle);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-radius * 0.72, 0);
    ctx.lineTo(radius * 0.72, 0);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(-radius * 0.72, 0, 6, 0, Math.PI * 2);
    ctx.arc(radius * 0.72, 0, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawPointerFeedback() {
    // Click / tap ripples
    for (const ripple of state.ripples) {
      const t = ripple.age / ripple.duration;
      const radius = 8 + t * 34;
      const alpha = (1 - t) * 0.65;
      ctx.save();
      ctx.strokeStyle = `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle hover reticle
    if (input.isInside) {
      ctx.save();
      ctx.strokeStyle = input.isDown ? 'rgba(245, 158, 11, 0.9)' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(input.x, input.y, input.isDown ? 8 : 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawDiagnostics() {
    const w = state.world;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    ctx.fillText(`STATE: ${state.gameState}`, 18, 16);
    ctx.fillText(`FPS:   ${state.fps}  dt: ${(state.deltaTime * 1000).toFixed(2)} ms  DPR: ${state.dpr.toFixed(2)}x`, 18, 34);
    ctx.fillText(
      `PTR:   ${input.isInside ? `${Math.round(input.x)}, ${Math.round(input.y)}` : '--'}  down: ${input.isDown}`,
      18,
      52
    );
    ctx.fillText(
      `WORLD: P:${w.platforms.length} PV:${w.pivots.length} FP:${w.forcePoints.length} SW:${w.switches.length} W:${w.projectiles.length}`,
      18,
      70
    );
    ctx.restore();
  }

  /**
   * Renders the current frame in logical coordinates (600x800).
   */
  function render() {
    ctx.fillStyle = '#111822';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    drawGrid();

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
    ctx.fillText(`Phase 2: Core State & Architecture (${state.gameState})`, cx, cy + 94);

    drawPointerFeedback();
    drawDiagnostics();
  }

  // ---------------------------------------------------------------------------
  // Main Loop & Initialization
  // ---------------------------------------------------------------------------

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
    input.attach();
    requestAnimationFrame(gameLoop);
  }

  // Expose architecture API for inspection and upcoming phases
  window.TorqueTower = {
    LOGICAL_WIDTH,
    LOGICAL_HEIGHT,
    GAME_STATE,
    state,
    input,
    setGameState,
    resetWorld,
    hitTestCircle,
    hitTestRect,
    createPlatform,
    createPivot,
    createForcePoint,
    createSwitch,
    createProjectile,
  };

  init();
})();
