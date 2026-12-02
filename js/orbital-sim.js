/* OrbitalSimulation — browser-native Canvas 2D, no dependencies. */
(function (root) {
  'use strict';
  const P = root.OrbitalPhysics;
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const number = (n, fallback, min, max) => Number.isFinite(Number(n)) && n !== '' ? clamp(Number(n), min, max) : fallback;
  let instanceCount = 0;

  class OrbitalSimulation {
    constructor(container) {
      this.container = container;
      this.abort = new AbortController();
      this.initial = P.preset('chaos');
      this.system = new P.OrbitalSystem(this.initial, true);
      this.selected = null;
      this.running = false;
      this.visible = true;
      this.rate = 1;
      this.camera = { x: 0, y: 0.4, zoom: 1 };
      this.trails = new Map();
      this.history = [];
      this.activePreset = 'chaos';
      this.lastSample = -1;
      this.lastChart = -1;
      this.lastReading = 0;
      this.prefix = `orbital-${++instanceCount}`;
      this.mount();
      this.bind();
      this.refreshBodies();
      this.resetHistory();
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas);
      if ('IntersectionObserver' in root) {
        this.intersectionObserver = new IntersectionObserver(entries => {
          this.visible = entries[0].isIntersecting;
          this.lastFrame = null;
        });
        this.intersectionObserver.observe(this.canvas);
      }
      this.resize();
      this.updateReadings();
      this.tick = this.tick.bind(this);
      this.frame = requestAnimationFrame(this.tick);
    }

    mount() {
      const id = name => `${this.prefix}-${name}`;
      this.el = document.createElement('section');
      this.el.className = 'os-sim';
      this.el.setAttribute('aria-label', 'Interactive orbital sandbox');
      this.el.innerHTML = `
        <div class="os-topline"><span class="os-live"><span class="os-dot"></span>Orbital sandbox</span><span class="os-model">2D gravity · Every body attracts every other</span></div>
        <div class="os-presets" aria-label="Starting arrangements"><span>START WITH</span>
          <button class="os-button os-chip" data-preset="chaos" aria-pressed="true">Three-body chaos</button>
          <button class="os-button os-chip" data-preset="binary" aria-pressed="false">Binary orbit</button>
          <button class="os-button os-chip" data-preset="planetary" aria-pressed="false">Planetary system</button>
          <button class="os-button os-chip" data-preset="empty" aria-pressed="false">Blank canvas</button>
        </div>
        <div class="os-workspace">
          <div class="os-stage">
            <div class="os-readings" aria-label="Live measurements">
              <div><span class="os-stat-label">Bodies</span><span class="os-stat-value" data-read="count">3 <small>/ 24</small></span></div>
              <div><span class="os-stat-label">Elapsed time</span><span class="os-stat-value"><span data-read="time">0.0</span> <small>t</small></span></div>
              <div title="Change in total energy relative to the start. Smaller is better; this measures numerical error, not chaos."><span class="os-stat-label">Energy drift</span><span class="os-stat-value"><span data-read="energy">0.000</span><small>%</small></span></div>
            </div>
            <canvas class="os-canvas" tabindex="0" aria-label="Orbital canvas. Click to place a body; drag in its direction of travel to set velocity. Click a body to edit it. Use the coordinate controls as a keyboard alternative." aria-describedby="${id('hint')}">Use the coordinate controls to place bodies. The canvas displays their motion.</canvas>
            <div class="os-view-tools" aria-label="Camera controls"><button class="os-button" data-action="zoom-out" aria-label="Zoom out">−</button><button class="os-button" data-action="zoom-in" aria-label="Zoom in">+</button><button class="os-button" data-action="fit" title="Fit all bodies in view">Fit view</button></div>
            <div class="os-stage-footer"><div class="os-legend"><span><i class="os-line"></i>Original</span><span data-ui="twin-legend"><i class="os-line os-dashed"></i>Offset copy</span></div><span data-read="view">1 grid square = 1 unit</span></div>
          </div>
          <aside class="os-panel" aria-label="Body settings">
            <div class="os-panel-heading"><h2 data-ui="editor-title">Place a body</h2><button class="os-text-button" data-action="new">+ New body</button></div>
            <p class="os-muted" data-ui="editor-hint">Click to place. Drag to give it velocity.</p>
            <div class="os-body-list" aria-label="Select a body" data-ui="bodies"></div>
            <div class="os-field"><span class="os-field-top">Mass <input data-field="mass" type="number" min="0.1" max="50" step="0.1" value="1" aria-label="Mass in simulation units"></span><input data-slider="mass" type="range" min="0.1" max="50" step="0.1" value="1" aria-label="Adjust mass"></div>
            <div class="os-field"><span class="os-field-top">Speed <input data-field="speed" type="number" min="0" max="8" step="0.05" value="0" aria-label="Speed in units per time"></span><input data-slider="speed" type="range" min="0" max="8" step="0.05" value="0" aria-label="Adjust speed"></div>
            <div class="os-field"><span class="os-field-top">Direction ° <input data-field="angle" type="number" min="0" max="360" step="1" value="0" aria-label="Direction in degrees"></span><input data-slider="angle" type="range" min="0" max="360" step="1" value="0" aria-label="Adjust direction"><span class="os-direction"><span>0° → right</span><span>90° ↑ up</span></span></div>
            <details class="os-coordinates"><summary>Place by coordinates</summary><div class="os-xy"><label>x <input data-field="x" aria-label="Horizontal position" type="number" min="-1000" max="1000" step="0.1" value="0"></label><label>y <input data-field="y" aria-label="Vertical position" type="number" min="-1000" max="1000" step="0.1" value="0"></label></div><button class="os-button" data-action="add">Add body here</button></details>
            <button class="os-button os-remove" data-action="remove" disabled>Remove selected body</button>
          </aside>
        </div>
        <div class="os-transport"><div class="os-actions">
          <button class="os-button os-primary" data-action="play">▶ Run simulation</button>
          <button class="os-button" data-action="reset" title="Restore the last starting arrangement">↺ Reset</button>
          <button class="os-button" data-action="step" title="Advance by 0.05 simulation time units">Step</button>
          <label class="os-speed">Time scale <select data-field="rate" aria-label="Time scale"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select></label>
          <label class="os-check os-trails"><input data-field="trails" type="checkbox" checked>Show trails</label>
        </div><p class="os-hint" id="${id('hint')}" data-ui="hint" role="status">Three bodies, initially at rest. Press Run and watch a close encounter change everything.</p></div>
        <div class="os-chaos">
          <div><label class="os-check"><input type="checkbox" data-field="compare" checked>Compare a tiny change</label><p>The dashed copy starts with body 1 shifted just +0.001 in x. Watch the two futures separate.</p></div>
          <div class="os-divergence"><span class="os-stat-label">Separation growth</span><output class="os-growth" data-read="growth">1.0×</output><span class="os-muted" data-read="distance">0.00058 units RMS</span></div>
          <div class="os-chart-wrap"><canvas class="os-chart" role="img" aria-label="History of the separation between matching bodies, on a logarithmic scale"></canvas><div class="os-chart-label">SEPARATION · LOG SCALE · TIME →</div></div>
        </div>`;
      this.container.append(this.el);
      this.canvas = this.el.querySelector('.os-canvas');
      this.ctx = this.canvas.getContext('2d');
      this.chart = this.el.querySelector('.os-chart');
      this.chartCtx = this.chart.getContext('2d');
      this.fields = Object.fromEntries([...this.el.querySelectorAll('[data-field]')].map(el => [el.dataset.field, el]));
      this.sliders = Object.fromEntries([...this.el.querySelectorAll('[data-slider]')].map(el => [el.dataset.slider, el]));
      this.reads = Object.fromEntries([...this.el.querySelectorAll('[data-read]')].map(el => [el.dataset.read, el]));
      this.ui = Object.fromEntries([...this.el.querySelectorAll('[data-ui]')].map(el => [el.dataset.ui, el]));
      this.actions = Object.fromEntries([...this.el.querySelectorAll('[data-action]')].map(el => [el.dataset.action, el]));
    }

    on(target, event, fn, extra = {}) { target.addEventListener(event, fn, { signal: this.abort.signal, ...extra }); }

    bind() {
      this.el.querySelectorAll('[data-preset]').forEach(button => this.on(button, 'click', () => this.loadPreset(button.dataset.preset)));
      this.on(this.actions.play, 'click', () => this.setRunning(!this.running));
      this.on(this.actions.reset, 'click', () => {
        this.setRunning(false);
        this.system.reset(this.initial, this.fields.compare.checked);
        this.selected = null; this.refreshBodies(); this.resetHistory(); this.fitView();
        this.hint('Starting arrangement restored. Press Run to replay the same experiment.');
      });
      this.on(this.actions.step, 'click', () => {
        this.setRunning(false);
        const advanced = this.system.advance(0.05);
        this.sample(); this.updateReadings(); this.render();
        this.hint(`Advanced ${advanced.toFixed(3)} time units. Press Step again or Run to continue.`);
      });
      this.on(this.actions.new, 'click', () => this.select(null));
      this.on(this.actions.remove, 'click', () => {
        this.system.bodies = this.system.bodies.filter(b => b.id !== this.selected);
        this.selected = null; this.commitSetup(); this.select(null);
        this.hint('Body removed. The current arrangement is the new starting point.');
      });
      this.on(this.actions.add, 'click', () => {
        const x = number(this.fields.x.value, 0, -1000, 1000), y = number(this.fields.y.value, 0, -1000, 1000);
        const { vx, vy } = this.velocity();
        this.addBody(x, y, vx, vy); this.fitView();
      });
      this.on(this.actions['zoom-in'], 'click', () => this.zoom(1.3));
      this.on(this.actions['zoom-out'], 'click', () => this.zoom(1 / 1.3));
      this.on(this.actions.fit, 'click', () => this.fitView());
      for (const key of ['mass', 'speed', 'angle']) {
        this.on(this.fields[key], 'input', () => {
          const field = this.fields[key], value = Number(field.value);
          // Apply complete, in-range values immediately without disturbing typing
          // intermediate states such as an empty field or a decimal separator.
          if (field.value !== '' && Number.isFinite(value) && value >= Number(field.min) && value <= Number(field.max)) this.editField(key, value, false);
        });
        this.on(this.fields[key], 'change', () => this.editField(key, this.fields[key].value));
        this.on(this.sliders[key], 'input', () => this.editField(key, this.sliders[key].value));
      }
      this.on(this.fields.rate, 'change', () => { this.rate = Number(this.fields.rate.value); });
      this.on(this.fields.trails, 'change', () => this.render());
      this.on(this.fields.compare, 'change', () => {
        this.setRunning(false);
        this.system.reset(this.initial, this.fields.compare.checked);
        this.selected = null; this.refreshBodies(); this.resetHistory(); this.render();
        this.hint('Rewound to the starting arrangement. Both copies use the same gravity and time steps.');
      });
      this.on(this.canvas, 'pointerdown', event => this.pointerDown(event));
      this.on(this.canvas, 'pointermove', event => this.pointerMove(event));
      this.on(this.canvas, 'pointerup', event => this.pointerUp(event));
      this.on(this.canvas, 'pointercancel', () => { this.drag = null; this.render(); });
      this.on(this.canvas, 'lostpointercapture', () => { this.drag = null; });
      this.on(this.canvas, 'contextmenu', event => event.preventDefault());
      this.on(this.canvas, 'keydown', event => {
        if (event.code === 'Space') { event.preventDefault(); this.setRunning(!this.running); }
        else if (event.key === 'Escape') { this.drag = null; this.render(); }
        else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault();
          this.camera.x += (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0) * 30 / this.scale;
          this.camera.y += (event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0) * 30 / this.scale;
          this.render();
        }
      });
      this.on(document, 'visibilitychange', () => { this.lastFrame = null; });
    }

    hint(message) { this.ui.hint.textContent = message; }

    velocity() {
      const speed = number(this.fields.speed.value, 0, 0, 8);
      const angle = number(this.fields.angle.value, 0, 0, 360) * Math.PI / 180;
      return { vx: speed * Math.cos(angle), vy: speed * Math.sin(angle) };
    }

    editField(key, value, normalize = true) {
      const limits = { mass: [0.1, 50, 1], speed: [0, 8, 0], angle: [0, 360, 0] }[key];
      value = number(value, limits[2], limits[0], limits[1]);
      if (normalize) this.fields[key].value = value;
      this.sliders[key].value = value;
      const body = this.system.bodies.find(b => b.id === this.selected);
      if (body) {
        // Changing mass alone must not clamp a dynamically acquired velocity.
        if (key === 'mass') body.mass = value;
        else Object.assign(body, this.velocity());
        this.commitSetup();
        this.hint('Body updated. Editing makes the current arrangement a new experiment at t = 0.');
      }
    }

    select(id) {
      this.selected = id;
      const body = this.system.bodies.find(b => b.id === id);
      if (body) {
        this.setRunning(false);
        const speed = Math.hypot(body.vx, body.vy);
        const angle = (Math.atan2(body.vy, body.vx) * 180 / Math.PI + 360) % 360;
        for (const [key, value] of Object.entries({ mass: body.mass, speed: speed.toFixed(3), angle: angle.toFixed(1), x: body.x.toFixed(3), y: body.y.toFixed(3) })) {
          this.fields[key].value = value;
          if (this.sliders[key]) this.sliders[key].value = value;
        }
      }
      this.refreshBodies(); this.render();
    }

    refreshBodies() {
      this.ui.bodies.replaceChildren();
      this.system.bodies.forEach(body => {
        const button = document.createElement('button');
        button.className = 'os-body'; button.textContent = body.id;
        button.style.setProperty('--body-color', body.color);
        button.setAttribute('aria-label', `Select body ${body.id}, mass ${body.mass}`);
        button.setAttribute('aria-pressed', String(body.id === this.selected));
        button.addEventListener('click', () => this.select(body.id));
        this.ui.bodies.append(button);
      });
      this.ui['editor-title'].textContent = this.selected === null ? 'Place a body' : `Body ${this.selected}`;
      this.ui['editor-hint'].textContent = this.selected === null ? 'Click to place. Drag to give it velocity.' : 'Edit below, or drag this body to aim.';
      this.actions.remove.disabled = this.selected === null;
      this.actions.add.disabled = this.system.bodies.length >= P.MAX_BODIES;
      this.actions.play.disabled = this.system.bodies.length === 0;
      this.actions.step.disabled = this.system.bodies.length === 0;
      this.updateReadings();
    }

    setRunning(running) {
      const wasRunning = this.running;
      this.running = running && this.system.bodies.length > 0;
      this.actions.play.textContent = this.running ? 'Ⅱ Pause' : '▶ Run simulation';
      this.actions.play.setAttribute('aria-pressed', String(this.running));
      this.lastFrame = null;
      if (this.running) { this.drag = null; this.selected = null; this.refreshBodies(); this.hint('Click the canvas to pause and place a body. Shift-drag to pan. Use Fit view to find escaping bodies.'); }
      else if (wasRunning) this.hint('Paused. Click a body to edit it, add another, or press Run to continue.');
      this.render();
    }

    commitSetup() {
      this.setRunning(false);
      this.activePreset = null;
      this.el.querySelectorAll('[data-preset]').forEach(b => b.setAttribute('aria-pressed', 'false'));
      this.initial = P.clone(this.system.bodies);
      this.system.reset(this.initial, this.fields.compare.checked);
      this.resetHistory(); this.refreshBodies(); this.render();
    }

    addBody(x, y, vx, vy) {
      if (this.system.bodies.length >= P.MAX_BODIES) { this.hint('The sandbox holds 24 bodies. Remove one to make room.'); return; }
      const id = Math.max(0, ...this.system.bodies.map(b => b.id)) + 1;
      const mass = number(this.fields.mass.value, 1, 0.1, 50);
      this.system.bodies.push({ id, x, y, vx, vy, mass, color: P.COLORS[(id - 1) % P.COLORS.length] });
      this.selected = id; this.commitSetup(); this.select(id);
      this.hint(`Body ${id} placed. Click elsewhere to add another, or press Run to release the system.`);
    }

    loadPreset(name) {
      this.setRunning(false); this.activePreset = name;
      this.initial = P.preset(name); this.selected = null;
      this.system.reset(this.initial, this.fields.compare.checked);
      this.el.querySelectorAll('[data-preset]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.preset === name)));
      this.fields.mass.value = this.sliders.mass.value = 1;
      this.fields.speed.value = this.sliders.speed.value = 0;
      this.fields.angle.value = this.sliders.angle.value = 0;
      this.fields.x.value = this.fields.y.value = 0;
      this.resetHistory(); this.refreshBodies(); this.fitView();
      this.hint({ chaos: 'Three bodies, initially at rest. Press Run and watch a close encounter change everything.', binary: 'Two equal masses in a circular orbit. Compare this regular motion with three-body chaos.', planetary: 'A heavy central body and three light companions. Every body moves and pulls on the others.', empty: 'Your universe starts here. Choose a mass, then click and drag to launch your first body.' }[name]);
    }

    eventPoint(event) {
      const rect = this.canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }
    toWorld(point) { return { x: (point.x - this.width / 2) / this.scale + this.camera.x, y: (this.height * 0.54 - point.y) / this.scale + this.camera.y }; }
    toScreen(point) { return { x: (point.x - this.camera.x) * this.scale + this.width / 2, y: this.height * 0.54 - (point.y - this.camera.y) * this.scale }; }
    get scale() { return Math.min(this.width / 10.5, this.height / 8.5) * this.camera.zoom; }
    radius(body) { return 4 + Math.cbrt(body.mass) * 2; }

    pointerDown(event) {
      if (this.drag || (event.button !== 0 && event.button !== 2)) return;
      event.preventDefault(); this.canvas.focus({ preventScroll: true });
      const point = this.eventPoint(event);
      this.canvas.setPointerCapture(event.pointerId);
      if (event.shiftKey || event.button === 2) {
        this.drag = { type: 'pan', pointerId: event.pointerId, start: point, camera: { ...this.camera } }; return;
      }
      this.setRunning(false);
      const body = [...this.system.bodies].reverse().find(b => {
        const p = this.toScreen(b); return Math.hypot(p.x - point.x, p.y - point.y) < Math.max(16, this.radius(b) + 5);
      });
      this.select(body ? body.id : null);
      this.drag = { type: body ? 'velocity' : 'add', pointerId: event.pointerId, start: point, end: point, origin: body ? { x: body.x, y: body.y } : this.toWorld(point), id: body?.id };
      this.render();
    }

    pointerMove(event) {
      if (!this.drag || event.pointerId !== this.drag.pointerId) return;
      const point = this.eventPoint(event);
      if (this.drag.type === 'pan') {
        this.camera.x = this.drag.camera.x - (point.x - this.drag.start.x) / this.scale;
        this.camera.y = this.drag.camera.y + (point.y - this.drag.start.y) / this.scale;
      } else this.drag.end = point;
      this.render();
    }

    dragVelocity(drag) {
      const end = this.toWorld(drag.end);
      let vx = (end.x - drag.origin.x) * 0.8, vy = (end.y - drag.origin.y) * 0.8;
      const speed = Math.hypot(vx, vy);
      if (speed > 8) { vx *= 8 / speed; vy *= 8 / speed; }
      return { vx, vy };
    }

    pointerUp(event) {
      if (!this.drag || event.pointerId !== this.drag.pointerId) return;
      const drag = this.drag; this.drag = null;
      if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
      if (drag.type === 'pan') return;
      drag.end = this.eventPoint(event);
      const moved = Math.hypot(drag.end.x - drag.start.x, drag.end.y - drag.start.y) > 6;
      const velocity = moved ? this.dragVelocity(drag) : this.velocity();
      if (drag.type === 'add') this.addBody(drag.origin.x, drag.origin.y, velocity.vx, velocity.vy);
      else if (moved) {
        const body = this.system.bodies.find(b => b.id === drag.id);
        Object.assign(body, velocity); this.commitSetup(); this.select(body.id);
        this.hint('Launch velocity updated. The arrow points in the direction of travel.');
      }
      this.render();
    }

    zoom(factor) { this.camera.zoom = clamp(this.camera.zoom * factor, 0.0001, 15); this.render(); }
    fitView() {
      const bodies = [...this.system.bodies, ...this.system.twin];
      if (!bodies.length) this.camera = { x: 0, y: 0, zoom: 1 };
      else {
        const minX = Math.min(...bodies.map(b => b.x)), maxX = Math.max(...bodies.map(b => b.x));
        const minY = Math.min(...bodies.map(b => b.y)), maxY = Math.max(...bodies.map(b => b.y));
        this.camera.x = (minX + maxX) / 2; this.camera.y = (minY + maxY) / 2;
        const base = Math.min(this.width / 10.5, this.height / 8.5);
        this.camera.zoom = clamp(Math.min((this.width - 90) / Math.max(maxX - minX, 7), (this.height - 160) / Math.max(maxY - minY, 5)) / base, 0.0001, 1.5);
      }
      this.render();
    }

    resetHistory() {
      this.trails.clear(); this.history = []; this.lastSample = -1; this.lastChart = -1;
      this.sample(); this.updateReadings();
    }
    sample() {
      if (this.system.time - this.lastSample >= 0.025) {
        for (const [prefix, bodies] of [['a', this.system.bodies], ['b', this.system.twin]]) {
          for (const body of bodies) {
            const key = prefix + body.id;
            if (!this.trails.has(key)) this.trails.set(key, []);
            const points = this.trails.get(key); points.push({ x: body.x, y: body.y });
            if (points.length > 900) points.shift();
          }
        }
        this.lastSample = this.system.time;
      }
      if (this.system.time - this.lastChart >= 0.12) {
        this.history.push({ time: this.system.time, value: this.system.separation });
        if (this.history.length > 300) this.history.shift();
        this.lastChart = this.system.time;
      }
    }

    updateReadings() {
      const n = this.system.bodies.length;
      this.reads.count.innerHTML = `${n} <small>/ 24</small>`;
      this.reads.time.textContent = this.system.time.toFixed(2);
      const drift = Math.abs(this.system.energyDrift) * 100;
      this.reads.energy.textContent = drift < 10 ? drift.toFixed(3) : drift.toFixed(1);
      this.reads.energy.style.color = drift > 1 ? '#ffae87' : '';
      const enabled = this.system.compare && n > 0;
      const growth = enabled ? this.system.separation / this.system.initialSeparation : 0;
      this.reads.growth.textContent = enabled ? `${growth < 1000 ? growth.toFixed(1) : growth < 1e6 ? (growth / 1000).toFixed(1) + 'k' : growth.toExponential(1)}×` : '—';
      this.reads.distance.textContent = enabled ? `${this.system.separation < 0.01 ? this.system.separation.toFixed(5) : this.system.separation.toFixed(3)} units RMS` : this.system.compare ? 'Add a body to compare' : 'Comparison is off';
      this.ui['twin-legend'].hidden = !this.system.compare;
      const firstId = this.system.bodies[0]?.id ?? 1;
      this.el.querySelector('.os-chaos p').textContent = `The dashed copy starts with body ${firstId} shifted just +0.001 in x. Watch the two futures separate.`;
      this.renderChart();
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      this.width = rect.width; this.height = rect.height;
      this.dpr = Math.min(root.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.width * this.dpr); this.canvas.height = Math.round(this.height * this.dpr);
      this.chart.width = 180 * this.dpr; this.chart.height = 55 * this.dpr;
      this.render(); this.renderChart();
    }

    tick(now) {
      if (this.destroyed) return;
      const dt = this.lastFrame === null || this.lastFrame === undefined ? 0 : Math.min((now - this.lastFrame) / 1000, 0.05);
      this.lastFrame = now;
      if (this.visible && !document.hidden && this.running && dt > 0) {
        this.system.advance(dt * this.rate);
        if (!this.system.bodies.concat(this.system.twin).every(b => [b.x, b.y, b.vx, b.vy].every(Number.isFinite))) {
          this.system.reset(this.initial, this.fields.compare.checked); this.setRunning(false); this.resetHistory();
          this.hint('The calculation exceeded its numerical range. The starting arrangement has been restored.');
        }
        this.sample(); this.render();
      }
      if (now - this.lastReading > 120 && this.visible) { this.updateReadings(); this.lastReading = now; }
      this.frame = requestAnimationFrame(this.tick);
    }

    arrow(from, vx, vy, color) {
      const start = this.toScreen(from), end = this.toScreen({ x: from.x + vx / 0.8, y: from.y + vy / 0.8 });
      if (Math.hypot(end.x - start.x, end.y - start.y) < 4) return;
      const ctx = this.ctx, angle = Math.atan2(end.y - start.y, end.x - start.x);
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.4; ctx.globalAlpha = 0.75;
      ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(end.x, end.y);
      ctx.lineTo(end.x - 8 * Math.cos(angle - 0.4), end.y - 8 * Math.sin(angle - 0.4));
      ctx.lineTo(end.x - 8 * Math.cos(angle + 0.4), end.y - 8 * Math.sin(angle + 0.4)); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
    }

    render() {
      if (!this.width || !this.height) return;
      const ctx = this.ctx, w = this.width, h = this.height;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, w * 0.7);
      bg.addColorStop(0, '#15172b'); bg.addColorStop(1, '#0b0d18'); ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      const grid = 2 ** Math.ceil(Math.log2(34 / this.scale));
      const worldTL = this.toWorld({ x: 0, y: 0 }), worldBR = this.toWorld({ x: w, y: h });
      ctx.lineWidth = 1; ctx.strokeStyle = '#ffffff06'; ctx.beginPath();
      for (let x = Math.ceil(worldTL.x / grid) * grid; x < worldBR.x; x += grid) { const p = this.toScreen({ x, y: 0 }); ctx.moveTo(p.x, 0); ctx.lineTo(p.x, h); }
      for (let y = Math.ceil(worldBR.y / grid) * grid; y < worldTL.y; y += grid) { const p = this.toScreen({ x: 0, y }); ctx.moveTo(0, p.y); ctx.lineTo(w, p.y); }
      ctx.stroke();
      const origin = this.toScreen({ x: 0, y: 0 });
      ctx.strokeStyle = '#b9c5ff18'; ctx.beginPath(); ctx.moveTo(origin.x - 6, origin.y); ctx.lineTo(origin.x + 6, origin.y); ctx.moveTo(origin.x, origin.y - 6); ctx.lineTo(origin.x, origin.y + 6); ctx.stroke();

      if (this.fields.trails.checked) {
        for (const [prefix, bodies] of [['b', this.system.twin], ['a', this.system.bodies]]) {
          for (const body of bodies) {
            const points = this.trails.get(prefix + body.id) || [];
            ctx.strokeStyle = prefix === 'b' ? '#c5a7ff' : body.color;
            ctx.lineWidth = prefix === 'b' ? 1 : 1.5; ctx.setLineDash(prefix === 'b' ? [4, 5] : []);
            // Fade older segments while keeping all stored positions in world space.
            for (let section = 0; section < 4; section++) {
              const start = Math.floor(section * points.length / 4), end = Math.min(points.length, Math.ceil((section + 1) * points.length / 4) + 1);
              ctx.globalAlpha = (section + 1) * (prefix === 'b' ? 0.12 : 0.19); ctx.beginPath();
              for (let i = start; i < end; i++) { const p = this.toScreen(points[i]); if (i === start) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); }
              ctx.stroke();
            }
          }
        }
      }
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      for (const body of this.system.twin) {
        const p = this.toScreen(body), radius = this.radius(body) + 3;
        ctx.strokeStyle = '#c5a7ff'; ctx.lineWidth = 1; ctx.globalAlpha = 0.7; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); ctx.stroke();
        if (this.system.separation * this.scale > 16) {
          ctx.fillStyle = '#c5a7ff'; ctx.font = '10px Inter, sans-serif';
          ctx.fillText(`${String(body.id).padStart(2, '0')}′`, p.x + radius + 5, p.y + radius + 8);
        }
      }
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      let offscreen = 0;
      for (const body of this.system.bodies) {
        const p = this.toScreen(body), radius = this.radius(body);
        if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) { offscreen++; continue; }
        if (!this.running && !this.drag) this.arrow(body, body.vx, body.vy, body.color);
        const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius * 4);
        glow.addColorStop(0, body.color + '35'); glow.addColorStop(1, body.color + '00');
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, radius * 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = body.color; ctx.shadowColor = body.color; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffffaa'; ctx.beginPath(); ctx.arc(p.x - radius / 4, p.y - radius / 4, radius / 3, 0, Math.PI * 2); ctx.fill();
        if (body.id === this.selected) { ctx.strokeStyle = body.color; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x, p.y, radius + 6, 0, Math.PI * 2); ctx.stroke(); }
        ctx.font = '11px Inter, sans-serif'; ctx.fillStyle = body.color; ctx.fillText(String(body.id).padStart(2, '0'), p.x + radius + 8, p.y - radius - 4);
      }
      if (this.drag && this.drag.type !== 'pan') {
        const { vx, vy } = this.dragVelocity(this.drag), p = this.toScreen(this.drag.origin);
        this.arrow(this.drag.origin, vx, vy, '#e3dbff');
        ctx.strokeStyle = '#e3dbff'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.arc(p.x, p.y, 12, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#e3dbff'; ctx.font = '11px Inter, sans-serif';
        ctx.fillText(`v = ${Math.hypot(vx, vy).toFixed(2)}`, clamp(this.drag.end.x + 12, 12, w - 76), clamp(this.drag.end.y - 10, 100, h - 20));
      }
      if (!this.system.bodies.length && !this.drag) {
        ctx.textAlign = 'center'; ctx.fillStyle = '#c6c6d6'; ctx.font = '500 19px Outfit, sans-serif'; ctx.fillText('A little gravity goes a long way.', w / 2, h / 2 - 5);
        ctx.fillStyle = '#85859a'; ctx.font = '11px Inter, sans-serif'; ctx.fillText('Click to place a body. Drag to set it in motion.', w / 2, h / 2 + 22); ctx.textAlign = 'left';
      }
      this.reads.view.textContent = offscreen ? `${offscreen} offscreen · use Fit view` : `1 grid square = ${Number(grid.toPrecision(3))} units`;
    }

    renderChart() {
      if (!this.dpr) return;
      const ctx = this.chartCtx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, 180, 55);
      ctx.strokeStyle = '#ffffff12'; ctx.lineWidth = 1;
      for (const y of [8, 29, 50]) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(180, y); ctx.stroke(); }
      if (!this.system.compare || !this.system.bodies.length || !this.history.length) {
        this.chart.setAttribute('aria-label', 'Separation history is empty. Add bodies and enable comparison to begin.');
        return;
      }
      const values = this.history.map(p => Math.log10(Math.max(p.value, 1e-12)));
      const min = Math.min(...values) - 0.2, max = Math.max(min + 1, ...values) + 0.2;
      const t0 = this.history[0].time, span = Math.max(1, this.history.at(-1).time - t0);
      ctx.strokeStyle = '#bba1f7'; ctx.lineWidth = 1.5; ctx.beginPath();
      values.forEach((v, i) => { const x = 2 + (this.history[i].time - t0) / span * 176, y = 51 - (v - min) / (max - min) * 47; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.stroke();
      this.chart.setAttribute('aria-label', `Separation over time on a logarithmic scale. Current RMS separation ${this.system.separation.toPrecision(3)} units.`);
    }

    destroy() {
      this.destroyed = true; cancelAnimationFrame(this.frame); this.abort.abort();
      this.resizeObserver.disconnect(); this.intersectionObserver?.disconnect(); this.el.remove();
    }
  }
  root.OrbitalSimulation = OrbitalSimulation;
})(window);
