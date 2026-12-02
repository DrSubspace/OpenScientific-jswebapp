const test = require('node:test');
const assert = require('node:assert/strict');
const { OrbitalSystem, preset, diagnostics, step, clone, separation, safeStep } = require('../js/orbital-physics.js');

function evolve(system, duration, increment = 0.05) {
  for (let i = 0; i < Math.round(duration / increment); i++) system.advance(increment);
}
function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${message}: ${actual} vs ${expected}`);
}

test('a lone body follows straight-line inertial motion', () => {
  const s = new OrbitalSystem([{ id: 1, x: 2, y: -3, vx: 1.2, vy: -0.7, mass: 2 }], false);
  evolve(s, 10);
  near(s.bodies[0].x, 14, 1e-10, 'x'); near(s.bodies[0].y, -10, 1e-10, 'y');
});

test('circular binary keeps its radius and energy for many orbits', () => {
  const s = new OrbitalSystem(preset('binary'), false);
  const initial = clone(s.bodies);
  const period = 2 * Math.PI * 1.5 / Math.abs(initial[0].vy);
  evolve(s, 100);
  near(Math.hypot(s.bodies[0].x, s.bodies[0].y), 1.5, 0.00002, 'orbit radius');
  assert.ok(Math.abs(s.energyDrift) < 1e-8);
  const b = new OrbitalSystem(initial, false); b.advance(period, 20000);
  assert.ok(separation(initial, b.bodies) < 0.00003, 'returns to start after one analytic period');
});

test('close three-body encounters conserve total momentum, angular momentum, and energy', () => {
  const s = new OrbitalSystem(preset('chaos'));
  const before = diagnostics(s.bodies);
  evolve(s, 30);
  const after = diagnostics(s.bodies);
  near(after.px, before.px, 1e-10, 'x momentum'); near(after.py, before.py, 1e-10, 'y momentum');
  near(after.angular, before.angular, 1e-9, 'angular momentum');
  assert.ok(Math.abs(s.energyDrift) < 0.001, 'energy drift stays below 0.1%');
});

test('the offset is reproducible, initially tiny, and grows strongly in the chaos preset', () => {
  const s = new OrbitalSystem(preset('chaos'));
  near(s.initialSeparation, 0.001 / Math.sqrt(3), 1e-14, 'initial RMS difference');
  evolve(s, 20);
  assert.ok(s.separation / s.initialSeparation > 100, 'demonstrates sensitivity');
  const result = clone(s.bodies), twin = clone(s.twin);
  s.reset(preset('chaos')); evolve(s, 20);
  assert.deepEqual(s.bodies, result); assert.deepEqual(s.twin, twin);
});

test('identical starts stay identical under shared steps', () => {
  const a = preset('chaos'), b = clone(a);
  for (let i = 0; i < 10000; i++) {
    const dt = safeStep(a); step(a, dt); step(b, dt);
  }
  assert.equal(separation(a, b), 0);
});

test('halving steps agrees for a resolved close encounter', () => {
  const a = preset('chaos'), b = clone(a);
  let time = 0;
  while (time < 8) {
    const dt = Math.min(safeStep(a), safeStep(b), 8 - time);
    step(a, dt); step(b, dt / 2); step(b, dt / 2); time += dt;
  }
  assert.ok(separation(a, b) < 0.001, 'near-term paths converge with finer integration');
});

test('overlaps, high masses, high relative velocities, and empty systems remain finite', () => {
  const bodies = Array.from({ length: 24 }, (_, i) => ({ id: i, x: i % 2 ? 0 : 0.00001, y: 0, vx: i % 2 ? 8 : -8, vy: 0, mass: 50 }));
  const s = new OrbitalSystem(bodies);
  for (let i = 0; i < 10; i++) s.advance(0.01);
  assert.ok(s.time > 0);
  assert.ok(s.bodies.concat(s.twin).every(b => [b.x, b.y, b.vx, b.vy].every(Number.isFinite)));
  const empty = new OrbitalSystem([]); empty.advance(1);
  assert.equal(empty.separation, 0); assert.equal(empty.energyDrift, 0);
});

test('comparison and resets do not mutate the saved starting arrangement', () => {
  const bodies = preset('planetary'), saved = clone(bodies);
  const s = new OrbitalSystem(bodies); evolve(s, 2);
  assert.deepEqual(bodies, saved);
  s.reset(bodies, false);
  assert.deepEqual(s.bodies, saved); assert.deepEqual(s.twin, []); assert.equal(s.time, 0);
});
