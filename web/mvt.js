/* Tiny Mapbox Vector Tile reader + point-in-polygon, used for "what's here" lookups.
 * We fetch the most detailed tile of each boundary layer under a point straight from its PMTiles
 * file, so the answer is complete at any zoom and includes layers that are switched off. */
(() => {
  class R {
    constructor(b) { this.b = b; this.i = 0; }
    v() { let r = 0, s = 1, c; do { c = this.b[this.i++]; r += (c & 127) * s; s *= 128; } while (c > 127); return r; }
    skip(t) { if (t === 0) this.v(); else if (t === 1) this.i += 8; else if (t === 2) { const n = this.v(); this.i += n; } else if (t === 5) this.i += 4; else throw new Error('bad wire type ' + t); }
    bytes() { const l = this.v(), s = this.i; this.i += l; return this.b.subarray(s, this.i); }
    str() { return dec.decode(this.bytes()); }
  }
  const dec = new TextDecoder();
  const zz = n => (n >>> 1) ^ -(n & 1);

  function value(b) {
    const r = new R(b); let v = null;
    while (r.i < b.length) {
      const tag = r.v(), f = tag >> 3, t = tag & 7;
      if (f === 1) v = r.str();
      else if (f === 2) { v = new DataView(b.buffer, b.byteOffset + r.i, 4).getFloat32(0, true); r.i += 4; }
      else if (f === 3) { v = new DataView(b.buffer, b.byteOffset + r.i, 8).getFloat64(0, true); r.i += 8; }
      else if (f === 4 || f === 5) v = r.v();
      else if (f === 6) { const n = r.v(); v = n % 2 ? -(n + 1) / 2 : n / 2; }
      else if (f === 7) v = !!r.v();
      else r.skip(t);
    }
    return v;
  }

  function layer(b) {
    const r = new R(b), L = { name: '', keys: [], values: [], features: [], extent: 4096 };
    while (r.i < b.length) {
      const tag = r.v(), f = tag >> 3, t = tag & 7;
      if (f === 1) L.name = r.str();
      else if (f === 2) L.features.push(r.bytes());
      else if (f === 3) L.keys.push(r.str());
      else if (f === 4) L.values.push(value(r.bytes()));
      else if (f === 5) L.extent = r.v();
      else r.skip(t);
    }
    return L;
  }

  function feature(b, L) {
    const r = new R(b), F = { id: undefined, props: {}, type: 0, geom: [] };
    while (r.i < b.length) {
      const tag = r.v(), f = tag >> 3, t = tag & 7;
      if (f === 1) F.id = r.v();
      else if (f === 2) { const end = r.v() + r.i; while (r.i < end) { const k = r.v(), v = r.v(); F.props[L.keys[k]] = L.values[v]; } }
      else if (f === 3) F.type = r.v();
      else if (f === 4) { const end = r.v() + r.i; while (r.i < end) F.geom.push(r.v()); }
      else r.skip(t);
    }
    return F;
  }

  function rings(cmds) {
    const out = []; let x = 0, y = 0, ring = null, i = 0;
    while (i < cmds.length) {
      const c = cmds[i++], id = c & 7, n = c >> 3;
      if (id === 7) { if (ring && ring.length) ring.push(ring[0]); continue; }
      for (let k = 0; k < n; k++) {
        x += zz(cmds[i++]); y += zz(cmds[i++]);
        if (id === 1) { ring = [[x, y]]; out.push(ring); } else ring.push([x, y]);
      }
    }
    return out;
  }

  // even-odd rule over every ring handles holes and multipolygons
  function inside(rs, px, py) {
    let c = false;
    for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }

  function tileAt(lng, lat, z) {
    const n = 2 ** z, s = Math.sin(lat * Math.PI / 180);
    const x = (lng + 180) / 360 * n, y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    return { z, x: Math.floor(x), y: Math.floor(y), fx: x - Math.floor(x), fy: y - Math.floor(y) };
  }

  /** Features of `layerName` (polygons) containing lng/lat, from raw tile bytes of tile t. */
  function hits(buf, layerName, t) {
    const r = new R(new Uint8Array(buf)), out = [];
    while (r.i < r.b.length) {
      const tag = r.v(), f = tag >> 3, wt = tag & 7;
      if (f !== 3) { r.skip(wt); continue; }
      const L = layer(r.bytes());
      if (L.name !== layerName) continue;
      const px = t.fx * L.extent, py = t.fy * L.extent;
      for (const fb of L.features) {
        const F = feature(fb, L);
        if (F.type === 3 && inside(rings(F.geom), px, py)) out.push({ id: F.id ?? F.props.fid, props: F.props });
      }
    }
    return out;
  }

  /** Point features of `layerName` in tile t, with their positions in degrees. */
  function points(buf, layerName, t) {
    const r = new R(new Uint8Array(buf)), out = [], n = 2 ** t.z;
    while (r.i < r.b.length) {
      const tag = r.v(), f = tag >> 3, wt = tag & 7;
      if (f !== 3) { r.skip(wt); continue; }
      const L = layer(r.bytes());
      if (L.name !== layerName) continue;
      for (const fb of L.features) {
        const F = feature(fb, L);
        if (F.type !== 1) continue;
        for (const [px, py] of rings(F.geom).flat()) {
          const lng = (t.x + px / L.extent) / n * 360 - 180;
          const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (t.y + py / L.extent) / n))) * 180 / Math.PI;
          out.push({ id: F.id ?? F.props.fid, props: F.props, lng, lat });
        }
      }
    }
    return out;
  }

  function segDist(px, py, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const k = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
    return Math.hypot(px - a[0] - k * dx, py - a[1] - k * dy);
  }

  /** Line features of `layerName` in tile t that pass `keep(props)`, each with `d`: its distance from the point
   *  at t.fx, t.fy in tile units (`extent` units per tile; fx, fy may lie outside 0–1 for a neighbouring tile). */
  function lines(buf, layerName, t, keep = () => true) {
    const r = new R(new Uint8Array(buf)), out = [];
    while (r.i < r.b.length) {
      const tag = r.v(), f = tag >> 3, wt = tag & 7;
      if (f !== 3) { r.skip(wt); continue; }
      const L = layer(r.bytes());
      if (L.name !== layerName) continue;
      const px = t.fx * L.extent, py = t.fy * L.extent;
      for (const fb of L.features) {
        const F = feature(fb, L);
        if (F.type !== 2 || !keep(F.props)) continue;
        let d = Infinity;
        for (const part of rings(F.geom)) for (let i = 1; i < part.length; i++) d = Math.min(d, segDist(px, py, part[i - 1], part[i]));
        out.push({ id: F.id, props: F.props, d, extent: L.extent });
      }
    }
    return out;
  }

  /** One layer of a tile, decoded once, for many lookups in the same tile (the samples along a route): the features of
   *  `type` (2 lines, 3 polygons) that pass `keep(props)`, each with its rings and bounding box (tile units). */
  function decode(buf, layerName, type, keep = () => true) {
    const r = new R(new Uint8Array(buf)), D = { extent: 4096, feats: [] };
    while (r.i < r.b.length) {
      const tag = r.v(), f = tag >> 3, wt = tag & 7;
      if (f !== 3) { r.skip(wt); continue; }
      const L = layer(r.bytes());
      if (L.name !== layerName) continue;
      D.extent = L.extent;
      for (const fb of L.features) {
        const F = feature(fb, L);
        if (F.type !== type || !keep(F.props)) continue;
        const rs = rings(F.geom), box = [Infinity, Infinity, -Infinity, -Infinity];
        for (const ring of rs) for (const [x, y] of ring) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
        D.feats.push({ id: F.id ?? F.props.fid, props: F.props, rings: rs, box });
      }
    }
    return D;
  }
  /** hits() on a decoded polygon layer. */
  function hitsIn(D, t) {
    const px = t.fx * D.extent, py = t.fy * D.extent;
    return D.feats.filter(F => px >= F.box[0] && px <= F.box[2] && py >= F.box[1] && py <= F.box[3] && inside(F.rings, px, py))
      .map(F => ({ id: F.id, props: F.props }));
  }
  /** lines() on a decoded line layer, keeping those within `reach` tile units of the point. */
  function linesNear(D, t, reach) {
    const px = t.fx * D.extent, py = t.fy * D.extent, out = [];
    for (const F of D.feats) {
      if (px < F.box[0] - reach || px > F.box[2] + reach || py < F.box[1] - reach || py > F.box[3] + reach) continue;
      let d = Infinity;
      for (const part of F.rings) for (let i = 1; i < part.length; i++) d = Math.min(d, segDist(px, py, part[i - 1], part[i]));
      if (d <= reach) out.push({ id: F.id, props: F.props, d, extent: D.extent });
    }
    return out;
  }

  window.MVT = { tileAt, hits, points, lines, decode, hitsIn, linesNear };
})();
