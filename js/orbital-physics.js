/* Dependency-free softened N-body dynamics. Also loadable with require() for verification. */
(function (root) {
  'use strict';
  const G = 1;
  const SOFTENING = 0.06;
  const MAX_STEP = 1 / 480;
  const MAX_BODIES = 24;
  const COLORS = ['#00e5f2', '#ffae87', '#b19aff', '#f6d879', '#80e6b6', '#f69ac6'];
  const clone = bodies => bodies.map(body => ({ ...body }));

  function accelerations(bodies) {
    const a = bodies.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const dx = bodies[j].x - bodies[i].x, dy = bodies[j].y - bodies[i].y;
        const r2 = dx * dx + dy * dy + SOFTENING * SOFTENING;
        const force = G / (r2 * Math.sqrt(r2));
        a[i].x += dx * force * bodies[j].mass; a[i].y += dy * force * bodies[j].mass;
        a[j].x -= dx * force * bodies[i].mass; a[j].y -= dy * force * bodies[i].mass;
      }
    }
    return a;
  }

  // Kick–drift–kick (velocity Verlet). Both universes always use the same step.
  function step(bodies, dt) {
    let a = accelerations(bodies);
    bodies.forEach((b, i) => {
      b.vx += a[i].x * dt / 2; b.vy += a[i].y * dt / 2;
      b.x += b.vx * dt; b.y += b.vy * dt;
    });
    a = accelerations(bodies);
    bodies.forEach((b, i) => { b.vx += a[i].x * dt / 2; b.vy += a[i].y * dt / 2; });
  }

  // Resolve both gravitational and crossing times during close encounters.
  function safeStep(bodies) {
    let dt = MAX_STEP;
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i], b = bodies[j];
        const r = Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + SOFTENING ** 2);
        const speed = Math.hypot(a.vx - b.vx, a.vy - b.vy);
        dt = Math.min(dt, 0.006 * Math.sqrt(r ** 3 / (G * (a.mass + b.mass))), 0.006 * r / Math.max(speed, 1e-12));
      }
    }
    return dt;
  }

  function diagnostics(bodies) {
    let kinetic = 0, potential = 0, px = 0, py = 0, angular = 0;
    bodies.forEach((b, i) => {
      kinetic += b.mass * (b.vx ** 2 + b.vy ** 2) / 2;
      px += b.mass * b.vx; py += b.mass * b.vy;
      angular += b.mass * (b.x * b.vy - b.y * b.vx);
      for (let j = i + 1; j < bodies.length; j++) {
        const c = bodies[j];
        potential -= G * b.mass * c.mass / Math.sqrt((b.x - c.x) ** 2 + (b.y - c.y) ** 2 + SOFTENING ** 2);
      }
    });
    return { energy: kinetic + potential, kinetic, potential, px, py, angular };
  }

  function separation(a, b) {
    if (!a.length || a.length !== b.length) return 0;
    return Math.sqrt(a.reduce((sum, body, i) => sum + (body.x - b[i].x) ** 2 + (body.y - b[i].y) ** 2, 0) / a.length);
  }

  function centered(bodies) {
    const mass = bodies.reduce((s, b) => s + b.mass, 0);
    for (const [position, velocity] of [['x', 'vx'], ['y', 'vy']]) {
      const center = bodies.reduce((s, b) => s + b.mass * b[position], 0) / mass;
      const drift = bodies.reduce((s, b) => s + b.mass * b[velocity], 0) / mass;
      bodies.forEach(b => { b[position] -= center; b[velocity] -= drift; });
    }
    return bodies;
  }

  function preset(name) {
    let bodies;
    if (name === 'binary') {
      const distance = 3, mass = 5;
      const v = Math.sqrt(G * mass * distance ** 2 / (2 * (distance ** 2 + SOFTENING ** 2) ** 1.5));
      bodies = [{ x: -1.5, y: 0, vx: 0, vy: -v, mass }, { x: 1.5, y: 0, vx: 0, vy: v, mass }];
    } else if (name === 'planetary') {
      bodies = [{ x: 0, y: 0, vx: 0, vy: 0, mass: 20 }];
      [1.25, 2.3, 3.6].forEach((r, i) => {
        const angle = i * 2.2, v = Math.sqrt(G * 20 * r ** 2 / (r ** 2 + SOFTENING ** 2) ** 1.5);
        bodies.push({ x: r * Math.cos(angle), y: r * Math.sin(angle), vx: -v * Math.sin(angle), vy: v * Math.cos(angle), mass: 0.15 });
      });
      centered(bodies);
    } else if (name === 'empty') {
      bodies = [];
    } else {
      // The classic 3–4–5 (Pythagorean) configuration, initially at rest.
      bodies = [{ x: 1, y: 3, vx: 0, vy: 0, mass: 3 }, { x: -2, y: -1, vx: 0, vy: 0, mass: 4 }, { x: 1, y: -1, vx: 0, vy: 0, mass: 5 }];
    }
    return bodies.map((b, i) => ({ ...b, id: i + 1, color: COLORS[i % COLORS.length] }));
  }

  class OrbitalSystem {
    constructor(bodies = preset('chaos'), compare = true) { this.reset(bodies, compare); }
    reset(bodies, compare = this.compare) {
      this.bodies = clone(bodies);
      this.compare = compare;
      this.twin = compare ? clone(bodies) : [];
      // One deterministic change only; no random force is applied during evolution.
      if (this.twin.length) this.twin[0].x += 0.001;
      this.time = 0;
      this.initialSeparation = separation(this.bodies, this.twin);
      const initial = diagnostics(this.bodies);
      this.initialEnergy = initial.energy;
      this.energyScale = Math.max(Math.abs(initial.energy), (initial.kinetic + Math.abs(initial.potential)) * 1e-10, 1e-12);
    }
    advance(duration, budget = 1200) {
      let remaining = duration, steps = 0;
      while (remaining > 1e-12 && steps < budget) {
        const dt = Math.min(remaining, safeStep(this.bodies), this.compare ? safeStep(this.twin) : MAX_STEP);
        step(this.bodies, dt);
        if (this.compare) step(this.twin, dt);
        this.time += dt; remaining -= dt; steps++;
      }
      return duration - remaining;
    }
    get separation() { return separation(this.bodies, this.twin); }
    get energyDrift() { return (diagnostics(this.bodies).energy - this.initialEnergy) / this.energyScale; }
  }

  const api = { OrbitalSystem, preset, step, safeStep, diagnostics, separation, clone, COLORS, G, SOFTENING, MAX_BODIES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OrbitalPhysics = api;
})(typeof window === 'undefined' ? globalThis : window);
