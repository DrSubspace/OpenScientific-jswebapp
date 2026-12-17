'use strict';
const $ = (id) => document.getElementById(id);
const { sin, cos, atan2, asin, sqrt, hypot, PI, abs, max, min } = Math;
const rad = PI / 180,
  day = 86400000,
  radius = 6378.137,
  polar = 6356.7523142;
const clamp = (n, lo, hi) => min(hi, max(lo, n));
const formatDate = (t) =>
  new Date(t).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

async function startExplorer() {
  async function load(name) {
    const response = await fetch('data/orbital-explorer/' + name, { cache: 'no-cache' });
    if (!response.ok) throw Error('Could not load ' + name + ' (' + response.status + ').');
    return name.endsWith('.csv') ? response.text() : response.json();
  }

  const [catalog, daily, csv] = await Promise.all([
    load('catalog.json'),
    load('iers.json'),
    load('satellites.csv'),
  ]);
  const { readCSV, propagate, stateAt, orientation, earthFixed } = orbitModel(satellite, catalog, daily);
  let sats = readCSV(csv);

  const canvas = $('view'),
    ctx = canvas.getContext('2d');
  const earth = document.createElement('canvas'),
    stars = document.createElement('canvas');
  let W,
    H,
    R,
    cx,
    cy,
    dpr,
    zoom = 1,
    yaw = 0,
    pitch = 0,
    selected = 0;
  let visible = sats.map((s, i) => i),
    hovered = -1,
    hits = [];
  let live = true,
    playing = true,
    rate = 1,
    anchorTime = Date.now(),
    anchorNow = performance.now();
  let dirty = true,
    drag = null,
    textureKey = '',
    lastFrame = 0,
    lastUI = 0,
    loaded = false;
  let dayMap, nightMap, clouds;
  const texW = 4096,
    texH = 2048;
  const times = () =>
    live ? Date.now() : anchorTime + (playing ? (performance.now() - anchorNow) * rate : 0);
  const degrees = (n) => n / rad;
  function setTime(t, speed, run, real = false) {
    anchorTime = t;
    anchorNow = performance.now();
    rate = speed;
    playing = run;
    live = real;
    dirty = true;
    $('pause').classList.toggle('paused', !run);
    $('pause').title = run ? 'Pause' : 'Play';
    $('pause').setAttribute('aria-label', $('pause').title);
    $('mode').textContent = live ? 'Now' : run ? 'Sim' : 'Paused';
    $('mode').classList.toggle('sim', !live);
    $('live').classList.toggle('live', live);
    $('currentLabel').textContent = hasCurrentData() ? 'Live time' : 'Replay';

    for (const b of $('rates').children) b.classList.toggle('active', parseInt(b.textContent) === rate);
  }
  $('pause').onclick = () => setTime(times(), rate, !playing);
  $('back').onclick = () => setTime(times() - 60000, rate, playing);
  $('next').onclick = () => setTime(times() + 60000, rate, playing);
  // A fixed snapshot can age out. Keep the whole fleet explorable near its epochs.
  function hasCurrentData() {
    const [start, end] = limits();
    return Date.now() >= start && Date.now() <= end;
  }
  function startClock() {
    if (hasCurrentData()) setTime(Date.now(), 1, true, true);
    else setTime(sats[selected].epoch, 1, true);
  }
  $('live').onclick = startClock;
  for (const b of $('rates').children) b.onclick = () => setTime(times(), parseInt(b.textContent), true);
  startClock();

  function sunAt(t) {
    const date = new Date(t);
    const [x, y, z] = satellite.sunPos(satellite.jday(date)).rsun;
    return earthFixed({ x, y, z }, orientation(date.getTime()));
  }
  // Axes of the camera in the Earth-fixed frame. North is up in the viewport.
  function axes(lon, lat) {
    const a = cos(lon),
      b = sin(lon),
      c = cos(lat),
      d = sin(lat);
    return [
      { x: -b, y: a, z: 0 },
      { x: -d * a, y: -d * b, z: c },
      { x: c * a, y: c * b, z: d },
    ];
  }
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  function home() {
    const ms = clamp(times(), ...limits()),
      sun = sunAt(ms);
    const points = visible
      .filter((i) => abs(ms - sats[i].epoch) <= 7 * day)
      .map((i) => stateAt(sats[i], ms).position);
    const focus = stateAt(sats[selected], ms).position;
    let best = -Infinity;
    // Favor a sunlit view with enough perspective to see the selected nadir.
    for (let lon = -180; lon < 180; lon += 10)
      for (let lat = -60; lat <= 60; lat += 10) {
        const front = axes(lon * rad, lat * rad)[2];
        const depths = points.map((p) => dot(p, front) / radius);
        const sunlight = dot(sun, front);
        const score =
          -abs(sunlight - 0.52) * 2.6 -
          abs(lat - 20) * 0.007 +
          depths.filter((z) => z > 0).length * 0.08 -
          abs(dot(focus, front) / radius - 0.56) * 2;
        if (score > best) {
          yaw = lon * rad;
          pitch = lat * rad;
          best = score;
        }
      }
    zoom = 1;
    dirty = true;
  }
  function center() {
    const p = stateAt(sats[selected], clamp(times(), ...limits())).position;
    yaw = atan2(p.y, p.x);
    pitch = atan2(p.z, hypot(p.x, p.y));
    dirty = true;
  }
  function choose(i, focus = false) {
    selected = i;
    const sat = sats[i];
    if (live && !hasCurrentData()) startClock();
    $('detail').style.setProperty('--selected', sat.color);
    $('name').textContent = sat.name;
    $('norad').textContent = sat.id;
    $('date').textContent = formatDate(sat.date);
    $('operator').textContent = sat.operator + ' · ' + sat.type;
    $('orbitType').textContent = sat.inclination > 90 ? 'Sun-synchronous' : 'Inclined LEO';
    $('launch').textContent = sat.mission + ' ↗';
    $('launch').href = 'https://rocketlabcorp.com/missions/launches/' + sat.slug + '/';
    const more = document.createElement('a');
    more.href = sat.source;
    more.target = '_blank';
    more.rel = 'noopener';
    more.textContent = 'Source ↗';
    $('description').replaceChildren(sat.description + ' ', more);
    for (const [n, b] of [...$('sats').children].entries()) {
      b.classList.toggle('active', n === i);
      b.setAttribute('aria-pressed', n === i);
    }
    if (focus) {
      center();
      const list = $('sats'),
        item = list.children[i];
      const a = item.getBoundingClientRect(),
        b = list.getBoundingClientRect();
      if (a.top < b.top || a.bottom > b.bottom) list.scrollTop += a.top - b.top;
      if (a.left < b.left || a.right > b.right) list.scrollLeft += a.left - b.left;
    }
    dirty = true;
  }
  for (const family of new Set(sats.map((s) => s.family))) $('mission').add(new Option(family, family));
  function hover(i) {
    if (hovered !== i) {
      hovered = i;
      dirty = true;
    }
  }
  sats.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'sat';
    b.style.setProperty('--c', s.color);
    const title = document.createElement('strong'),
      sub = document.createElement('span');
    sub.textContent = s.operator + ' · ' + s.id;
    title.append(s.name, sub);
    const pin = document.createElement('i');
    pin.className = 'pin';
    b.append($('satIcon').content.cloneNode(true), title, pin);
    b.onpointerenter = () => hover(i);
    b.onpointerleave = () => hover(-1);
    b.onclick = () => choose(i, true);
    $('sats').append(b);
    const tag = document.createElement('button');
    tag.className = 'tag';
    tag.style.setProperty('--c', s.color);
    tag.hidden = true;
    tag.textContent = s.name;
    tag.onclick = () => {
      hover(-1);
      choose(i, true);
    };
    tag.onpointerleave = () => hover(-1);
    $('badges').append(tag);
  });
  function filter() {
    const q = $('search').value.trim().toLowerCase();
    visible = [];
    hover(-1);
    sats.forEach((s, i) => {
      const orbit = s.inclination > 90 ? 'SSO' : 'Inclined';
      const terms = [
        s.name,
        s.catalogName,
        s.operator,
        s.type,
        s.id,
        s.objectId,
        s.family,
        s.mission,
        orbit,
        'LEO',
        orbit === 'SSO' ? 'sun-synchronous' : '',
      ];
      const match =
        terms.join(' ').toLowerCase().includes(q) &&
        (!$('mission').value || s.family === $('mission').value) &&
        ['', 'LEO', orbit].includes($('orbit').value);
      $('sats').children[i].hidden = !match;
      if (match) visible.push(i);
      else $('badges').children[i].hidden = true;
    });
    $('count').textContent = visible.length;
    $('empty').hidden = visible.length > 0;
    $('detail').classList.toggle('no-match', !visible.length);
    $('sats').hidden = !visible.length;
    $('sats').scrollTop = $('sats').scrollLeft = 0;
    if (visible.length && !visible.includes(selected)) {
      choose(visible[0]);
      center();
    }
    dirty = true;
  }
  for (const k of ['search', 'mission', 'orbit']) $(k).oninput = filter;
  $('clear').onclick = () => {
    $('search').value = $('mission').value = $('orbit').value = '';
    filter();
  };
  $('locate').onclick = center;
  $('reset').onclick = home;
  $('fold').onclick = () => {
    const folded = $('display').classList.toggle('folded');
    $('fold').setAttribute('aria-expanded', String(!folded));
    $('fold').title = (folded ? 'Expand' : 'Collapse') + ' display settings';
  };
  function updateEpochs() {
    $('epochs').textContent = sats
      .map(
        (s) => s.name + '   ·   ' + new Date(s.epoch).toISOString().slice(0, 19).replace('T', ' ') + ' UTC',
      )
      .join('\n');
  }
  $('source').onclick = $('info').onclick = () => {
    showOrientation(times());
    updateEpochs();
    $('about').showModal();
  };
  $('upload').onclick = () => $('file').click();
  $('file').onchange = async () => {
    if (!$('file').files.length) return;
    try {
      const data = await $('file').files[0].text();
      const incoming = new Map(readCSV(data, true).map((s) => [s.id, s]));
      let count = 0;
      sats = sats.map((s) => {
        const next = incoming.get(s.id);
        if (!next || next.epoch < s.epoch) return s;
        count++;
        return next;
      });
      if (!count) throw Error('This file contains older elements. Current data retained.');
      startClock();
      updateEpochs();
      $('feedback').textContent =
        count + ' of ' + sats.length + ' records loaded for this tab. Reload to restore the site snapshot.';
    } catch (e) {
      $('feedback').textContent = e.message;
    }
    $('file').value = '';
  };
  function showOrientation(ms) {
    const e = orientation(ms).eop;
    $('orientationInfo').textContent = e
      ? 'IERS Earth orientation · ' +
        (e[3] === 'P' ? 'predicted' : 'observed') +
        ' · UT1 − UTC ' +
        e[2].toFixed(5) +
        ' s · Polar motion ' +
        e[0].toFixed(4) +
        '″, ' +
        e[1].toFixed(4) +
        '″. Offline finals2000A table.'
      : 'Outside the IERS table. Using UTC rotation without polar motion.';
  }
  for (const k of ['paths', 'tracks', 'air', 'sunlight', 'nadir', 'grid', 'scope'])
    $(k).onchange = () => (dirty = true);
  function magnify(f) {
    zoom = clamp(zoom * f, 0.55, 3.6);
    dirty = true;
  }
  $('plus').onclick = () => magnify(1.2);
  $('minus').onclick = () => magnify(1 / 1.2);
  $('expand').onclick = () => {
    const on = $('workspace').classList.toggle('expanded');
    if (matchMedia('(max-width:780px)').matches) $('explorer').scrollIntoView({ block: 'start' });
    $('expand').title = on ? 'Restore panels' : 'Expand globe';
    $('expand').setAttribute('aria-label', $('expand').title);
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('about').open && $('workspace').classList.contains('expanded'))
      $('expand').click();
  });
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(Math.exp(-e.deltaY * 0.001));
  };
  function nearest(e) {
    let best = -1,
      distance = e.pointerType === 'touch' ? 19 : 11;
    for (const p of hits) {
      const d = hypot(e.offsetX - p.x, e.offsetY - p.y);
      if (d < distance) {
        best = p.i;
        distance = d;
      }
    }
    return best;
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, yaw, pitch, target: nearest(e) };
    hover(-1);
  };
  canvas.onpointermove = (e) => {
    if (!drag) {
      const i = nearest(e);
      hover(i);
      canvas.style.cursor = i < 0 ? 'grab' : 'pointer';
      return;
    }
    yaw = drag.yaw - (e.clientX - drag.x) / R;
    pitch = clamp(drag.pitch + (e.clientY - drag.y) / R, -PI / 2, PI / 2);
    dirty = true;
  };
  canvas.onpointerup = (e) => {
    if (drag && drag.target >= 0 && hypot(e.clientX - drag.x, e.clientY - drag.y) < 5)
      choose(drag.target, true);
    drag = null;
    dirty = true;
  };
  canvas.onpointercancel = () => {
    drag = null;
    dirty = true;
  };
  canvas.onpointerleave = (e) => {
    if (!e.relatedTarget?.classList?.contains('tag')) hover(-1);
  };
  canvas.onkeydown = (e) => {
    if (e.key === '+' || e.key === '=') magnify(1.2);
    if (e.key === '-') magnify(1 / 1.2);
    if (!e.key.startsWith('Arrow')) return;
    e.preventDefault();
    yaw += 0.1 * ((e.key === 'ArrowRight') - (e.key === 'ArrowLeft'));
    pitch = clamp(pitch + 0.1 * ((e.key === 'ArrowUp') - (e.key === 'ArrowDown')), -PI / 2, PI / 2);
    dirty = true;
  };
  function resize() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    cx = W / 2;
    cy = H / 2 - 5;
    dpr = min(2, devicePixelRatio);
    canvas.width = stars.width = W * dpr;
    canvas.height = stars.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sc = stars.getContext('2d');
    sc.scale(dpr, dpr);
    const sky = sc.createRadialGradient(cx, cy, 0, cx, cy, max(W, H) * 0.7);
    sky.addColorStop(0, '#0a1a33');
    sky.addColorStop(1, '#02050b');
    sc.fillStyle = sky;
    sc.fillRect(0, 0, W, H);
    let seed = 1303;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < (W * H) / 410; i++) {
      const size = rng() ** 6;
      sc.fillStyle = 'rgba(197,221,255,' + (0.16 + rng() * 0.58) + ')';
      sc.beginPath();
      sc.arc(W * rng(), H * rng(), 0.33 + size * 0.72, 0, 2 * PI);
      sc.fill();
    }
    dirty = true;
  }
  new ResizeObserver(resize).observe(canvas);

  async function texture(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const pixels = g.getImageData(0, 0, c.width, c.height).data;
    c.width = c.height = 0;
    return pixels;
  }
  // Cache the orthographically projected ellipsoid. Only the overlays move every frame.
  function renderEarth(t, basis) {
    const n = drag ? 340 : min(1350, Math.ceil(2 * R * dpr));
    const lighting = $('sunlight').checked,
      air = $('air').checked;
    const key = [n, yaw, pitch, lighting, air, $('grid').checked, lighting ? Math.floor(t / 30000) : 0].join(
      ',',
    );
    if (textureKey === key) return;
    textureKey = key;
    const [east, north, front] = basis;
    const sun = sunAt(t);
    const sx = dot(sun, east),
      sy = dot(sun, north),
      sz = dot(sun, front);
    const eccentric = (radius * radius) / (polar * polar) - 1;
    const A = 1 + eccentric * front.z ** 2;
    earth.width = earth.height = n;
    const g = earth.getContext('2d');
    const frame = g.createImageData(n, n);
    const out = frame.data;
    for (let j = 0; j < n; j++) {
      const v = 1 - ((j + 0.5) * 2) / n;
      const b = eccentric * v * north.z * front.z;
      const h = 1 - v * v * (1 + eccentric * north.z ** 2);
      for (let i = 0; i < n; i++) {
        const u = ((i + 0.5) * 2) / n - 1;
        const disc = b * b + A * (h - u * u);
        if (disc < 0) continue;
        const depth = sqrt(disc);
        const z = (depth - b) / A;
        const scaledZ = v * north.z + z * front.z;
        const lat = asin(
          clamp(
            (scaledZ * (1 + eccentric)) / sqrt(1 + eccentric * (1 + eccentric) * scaledZ * scaledZ),
            -1,
            1,
          ),
        );
        const lon = atan2(u, z * north.z - v * front.z) + yaw;
        const x = Math.floor((0.5 + lon / (2 * PI)) * texW) & (texW - 1);
        const y = clamp(Math.floor((0.5 - lat / PI) * texH), 0, texH - 1);
        const kd = 4 * (y * texW + x);
        const k = 4 * ((y >> 1) * (texW >> 1) + (x >> 1));
        const light = lighting ? u * sx + v * sy + z * sz : 0.58 + 0.38 * z;
        const dayWeight = clamp((light + 0.16) * 3.8, 0, 1);
        const lit = dayWeight * (0.48 + 0.68 * sqrt(max(0, light)));
        const night = 1 - dayWeight;
        const cloud = (clouds[k] / 255) * 0.82;
        const glow = air ? (1 - depth) ** 3 * (0.4 + dayWeight * 0.68) : 0;
        const haze = air ? dayWeight * (1 - depth) * 0.36 : 0;
        const id = 4 * (j * n + i);
        for (let ch = 0; ch < 3; ch++) {
          const base = dayMap[kd + ch];
          const surface = (base * (1 - cloud) + cloud * 246) * lit;
          const dark = (nightMap[k + ch] * 1.22 + base * 0.055 + cloud * 12) * night;
          const scatter = ch === 0 ? 52 : ch === 1 ? 151 : 238;
          out[id + ch] = surface + dark + (glow + haze) * scatter + (ch === 2 ? 14 : ch === 1 ? 4 : 0);
        }
        out[id + 3] = 255;
      }
    }
    g.putImageData(frame, 0, 0);
    if ($('grid').checked) drawGrid(g, basis, n);
  }
  // Build once in geodetic coordinates. Stroke onto the cached globe, with hidden
  // points rejected using the ellipsoid normal rather than a spherical radius.
  const graticule = [];
  function surfacePoint(latitude, longitude) {
    return satellite.geodeticToEcf({ latitude, longitude, height: 0 });
  }
  function visibleSurface(p, front) {
    return dot(p, front) + p.z * front.z * ((radius / polar) ** 2 - 1) >= 0;
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    graticule.push({
      major: !lat,
      points: Array.from({ length: 361 }, (_, i) => surfacePoint(lat * rad, i * rad)),
    });
  }
  for (let lon = -180; lon < 180; lon += 30) {
    graticule.push({
      major: !lon,
      points: Array.from({ length: 181 }, (_, i) => surfacePoint((i - 90) * rad, lon * rad)),
    });
  }
  function drawGrid(g, basis, n) {
    const scale = n / (2 * R);
    g.save();
    g.translate(n / 2, n / 2);
    for (const { major, points } of graticule) {
      g.beginPath();
      let prev = false;
      for (const p of points) {
        if (!visibleSurface(p, basis[2])) {
          prev = false;
          continue;
        }
        const x = (dot(p, basis[0]) * n) / (2 * radius),
          y = (-dot(p, basis[1]) * n) / (2 * radius);
        if (prev) g.lineTo(x, y);
        else g.moveTo(x, y);
        prev = true;
      }
      g.strokeStyle = major ? 'rgba(200,235,255,.48)' : 'rgba(205,231,255,.29)';
      g.lineWidth = (major ? 1.1 : 0.8) * scale;
      g.stroke();
    }
    g.restore();
  }
  function drawNadir(state, basis, color) {
    const p = surfacePoint(state.latitude, state.longitude);
    if (!visibleSurface(p, basis[2])) return;
    const a = project(state.position, basis),
      b = project(p, basis);
    const distance = hypot(a.x - b.x, a.y - b.y);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.shadowColor = '#04111e';
    ctx.shadowBlur = 3;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.translate(b.x, b.y);
    // Along the line of sight, surround the marker instead of hiding the point.
    const d = distance < 12 ? 15 : 5;
    ctx.beginPath();
    ctx.moveTo(0, -d);
    ctx.lineTo(d, 0);
    ctx.lineTo(0, d);
    ctx.lineTo(-d, 0);
    ctx.closePath();
    ctx.fillStyle = '#061323cc';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'white';
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  function curves(s, t) {
    if (s.sampleTime !== undefined && abs(t - s.sampleTime) < 15000) return;
    s.sampleTime = t;
    s.orbit = [];
    s.ground = [];
    for (let i = 0; i <= 200; i++) {
      const at = new Date(t + (s.orbitMs * i) / 200);
      const pv = propagate(s, at.getTime());
      if (!pv) continue;
      s.orbit.push(pv.position);
      const geo = satellite.eciToGeodetic(earthFixed(pv.position, orientation(at.getTime())), 0);
      s.ground.push(satellite.geodeticToEcf({ ...geo, height: 0 }));
    }
  }
  function project(p, basis) {
    const u = dot(p, basis[0]) / radius,
      v = dot(p, basis[1]) / radius;
    const ratio = polar / radius;
    const edge = 1 - u * u - (v * v) / (1 - (1 - ratio * ratio) * basis[1].z ** 2);
    return { x: cx + u * R, y: cy - v * R, far: dot(p, basis[2]) < 0 && edge >= -1e-9 };
  }
  function path(points, basis, color, rotation, track, faint = false) {
    ctx.beginPath();
    let last = false;
    for (const p of points) {
      const f = track ? p : earthFixed(p, rotation);
      const q = project(f, basis);
      if (track ? !visibleSurface(f, basis[2]) : q.far) {
        last = false;
        continue;
      }
      if (last) ctx.lineTo(q.x, q.y);
      else ctx.moveTo(q.x, q.y);
      last = true;
    }
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = faint ? 1 : track ? 1.35 : 1.7;
    ctx.globalAlpha = faint ? 0.38 : track ? 0.86 : 0.98;
    if (track) ctx.setLineDash([5, 5]);
    ctx.shadowColor = '#00142c';
    ctx.shadowBlur = faint ? 0 : 4;
    ctx.stroke();
    ctx.restore();
  }
  function marker(s, i, q, boxes) {
    const tag = $('badges').children[i];
    const { x, y, far } = q;
    const outside = x < 0 || x > W || y < 0 || y > H;
    tag.hidden = outside || (i !== selected && i !== hovered);
    if (outside) return;
    hits.push({ i, x, y });
    if (tag.hidden) {
      ctx.save();
      ctx.fillStyle = far ? '#07101f' : s.color;
      ctx.strokeStyle = far ? s.color : '#061222';
      ctx.globalAlpha = far ? 0.7 : 1;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, far ? 3.5 : 4.6, 0, 2 * PI);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }
    tag.classList.toggle('far', far);
    tag.title = far ? 'Behind Earth · click to center' : 'Center on ' + s.name;
    const tw = tag.offsetWidth,
      th = tag.offsetHeight;
    const tx = clamp(x + (x > cx ? 23 : -23 - tw), 8, W - tw - 8);
    let ty = clamp(y + (y > cy ? 17 : -17 - th), 8, H - th - 8);
    if (boxes.some((b) => abs(tx - b.x) < tw + 4 && abs(ty - b.y) < th + 4))
      ty = clamp(ty + (ty > H / 2 ? -38 : 38), 8, H - th - 8);
    boxes.push({ x: tx, y: ty });
    tag.style.transform = 'translate(' + tx + 'px,' + ty + 'px)';
    tag.style.left = tag.style.top = '0';
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 1.3;
    if (far) ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(tx + tw / 2, ty + th / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = far ? '#081124' : s.color;
    ctx.shadowBlur = 12;
    ctx.shadowColor = s.color;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, 2 * PI);
    ctx.fill();
    ctx.strokeStyle = far ? s.color : '#fff';
    ctx.stroke();
    if (selected === i) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, 2 * PI);
      ctx.stroke();
    }
    ctx.restore();
  }
  function updateReadout(t, p) {
    if ($('about').open) showOrientation(t);
    const stamp = new Date(t);
    $('clock').innerHTML = '<span>' + formatDate(t) + '</span>' + stamp.toISOString().slice(11, 19) + ' UTC';
    const metric = (id, num, unit) => ($(id).innerHTML = num + ' <span>' + unit + '</span>');
    metric('alt', p.height.toFixed(2), 'km');
    metric('speed', p.speed.toFixed(3), 'km/s');
    metric('lat', abs(degrees(p.latitude)).toFixed(3) + '°', p.latitude >= 0 ? 'N' : 'S');
    metric('lon', abs(degrees(p.longitude)).toFixed(3) + '°', p.longitude >= 0 ? 'E' : 'W');
    const age = abs(t - sats[selected].epoch) / 3600000;
    $('age').textContent =
      'Epoch · ' + new Date(sats[selected].epoch).toISOString().slice(5, 16).replace('T', ' ') + ' UTC';
    const current = hasCurrentData();
    $('currentLabel').textContent = current ? 'Live time' : 'Replay';
    $('warning').hidden = current && age < 24;
    $('warning').textContent = current
      ? 'Prediction ' + Math.floor(age) + 'h from epoch'
      : 'Snapshot replay · ' + formatDate(t);
  }
  function render(t, refresh) {
    R = min(W * 0.402, H * 0.375) * zoom;
    const basis = axes(yaw, pitch);
    renderEarth(t, basis);
    ctx.drawImage(stars, 0, 0, W, H);
    if ($('air').checked) {
      const glow = ctx.createRadialGradient(cx, cy, R * 0.99, cx, cy, 1.22 * R);
      glow.addColorStop(0, '#328bffbb');
      glow.addColorStop(0.14, '#206bce52');
      glow.addColorStop(0.48, '#135ba527');
      glow.addColorStop(1, '#195fbd00');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.drawImage(earth, cx - R, cy - R, R * 2, R * 2);
    const rotation = orientation(Math.floor(t));
    const states = [];
    for (const i of visible) {
      const s = sats[i],
        faint = i !== selected;
      if (abs(t - s.epoch) > 7 * day) {
        $('badges').children[i].hidden = true;
        continue;
      }
      states.push({ i, p: stateAt(s, t, rotation) });
      if (faint && $('scope').value !== 'all') continue;
      if ($('paths').checked || $('tracks').checked) curves(s, t);
      if ($('paths').checked) path(s.orbit, basis, s.color, rotation, false, faint);
      if ($('tracks').checked) path(s.ground, basis, s.color, rotation, true, faint);
    }
    const boxes = [];
    hits = [];
    const focus = states.find((s) => s.i === selected);
    if (focus && $('nadir').checked) drawNadir(focus.p, basis, sats[selected].color);
    for (const { i, p } of states) if (i !== selected) marker(sats[i], i, project(p.position, basis), boxes);
    if (focus) marker(sats[selected], selected, project(focus.p.position, basis), boxes);
    if (refresh || rate > 1) {
      updateReadout(t, focus?.p || stateAt(sats[selected], t, rotation));
      const skipped = visible.length - states.length;
      if (skipped) {
        $('warning').hidden = false;
        $('warning').textContent = skipped + ' outside the 7-day window';
      } else if (!visible.length) $('warning').hidden = true;
    }
  }
  function limits() {
    const epoch = sats[selected].epoch;
    return [Math.ceil(epoch - 7 * day), Math.floor(epoch + 7 * day)];
  }
  function tick(now) {
    requestAnimationFrame(tick);
    if (!loaded || !W || !H || (!dirty && (!playing || now - lastFrame < (rate > 1 ? 30 : 180)))) return;
    let t = times();
    const [earliest, latest] = limits();
    if (t < earliest || t > latest) {
      t = clamp(t, earliest, latest);
      setTime(t, 1, false);
    }
    try {
      const refresh = dirty || now - lastUI > 260;
      render(t, refresh);
      if (refresh) lastUI = now;
      if (t === earliest || t === latest) {
        $('warning').hidden = false;
        $('warning').textContent = '7-day limit · Choose ' + $('currentLabel').textContent;
      }
    } catch (e) {
      $('warning').hidden = false;
      $('warning').textContent = e.message;
      setTime(t, 1, false);
    }
    lastFrame = now;
    dirty = false;
  }
  [dayMap, nightMap, clouds] = await Promise.all([
    texture('images/orbital-explorer/day4k.jpg'),
    texture('images/orbital-explorer/nightmap.jpg'),
    texture('images/orbital-explorer/clouds.jpg'),
  ]);
  resize();
  choose(0);
  home();
  loaded = true;
  $('loading').hidden = true;
  $('explorer').removeAttribute('aria-busy');
  requestAnimationFrame(tick);
}
startExplorer().catch((error) => {
  $('explorer').removeAttribute('aria-busy');
  $('loading').textContent =
    'Orbital Explorer could not start. ' + error.message + ' Please reload the page.';
});
