const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const orbitModel = require('../js/orbital-explorer-model.js');
const satellite = require('../js/vendor/satellite.min.js');
const catalog = require('../data/orbital-explorer/catalog.json');
const daily = require('../data/orbital-explorer/iers.json');
const csv = fs.readFileSync(path.join(__dirname, '../data/orbital-explorer/satellites.csv'), 'utf8');
const model = orbitModel(satellite, catalog, daily);

test('the snapshot covers every spacecraft exactly once, regardless of row order', () => {
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  const ids = catalog.map((s) => s.id);
  assert.equal(ids.length, 20);
  assert.equal(rows.length, ids.length);
  assert.equal(new Set(ids).size, ids.length);
  const reversed = [header, ...rows.reverse()].join('\n');
  assert.deepEqual(
    model.readCSV(reversed).map((s) => s.id),
    ids,
  );
  assert.throws(() => model.readCSV([header, ...rows.slice(1)].join('\n')), /Missing/);
  assert.throws(() => model.readCSV([header, ...rows, rows[0]].join('\n')), /repeated/);
  assert.throws(() => model.readCSV(csv.replace(catalog[0].objectId, '1999-001A')), /Unexpected/);
});

test('the entire fleet propagates to finite low Earth orbit positions', () => {
  for (const sat of model.readCSV(csv)) {
    for (const ms of [sat.epoch, sat.epoch + sat.orbitMs / 2, sat.epoch + 86400000]) {
      const { latitude, longitude, height, speed } = model.stateAt(sat, ms);
      assert.ok(Math.abs(latitude) <= Math.PI / 2, sat.name);
      assert.ok(Math.abs(longitude) <= Math.PI, sat.name);
      assert.ok(height > 100 && height < 1000, sat.name);
      assert.ok(speed > 6.5 && speed < 9, sat.name);
    }
  }
});

test('orientation uses daily IERS interpolation and falls back to UTC outside the table', () => {
  const t = (daily[0][0] - 40587) * 86400000;
  assert.deepEqual(model.orientation(t).eop, daily[0].slice(1));
  const halfway = model.orientation(t + 43200000).eop;
  assert.ok(Math.abs(halfway[0] - (daily[0][1] + daily[1][1]) / 2) < 1e-12);
  const before = model.orientation(t - 86400000);
  assert.equal(before.eop, null);
  assert.equal(before.sx, 0);
  assert.equal(before.sy, 0);
});

test('the site and the simulation catalog agree on the published entry point', () => {
  const entry = require('../data/simulations.json').find((item) => item.id === 'orbital-explorer');
  for (const name of [entry.image, entry.url]) assert.ok(fs.existsSync(path.join(__dirname, '..', name)));
  const markup = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
  const nav = (name) =>
    markup(name)
      .match(/<nav\b[^]*?<\/nav>/)[0]
      .replace(/\s+/g, ' ');
  assert.equal(nav(entry.url), nav('orbital.html'));
  for (const name of ['index.html', 'simulations.html'])
    assert.ok(markup(name).includes('href="' + entry.url + '"'));
});
