// SGP4 propagation and IERS-corrected Earth rotation for the satellite explorer.
function orbitModel(satellite, catalog, daily) {
  const day = 86400000,
    { hypot } = Math;
  const ids = new Set(catalog.map((c) => c.id));
  const arcsec = Math.PI / 648000;
  // Daily MJD, x/y pole in arcsec, UT1 - UTC in seconds, prediction flag.
  function earthOrientation(ms) {
    const mjd = ms / day + 40587,
      i = Math.floor(mjd) - daily[0][0];
    const a = daily[i],
      b = daily[i + 1],
      f = mjd - Math.floor(mjd);
    if (!a || (!b && f)) return null;
    if (!f) return a.slice(1);
    // Remove a leap-second jump before interpolating UT1-UTC across midnight.
    const step = b[3] - a[3];
    return [
      a[1] + f * (b[1] - a[1]),
      a[2] + f * (b[2] - a[2]),
      a[3] + f * (step - Math.round(step)),
      a[4] === 'P' || b[4] === 'P' ? 'P' : 'I',
    ];
  }
  function orientation(ms, eop = earthOrientation(ms)) {
    const [xp, yp, ut1] = eop || [0, 0, 0];
    const gmst = satellite.gstime(2440587.5 + (ms + ut1 * 1000) / day);
    const x = xp * arcsec,
      y = yp * arcsec;
    return { gmst, eop, sx: Math.sin(x), cx: Math.cos(x), sy: Math.sin(y), cy: Math.cos(y) };
  }
  // TEME to ITRS, GMST82 followed by polar motion (ERFA pom00 with s'=0).
  function earthFixed(p, r) {
    const { x, y, z } = satellite.eciToEcf(p, r.gmst);
    const v = r.cx * z - r.sx * x;
    return { x: r.cx * x + r.sx * z, y: r.cy * y - r.sy * v, z: r.sy * y + r.cy * v };
  }

  function readCSV(csv, partial = false) {
    const [header, ...lines] = csv.trim().split(/\r?\n/);
    const keys = header.split(',');
    const index = keys.indexOf('NORAD_CAT_ID'),
      rows = new Map();
    for (const line of lines) {
      const row = line.split(','),
        id = Number(row[index]);
      if (!ids.has(id)) continue;
      if (rows.has(id) || row.length !== keys.length) throw Error('Invalid or repeated record for ' + id);
      rows.set(id, row);
    }
    if (!rows.size) throw Error('No matching satellites in this CSV.');
    return catalog
      .filter((c) => !partial || rows.has(c.id))
      .map((meta) => {
        const values = rows.get(meta.id);
        if (!values) throw Error('Missing orbital elements for ' + meta.name);
        const data = Object.fromEntries(keys.map((key, n) => [key, values[n]]));
        // JS Date discards fractional milliseconds in CelesTrak's UTC epoch.
        const fraction = data.EPOCH.match(/\.(\d+)Z?$/)?.[1] || '0';
        const epoch = Date.parse(data.EPOCH.slice(0, 19) + 'Z') + Number('0.' + fraction) * 1000;
        if (
          data.OBJECT_ID !== meta.objectId ||
          !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z?$/.test(data.EPOCH)
        )
          throw Error('Unexpected catalog record for ' + meta.name);
        const record = satellite.json2satrec(data);
        const orbitMs = day / Number(data.MEAN_MOTION);
        if (
          !Number.isFinite(epoch) ||
          epoch > Date.now() + day ||
          !(orbitMs > 5200000 && orbitMs < 6300000) ||
          !(Math.abs(data.INCLINATION - meta.nominalInclination) < 2) ||
          !(data.ECCENTRICITY >= 0 && data.ECCENTRICITY < 0.1)
        )
          throw Error('Check the orbital elements and reference date.');
        const sat = {
          ...meta,
          epoch,
          orbitMs,
          record,
          catalogName: data.OBJECT_NAME,
          inclination: Number(data.INCLINATION),
          epochText: data.EPOCH,
        };
        const test = stateAt(sat, epoch);
        if (!(test.height > 100 && test.height < 1000)) throw Error('Invalid satellite position.');
        return sat;
      });
  }
  function propagate(sat, ms) {
    return satellite.sgp4(sat.record, (ms - sat.epoch) / 60000);
  }
  function stateAt(sat, ms, rotation = orientation(Math.floor(ms))) {
    ms = Math.floor(ms);
    const pv = propagate(sat, ms);
    if (!pv) throw Error('Orbit propagation failed. Load newer elements.');
    const position = earthFixed(pv.position, rotation);
    const geo = satellite.eciToGeodetic(position, 0);
    return { ...geo, position, speed: hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z), eop: rotation.eop };
  }
  return { readCSV, propagate, stateAt, orientation, earthFixed, catalog };
}
if (typeof module !== 'undefined') module.exports = orbitModel;
