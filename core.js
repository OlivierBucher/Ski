/* Skolli – cœur : construction du réseau, calcul d'itinéraire, lecture de positions.
   Aucune dépendance. Utilisable dans le navigateur (window.Core) et dans Node (module.exports). */
(function (root) {
'use strict';
const Z = 12, N = 256 * 2 ** Z, MLAT = 111195;
const px = lon => (lon + 180) / 360 * N;
const py = lat => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N; };
/* Zone active : tout le reste s'y rapporte. À changer avec setArea avant de charger un relief ou un réseau. */
let BBOX, TX0, TX1, TY0, TY1, OX, OY, DW, DH, MLON, AREA;
function setArea(box, id) {
  BBOX = box; AREA = id;
  TX0 = Math.floor(px(box.w) / 256); TX1 = Math.floor(px(box.e) / 256); TY0 = Math.floor(py(box.n) / 256); TY1 = Math.floor(py(box.s) / 256);
  OX = TX0 * 256; OY = TY0 * 256; DW = (TX1 - TX0 + 1) * 256; DH = (TY1 - TY0 + 1) * 256;
  const c = Math.cos((box.s + box.n) / 2 * Math.PI / 180); MLON = MLAT * c;
  if (root.Core) Object.assign(root.Core, dims());
}
const dims = () => ({ BBOX, TX0, TX1, TY0, TY1, DW, DH, MLON, MLAT, M_PER_WORLD: 40075016.686 / N * MLON / MLAT });
setArea({ s: 46.12, w: 6.52, n: 46.36, e: 6.96 }, 'pds');
/* Repère de la carte : pixels Mercator z12 depuis le coin nord-ouest */
const toWorld = (lon, lat) => [px(lon) - OX, py(lat) - OY];
const toLonLat = (x, y) => {
  const n = Math.PI - 2 * Math.PI * (y + OY) / N;
  return [(x + OX) / N * 360 - 180, 180 / Math.PI * Math.atan(Math.sinh(n))];
};
const dist = (aLon, aLat, bLon, bLat) => Math.hypot((aLon - bLon) * MLON, (aLat - bLat) * MLAT);

function eleFrom(dem) {               // dem : Int16Array DW×DH, en mètres (-32768 = inconnu)
  if (!dem) return () => null;
  return (lon, lat) => {
    let [x, y] = toWorld(lon, lat); x -= .5; y -= .5;
    const i = Math.floor(x), j = Math.floor(y);
    if (i < 0 || j < 0 || i >= DW - 1 || j >= DH - 1) return null;
    const a = dem[j * DW + i], b = dem[j * DW + i + 1], c = dem[(j + 1) * DW + i], d = dem[(j + 1) * DW + i + 1];
    if (Math.min(a, b, c, d) < -500) return null;
    const u = x - i, v = y - j;
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
}

const DIFF = {
  novice: ['verte', '#1f9d4d'], easy: ['bleue', '#1766c9'], intermediate: ['rouge', '#d8232a'],
  advanced: ['noire', '#17181c'], expert: ['noire', '#17181c'], freeride: ['itinéraire non damé', '#e08a00'], extreme: ['noire', '#17181c']
};
const LIFTS = {                       // nom français, vitesse m/s
  gondola: ['Télécabine', 5], cable_car: ['Téléphérique', 8], mixed_lift: ['Télémix', 5], chair_lift: ['Télésiège', 2.4],
  drag_lift: ['Téléski', 3], 't-bar': ['Téléski', 3], 'j-bar': ['Téléski', 3], platter: ['Téléski', 3], rope_tow: ['Fil neige', 1.5],
  magic_carpet: ['Tapis', .7], funicular: ['Funiculaire', 7]
};
const BOTHWAYS = { gondola: 1, cable_car: 1, funicular: 1 };
const liftSpeed = t => {
  let [, v] = LIFTS[t.aerialway || t.railway] || ['', 2.4];
  if (t.aerialway === 'chair_lift' && (+t['aerialway:occupancy'] >= 6 || t['aerialway:detachable'] === 'yes' || t['aerialway:bubble'] === 'yes')) v = 5;
  return v;
};
const parseDur = s => {
  if (!s) return 0;
  const m = String(s).match(/^(\d+):(\d\d)(?::(\d\d))?$/);
  if (m) return m[3] ? m[1] * 3600 + m[2] * 60 + +m[3] : m[1] * 60 + +m[2];
  return parseFloat(String(s).replace(',', '.')) * 60 || 0;
};
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/* Massifs voisins présents dans le cadre mais hors forfait (Praz-de-Lys, Bernex/Thollon) */
const outside = (lon, lat) => AREA === 'pds' && ((lat < 46.165 && lon < 6.615) || (lat > 46.312 && lon < 6.76));

function buildNetwork(osm, ele) {
  const els = osm.elements || [], relTags = new Map(), stationIds = new Map(), places = [];
  for (const e of els) {
    if (e.type === 'relation' && e.tags) {
      const t = {}; for (const k of ['piste:difficulty', 'piste:type', 'name', 'piste:name', 'ref', 'piste:ref']) if (e.tags[k]) t[k] = e.tags[k];
      if (e.tags.type === 'multipolygon') t.area = 'yes';
      for (const m of e.members || []) if (m.type === 'way') relTags.set(m.ref, t);
    } else if (e.type === 'node' && e.tags) {
      if (e.tags.aerialway === 'station') stationIds.set(e.id, e.tags.name || '');
      const t = e.tags, kind = t.place ? 'place' : (t.tourism === 'alpine_hut' || t.amenity === 'restaurant') ? 'resto' : t.natural === 'peak' ? 'peak' : '';
      if (kind && t.name) places.push({ id: e.id, name: t.name, kind, rank: t.place || '', lon: e.lon, lat: e.lat });
    }
  }
  for (const e of els) if (e.type === 'way' && e.tags && e.tags.name && (e.tags.amenity === 'restaurant' || e.tags.tourism === 'alpine_hut') && e.geometry && !e.tags['piste:type'])
    places.push({ id: 'w' + e.id, name: e.tags.name, kind: 'resto', rank: '', lon: e.geometry[0].lon, lat: e.geometry[0].lat });

  const lon = [], lat = [], el = [], adj = [], osmNode = new Map();
  const node = (id, lo, la) => {
    if (id != null && osmNode.has(id)) return osmNode.get(id);
    const i = lon.length; lon.push(lo); lat.push(la); el.push(ele(lo, la)); adj.push([]);
    if (id != null) osmNode.set(id, i);
    return i;
  };
  const edge = (a, b, e) => { e.to = b; e.from = a; adj[a].push(e); return e; };
  const D = (a, b) => dist(lon[a], lat[a], lon[b], lat[b]);

  const lifts = [], pistes = [], seen = new Set();
  for (const e of els) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 2 || seen.has(e.id)) continue;
    const t = Object.assign({}, relTags.get(e.id) || {}, e.tags || {}), g = e.geometry.filter(Boolean);
    if (!e.nodes || e.nodes.length !== e.geometry.length || g.length !== e.geometry.length) e.nodes = null;
    if (outside(g[0].lon, g[0].lat)) continue;
    const isLift = LIFTS[t.aerialway] || t.railway === 'funicular';
    if (isLift) {
      if (/^(no|private)$/.test(t.access || '') || t.disused === 'yes' || t.abandoned === 'yes') continue;
      seen.add(e.id);
      let ns = g.map((p, i) => node(e.nodes ? e.nodes[i] : null, p.lon, p.lat));
      const a = el[ns[0]], b = el[ns[ns.length - 1]];
      if (a != null && b != null && a > b + 5) ns = ns.slice().reverse();
      const len = ns.reduce((s, n, i) => i ? s + D(ns[i - 1], n) : 0, 0);
      const kind = t.aerialway || 'funicular';
      const st = ns.map((n, i) => i).filter(i => i === 0 || i === ns.length - 1 || (e.nodes && [...stationIds.keys()].some(id => osmNode.get(id) === ns[i])));
      const stated = parseDur(t['aerialway:duration']);
      const speed = stated > 30 ? len / stated : liftSpeed(t);
      const L = { id: e.id, kind, type: LIFTS[kind][0], name: t.name || t.ref || '', nodes: ns, stations: st.map(i => ns[i]), len, dur: len / speed,
        bottom: ns[0], top: ns[ns.length - 1], hours: t.opening_hours || '' };
      const cum = [0]; for (let i = 1; i < ns.length; i++) cum.push(cum[i - 1] + D(ns[i - 1], ns[i]));
      const back = BOTHWAYS[kind] ? t.oneway !== 'yes' : t.oneway === 'no';
      for (let i = 0; i < st.length; i++) for (let j = i + 1; j < st.length; j++) {
        const l = cum[st[j]] - cum[st[i]], seg = ns.slice(st[i], st[j] + 1);
        edge(seg[0], seg[seg.length - 1], { k: 'lift', len: l, dur: l / speed, ref: L, path: seg });
        if (back) edge(seg[seg.length - 1], seg[0], { k: 'lift', len: l, dur: l / speed, ref: L, path: seg.slice().reverse(), down: true });
      }
      lifts.push(L); continue;
    }
    const ty = String(t['piste:type'] || '').split(';').map(s => s.trim());
    if (!ty.includes('downhill') && !ty.includes('connection')) continue;
    seen.add(e.id);
    const closed = e.nodes ? e.nodes[0] === e.nodes[e.nodes.length - 1] : false;
    const area = t.area === 'yes' || (closed && t.area !== 'no');
    const ns = [];
    g.forEach((p, i) => {
      if (i) {                         // densifie à 40 m pour pouvoir raccorder en cours de piste
        const q = g[i - 1], n = Math.floor(dist(q.lon, q.lat, p.lon, p.lat) / 40);
        for (let k = 1; k <= n; k++) { const f = k / (n + 1); ns.push(node(null, q.lon + (p.lon - q.lon) * f, q.lat + (p.lat - q.lat) * f)); }
      }
      ns.push(node(e.nodes ? e.nodes[i] : null, p.lon, p.lat));
    });
    const diff = DIFF[t['piste:difficulty']] ? t['piste:difficulty'] : '', conn = !ty.includes('downhill');
    const P = { id: e.id, diff, color: conn && !diff ? '#6b7280' : (DIFF[diff] || ['', '#6b7280'])[1], label: conn && !diff ? 'liaison' : (DIFF[diff] || ['', ''])[0],
      name: t['piste:name'] || (/^piste/.test(t.highway || '') ? '' : t.name) || '', ref: t['piste:ref'] || (t.highway ? '' : t.ref) || '', area, nodes: ns, conn,
      raw: /backcountry/.test(t['piste:grooming'] || '') };
    const e0 = el[ns[0]], e1 = el[ns[ns.length - 1]], oneway = (t['piste:oneway'] || t.oneway) === 'yes';
    let len = 0; for (let i = 1; i < ns.length; i++) len += D(ns[i - 1], ns[i]);
    P.len = len;
    let dir = 1;                       // 1 : sens du tracé, -1 : inverse, 0 : deux sens
    if (area) dir = 9;                 // zone : sens décidé segment par segment
    else if (e0 != null && e1 != null) { const d = e0 - e1; dir = Math.abs(d) < 10 && !oneway ? 0 : d < -10 ? -1 : 1; }
    else if (conn) dir = 0;
    if (dir === -1) { P.nodes = ns.reverse(); dir = 1; }
    P.dir = dir;
    for (let i = 1; i < P.nodes.length; i++) {
      const a = P.nodes[i - 1], b = P.nodes[i]; if (a === b) continue;
      const l = D(a, b), dz = el[a] != null && el[b] != null ? el[a] - el[b] : null;
      if (dir === 1 || dir === 0 || (dir === 9 && (dz == null || dz > -1))) edge(a, b, { k: 'piste', len: l, dz, ref: P });
      if (dir === 0 || (dir === 9 && (dz == null || dz < 1))) edge(b, a, { k: 'piste', len: l, dz: dz == null ? null : -dz, ref: P, rev: true });
    }
    pistes.push(P);
  }

  /* Grille spatiale des points de piste */
  const CELL = 160, grid = new Map(), key = (i, j) => i * 100003 + j;
  const gx = lo => Math.floor(lo * MLON / CELL), gy = la => Math.floor(la * MLAT / CELL);
  const nodeWays = new Map();
  for (const P of pistes) for (const n of P.nodes) {
    let s = nodeWays.get(n); if (!s) { nodeWays.set(n, s = new Set()); const k = key(gx(lon[n]), gy(lat[n])); let c = grid.get(k); if (!c) grid.set(k, c = []); c.push(n); }
    s.add(P);
  }
  /* point le plus proche de chaque piste dans un rayon r */
  function near(lo, la, r, ok) {
    const best = new Map(), R = Math.ceil(r / CELL), X = gx(lo), Y = gy(la);
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (const n of grid.get(key(X + i, Y + j)) || []) {
      const d = dist(lo, la, lon[n], lat[n]); if (d > r || (ok && !ok(n, d))) continue;
      for (const P of nodeWays.get(n)) { const b = best.get(P); if (!b || d < b.d) best.set(P, { n, d }); }
    }
    const byNode = new Map(); for (const b of best.values()) byNode.set(b.n, b);
    return [...byNode.values()].sort((a, b) => a.d - b.d);
  }
  const rise = (a, b) => el[a] == null || el[b] == null ? 0 : el[b] - el[a];
  const link = (a, b, k) => { if (a !== b && !adj[a].some(e => e.to === b)) edge(a, b, { k, len: D(a, b), dz: -rise(a, b), ref: null }); };

  const stations = [];
  for (const L of lifts) for (const s of L.stations) stations.push(s);
  for (const L of lifts) {
    const both = BOTHWAYS[L.kind];
    L.stations.forEach((s, i) => {
      const exit = i > 0 || both, board = i < L.stations.length - 1 || both;
      if (exit) for (const c of near(lon[s], lat[s], 160, n => rise(s, n) <= 12).slice(0, 8)) link(s, c.n, 'link');
      if (board) for (const c of near(lon[s], lat[s], 160, n => rise(n, s) <= 15).slice(0, 12)) link(c.n, s, 'link');
      if (exit) for (const q of stations) if (q !== s && D(s, q) < 220 && Math.abs(rise(s, q)) < 25) link(s, q, 'link');
    });
  }
  const ends = [];
  for (const P of pistes) {
    if (P.area) {                      // une zone rejoint les pistes qui la touchent
      P.nodes.forEach((n, i) => { if (i % 3 === 0) for (const c of near(lon[n], lat[n], 45, m => rise(n, m) <= 4 && !nodeWays.get(m).has(P)).slice(0, 2)) { link(n, c.n, 'link'); if (rise(c.n, n) <= 4) link(c.n, n, 'link'); } });
      continue;
    }
    const a = P.nodes[0], b = P.nodes[P.nodes.length - 1];
    for (const n of P.dir === 0 ? [a, b] : [b]) { ends.push(n); for (const c of near(lon[n], lat[n], 100, m => rise(n, m) <= 6 && !nodeWays.get(m).has(P)).slice(0, 6)) link(n, c.n, 'link'); }
    for (const n of P.dir === 0 ? [a, b] : [a]) for (const c of near(lon[n], lat[n], 100, m => rise(m, n) <= 6 && !nodeWays.get(m).has(P)).slice(0, 6)) link(c.n, n, 'link');
  }
  /* Traversées de village à pied : seulement autour d'un village et sur terrain plat */
  const towns = places.filter(p => /^(town|village)$/.test(p.rank));
  const flat = (a, b) => {
    if (el[a] == null || el[b] == null) return false;
    for (let i = 1; i < 10; i++) { const f = i / 10, z = ele(lon[a] + (lon[b] - lon[a]) * f, lat[a] + (lat[b] - lat[a]) * f); if (z == null || Math.abs(z - (el[a] + (el[b] - el[a]) * f)) > 30) return false; }
    return true;
  };
  for (const T of towns) {
    const inT = n => dist(lon[n], lat[n], T.lon, T.lat) < 1100;
    const S = [...new Set(stations)].filter(inT), E = [...new Set([...S, ...ends.filter(inT)])];
    for (const a of E) for (const b of S) { const d = D(a, b); if (d > 160 && d < 1100 && Math.abs(rise(a, b)) < 45 && flat(a, b)) link(a, b, 'walk'); }
  }

  /* Regroupe les tronçons d'une même piste (même nom/numéro, reliés) */
  const groups = [], byKey = new Map();
  pistes.forEach(P => { const k = P.name || P.ref ? norm(P.name) + '|' + norm(P.ref) : ''; if (k) { let a = byKey.get(k); if (!a) byKey.set(k, a = []); a.push(P); } else groups.push([P]); });
  for (const list of byKey.values()) {
    const left = new Set(list);
    while (left.size) {
      const g = [left.values().next().value]; left.delete(g[0]);
      for (let i = 0; i < g.length; i++) for (const Q of [...left]) {
        const ea = [Q.nodes[0], Q.nodes[Q.nodes.length - 1]];
        if (Q.nodes.some(n => nodeWays.get(n).has(g[i])) || ea.some(x => [g[i].nodes[0], g[i].nodes[g[i].nodes.length - 1]].some(y => D(x, y) < 60))) { g.push(Q); left.delete(Q); }
      }
      groups.push(g);
    }
  }
  const runs = groups.map(g => {
    const main = g.reduce((a, b) => b.len > a.len ? b : a), all = g.flatMap(p => p.nodes);
    const hi = n => el[n] == null ? 0 : el[n];
    const lines = g.filter(p => !p.area), starts = (lines.length ? lines : g).flatMap(p => p.area ? p.nodes : p.dir === 0 ? [p.nodes[0], p.nodes[p.nodes.length - 1]] : [p.nodes[0]]);
    const top = starts.reduce((a, b) => hi(b) > hi(a) ? b : a), low = all.reduce((a, b) => hi(b) < hi(a) ? b : a);
    const R = { id: Math.min(...g.map(p => p.id)), ways: g, name: main.name, ref: main.ref, label: main.label, color: main.color, conn: main.conn, area: !lines.length,
      top, low, len: g.reduce((s, p) => s + (p.area ? 0 : p.len), 0), drop: el[top] == null ? null : Math.round(el[top] - el[low]) };
    g.forEach(p => p.run = R); return R;
  });
  const byLift = new Map(lifts.map(l => [l.id, l])), byRun = new Map();
  runs.forEach(r => r.ways.forEach(w => byRun.set(w.id, r)));
  return { lon, lat, el, adj, lifts, pistes, runs, places, near, byLift, byRun, D, stations: [...new Set(stations)] };
}

/* ---------- Plus court chemin ---------- */
class Heap {
  constructor() { this.a = []; }
  push(c, v) { const a = this.a; let i = a.length; a.push([c, v]); while (i) { const p = (i - 1) >> 1; if (a[p][0] <= c) break; a[i] = a[p]; i = p; } a[i] = [c, v]; }
  pop() { const a = this.a, r = a[0], x = a.pop(); if (a.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++; if (a[c][0] >= x[0]) break; a[i] = a[c]; i = c; } a[i] = x; } return r; }
  get size() { return this.a.length; }
}
const SKI = { calme: 13, normal: 20, rapide: 30 };   // km/h, pauses comprises
/* o : {wait s, ski, close s (heure par défaut), rules Map 'lift:id'|'run:id' → {off,close}, pure} */
const LEVEL = { novice: 0, easy: 1, intermediate: 2, advanced: 3, expert: 3, extreme: 3, freeride: 3 };
const DRAG = { drag_lift: 1, 't-bar': 1, 'j-bar': 1, platter: 1, rope_tow: 1 };
/* o.max : niveau maximal 0 à 3 ; o.noDrag : sans téléski. Une étape choisie à la main passe toujours. */
function edgeCost(e, t, o) {
  if (e.k === 'lift') {
    if (o.noDrag && DRAG[e.ref.kind]) return null;
    const r = o.rules.get('lift:' + e.ref.id) || {};
    if (r.off || t + o.wait > (r.close || o.close)) return null;
    const d = o.wait + e.dur; return [d, d + (o.pure ? 0 : 30)];
  }
  if (e.k === 'piste') {
    const P = e.ref, r = o.rules.get('run:' + P.run.id) || {};
    if (r.off || t > (r.close || 1e9)) return null;
    if ((P.raw || P.diff === 'freeride') && !(o.only && o.only.has(P))) return null;   // itinéraires non damés : jamais proposés d'office
    const max = o.max == null ? 3 : o.max, forced = o.only && o.only.has(P); if (!forced && P.diff && LEVEL[P.diff] > max) return null;
    const v = SKI[o.ski] / 3.6, g = e.dz == null ? .12 : e.dz / Math.max(e.len, 1);
    const d = e.len / (g < -.01 ? 1 : g < .03 ? Math.min(v, 2.8) : v);
    return [d, o.pure ? d : d * (P.label === 'noire' ? 1.8 : P.area ? 1.4 : 1) * (!P.diff && !P.conn && max < 3 ? 1.6 : 1)];
  }
  const d = e.len / (e.k === 'walk' ? .95 : e.dz > 3 ? 2 : 1.1);
  return [d, o.pure ? d : d * 1.6];
}
/* src/dst : Map nœud → secondes d'approche */
function search(net, src, dst, t0, o) {
  const n = net.lon.length, cost = new Float64Array(n).fill(Infinity), time = new Float64Array(n), prev = new Array(n), h = new Heap();
  for (const [v, d] of src) { cost[v] = d; time[v] = t0 + d; h.push(d, v); }
  let best = Infinity, end = -1;
  while (h.size) {
    const [c, u] = h.pop(); if (c > cost[u]) continue; if (c >= best) break;
    if (dst && dst.has(u) && c + dst.get(u) < best) { best = c + dst.get(u); end = u; }
    for (const e of net.adj[u]) {
      if (o.only && !(e.k === 'piste' && o.only.has(e.ref)) && !(e.k === 'link' && o.only.links)) continue;
      const r = edgeCost(e, time[u], o); if (!r) continue;
      const nc = c + r[1]; if (nc < cost[e.to]) { cost[e.to] = nc; time[e.to] = time[u] + r[0]; prev[e.to] = e; h.push(nc, e.to); }
    }
  }
  const back = v => { const p = []; while (prev[v]) { p.push(prev[v]); v = prev[v].from; } return p.reverse(); };
  if (!dst) return { cost, time, back };
  if (end < 0) return null;
  const path = back(end), first = path.length ? path[0].from : end;
  return { path, first, end, t: time[end] + dst.get(end), walk0: src.get(first) || 0, walk1: dst.get(end) };
}
function snap(net, lon, lat, dirIn) {   // point quelconque → nœuds d'accès, avec temps d'approche
  const e0 = net.eleAt ? net.eleAt(lon, lat) : null, m = new Map(); let dmin = Infinity;
  const ok = lim => n => { if (e0 == null || net.el[n] == null) return true; const up = dirIn ? net.el[n] - e0 : e0 - net.el[n]; return up <= lim; };
  for (const [r, lim] of [[250, 15], [600, 40], [2000, 150]]) {
    for (const c of net.near(lon, lat, r, ok(lim)).slice(0, 10)) { m.set(c.n, c.d / .9); dmin = Math.min(dmin, c.d); }
    for (const s of net.stations) { const d = dist(lon, lat, net.lon[s], net.lat[s]); if (d < r && ok(lim)(s)) { m.set(s, d / .9); dmin = Math.min(dmin, d); } }
    if (m.size) break;
  }
  return m.size ? { m, d: dmin } : null;
}
function runPath(net, R, t, o) {        // descend une piste entière, du haut au point le plus bas atteignable
  const only = new Set(R.ways); only.links = R.ways.length > 1;
  const oo = Object.assign({}, o, { only, rules: new Map() }), res = search(net, new Map([[R.top, 0]]), null, t, oo);
  let end = R.top, val = -Infinity;
  for (const w of R.ways) for (const n of w.nodes) if (res.cost[n] < Infinity) { const v = net.el[n] == null ? res.cost[n] : -net.el[n]; if (v > val) { val = v; end = n; } }
  return { path: res.back(end), end, t: res.time[end] };
}

/* stops : [{t:'pt',lon,lat,name}|{t:'lift',id}|{t:'run',id}] avec pause (min). Premier = départ, dernier = arrivée */
function plan(net, stops, t0, o) {
  let t = t0, at = null; const legs = [], arrive = [], warn = [];
  const fail = (s, i) => ({ error: true, at: i, stop: s, legs: [] });
  const add = (path, stage) => { for (const e of path) legs.push({ e, stage }); };
  const timed = [];
  const run = (path, stage) => { for (const e of path) { const r = edgeCost(e, t, Object.assign({}, o, { only: e.k === 'piste' ? new Set([e.ref]) : null, rules: new Map(), close: 1e9, noDrag: false })); timed.push({ e, t0: t, t1: t + r[0], stage }); t += r[0]; } };
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    let dst, approach = null, after = null;
    if (s.t === 'pt') { const sn = snap(net, s.lon, s.lat, i === 0); if (!sn) return fail(s, i); if (sn.d > 250) warn.push(`${s.name || 'Le point'} est à ${Math.round(sn.d / 10) * 10} m de la piste ou de la remontée la plus proche.`); dst = sn.m; approach = s; }
    else if (s.t === 'lift') {
      const L = net.byLift.get(s.id); if (!L) return fail(s, i); dst = new Map([[L.bottom, 0]]);
      after = () => { const r = o.rules.get('lift:' + L.id) || {}; if (r.off || t + o.wait > (r.close || o.close)) return false; const e = net.adj[L.bottom].find(e => e.ref === L && e.to === L.top); run([e], i); at = new Map([[L.top, 0]]); return true; };
    } else {
      const R = net.byRun.get(s.id); if (!R) return fail(s, i); dst = new Map([[R.top, 0]]);
      after = () => { const r = o.rules.get('run:' + R.id) || {}; if (r.off || t > (r.close || 1e9)) return false; const p = runPath(net, R, t, o); if (!p.path.length) return false; run(p.path, i); at = new Map([[p.end, 0]]); return true; };
    }
    if (at) {
      const r = search(net, at, dst, t, o); if (!r) return fail(s, i);
      if (r.walk0 > 45) timed.push({ walk: true, t0: t, t1: t + r.walk0, stage: i, from: stops[i - 1], to: r.first }); t += r.walk0;
      run(r.path, i);
      if (r.walk1 > 45) timed.push({ walk: true, t0: t, t1: t + r.walk1, stage: i, node: r.end, dest: s }); t += r.walk1;
      at = null;
    }
    if (after) { if (!after()) return fail(s, i); }
    else at = dst;
    arrive.push(t);
    const p = (s.pause || 0) * 60; if (p && i) { timed.push({ pause: true, t0: t, t1: t + p, stage: i, stop: s }); t += p; }
  }
  return { legs: compact(net, timed, stops), start: t0, end: t, arrive, warn };
}
const P5 = (net, n) => [+net.lon[n].toFixed(6), +net.lat[n].toFixed(6), net.el[n] == null ? null : Math.round(net.el[n])];
function compact(net, timed) {
  const out = [];
  for (const x of timed) {
    if (x.pause) { out.push({ kind: 'pause', name: 'Pause' + (x.stop.name ? ' : ' + x.stop.name : ''), t0: x.t0, t1: x.t1, stage: x.stage, pts: [] }); continue; }
    if (x.walk) {
      const pts = x.node != null ? [P5(net, x.node), [x.dest.lon, x.dest.lat, null]] : [[x.from.lon, x.from.lat, null], P5(net, x.to)];
      out.push({ kind: 'walk', name: 'Rejoindre ' + (x.node != null ? (x.dest.name || 'le point') : 'la piste'), t0: x.t0, t1: x.t1, len: dist(pts[0][0], pts[0][1], pts[1][0], pts[1][1]), stage: x.stage, pts }); continue;
    }
    const e = x.e, pts = (e.path || [e.from, e.to]).map(n => P5(net, n));
    let g;
    if (e.k === 'lift') g = { kind: 'lift', key: 'lift:' + e.ref.id + (e.down ? 'd' : ''), id: e.ref.id, type: e.ref.type, name: e.ref.name, down: !!e.down };
    else if (e.k === 'piste') g = { kind: 'run', key: e.ref.name || e.ref.ref ? 'run:' + e.ref.run.id : 'run:?' + e.ref.label, id: e.ref.run.id, name: e.ref.name, ref: e.ref.ref, label: e.ref.label, color: e.ref.color };
    else g = { kind: e.k === 'walk' ? 'walk' : 'link', key: e.k, name: e.k === 'walk' ? 'Traversée à pied ou en navette' : 'Liaison' };
    const L = out[out.length - 1];
    if (L && L.key === g.key && g.kind !== 'lift' && g.kind !== 'walk') { L.pts.push(...pts.slice(1)); L.len += e.len; L.t1 = x.t1; }
    else out.push(Object.assign(g, { t0: x.t0, t1: x.t1, len: e.len, stage: x.stage, pts }));
  }
  /* absorbe les micro-tronçons */
  for (let i = out.length - 1; i >= 0; i--) {
    const L = out[i], small = (L.kind === 'link' && L.len < 170) || (L.kind === 'run' && L.len < 70);
    if (!small || out.length < 2) continue;
    const q = out[i - 1], n = out[i + 1];
    if (n && n.kind === 'run') { n.pts = L.pts.concat(n.pts.slice(1)); n.t0 = L.t0; n.len += L.len; out.splice(i, 1); }
    else if (q && q.kind === 'run') { q.pts.push(...L.pts.slice(1)); q.t1 = L.t1; q.len += L.len; out.splice(i, 1); }
    else if (n && n.kind === 'lift') { n.approach = L.pts; n.t0 = L.t0; out.splice(i, 1); }
  }
  for (let i = out.length - 1; i > 0; i--) { const a = out[i - 1], b = out[i]; if (a.key && a.key === b.key && a.kind === 'run') { a.pts.push(...b.pts.slice(1)); a.len += b.len; a.t1 = b.t1; out.splice(i, 1); } }
  for (const L of out) { const a = L.pts[0], b = L.pts[L.pts.length - 1]; L.drop = a && b && a[2] != null && b[2] != null ? Math.round(a[2] - b[2]) : null; }
  return out;
}
/* Heure limite pour quitter `from` et atteindre `to` avant `limit`. null : impossible ; {free:true} : aucune remontée à prendre */
function lastDeparture(net, from, to, t0, limit, o) {
  const oo = Object.assign({}, o, { pure: true });
  const src = from instanceof Map ? from : (snap(net, from.lon, from.lat, true) || {}).m, dst = (snap(net, to.lon, to.lat, false) || {}).m;
  if (!src || !dst) return null;
  const at = t => { const r = search(net, src, dst, t, oo); return r && r.t <= limit ? r : null; };
  const r0 = at(t0); if (!r0) return null;
  let lo = t0, hi = Math.max(limit, t0 + 60);
  while (hi - lo > 45) { const m = (lo + hi) / 2; if (at(m)) lo = m; else hi = m; }
  return { t: lo, lifts: r0.path.filter(e => e.k === 'lift').length };
}

/* Rendez-vous : lieux classés selon l'heure à laquelle le dernier arrive.
   people : [{lon,lat}] ; cands : [{lon,lat,name,kind,node?}] */
function meet(net, people, cands, t, o) {
  const times = [], stuck = [];
  people.forEach((p, i) => { const s = snap(net, p.lon, p.lat, true); if (!s) { stuck.push(i); times.push(null); return; } const r = search(net, s.m, null, t, o); times.push(r); });
  if (stuck.length) return { stuck, places: [] };
  const out = [];
  for (const c of cands) {
    const nodes = c.node != null ? [{ n: c.node, d: 0 }] : net.near(c.lon, c.lat, 250).slice(0, 8).concat(net.stations.map(n => ({ n, d: dist(c.lon, c.lat, net.lon[n], net.lat[n]) })).filter(x => x.d < 250));
    const at = times.map(r => Math.min(Infinity, ...nodes.map(x => r.cost[x.n] < Infinity ? r.time[x.n] + x.d / .9 : Infinity)));
    if (at.every(v => v < Infinity)) { const last = Math.max(...at); out.push(Object.assign({}, c, { at, last, score: last + at.reduce((a, b) => a + b, 0) / at.length * .1 })); }
  }
  out.sort((a, b) => a.score - b.score); const places = [];
  for (const [kind, n] of [['resto', 2], ['autre', 3]]) { const got = []; for (const c of out) { if ((c.kind === 'resto') !== (kind === 'resto') || got.length === n || got.some(g => dist(g.lon, g.lat, c.lon, c.lat) < 300)) continue; got.push(c); } places.push(...got); }
  return { stuck, places: places.sort((a, b) => a.score - b.score) };
}

/* ---------- Lecture d'une position collée ---------- */
function parsePosition(txt) {
  let s = String(txt || '').trim(); if (!s) return { error: 'vide' };
  try { s = decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { /* texte libre */ }
  const NUM = '(-?\\d{1,3}[.]\\d{3,})', SEP = '\\s*[,;/ ]\\s*';
  const good = (a, b) => { a = +a; b = +b; return Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lon: b } : null; };
  const dms = [...s.matchAll(/(\d{1,3})\s*°\s*(\d{1,2}(?:[.,]\d+)?)\s*['′’]\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:["″”]|''|’’)\s*)?([NSEOW])/gi)];
  if (dms.length >= 2) {
    const v = m => (+m[1] + parseFloat(m[2].replace(',', '.')) / 60 + (m[3] ? parseFloat(m[3].replace(',', '.')) / 3600 : 0)) * (/[SOW]/i.test(m[4]) ? -1 : 1);
    const r = good(v(dms[0]), v(dms[1])); if (r) return r;
  }
  const deg = s.match(/(\d{1,2}[.,]\d{3,})\s*°\s*N\s*[,; ]\s*(\d{1,3}[.,]\d{3,})\s*°\s*E/i);
  if (deg) return good(deg[1].replace(',', '.'), deg[2].replace(',', '.'));
  for (const re of ['!3d' + NUM + '!4d' + NUM, '[?&](?:coordinate|ll|sll|q|query|daddr|destination|center|loc)=(?:loc:|[^&\\d-]{0,60}@)?' + NUM + SEP + NUM, 'geo:' + NUM + ',' + NUM, '@' + NUM + ',' + NUM, NUM + SEP + NUM]) {
    const m = s.match(new RegExp(re, 'i')); if (m) { const r = good(m[1], m[2]); if (r) return r; }
  }
  const fr = s.match(/(\d{1,2},\d{3,})\s*[;/ ]+\s*(\d{1,3},\d{3,})/); if (fr) return good(fr[1].replace(',', '.'), fr[2].replace(',', '.'));
  if (/maps\.app\.goo\.gl|goo\.gl\/maps|maps\.apple(?:\.com)?\/p\/|find(?:my)?\.apple\.com|icloud\.com/i.test(s)) return { error: 'court' };
  return { error: 'illisible' };
}
const inArea = p => p.lat > BBOX.s && p.lat < BBOX.n && p.lon > BBOX.w && p.lon < BBOX.e;

root.Core = Object.assign(dims(), { Z, setArea, toWorld, toLonLat, dist, eleFrom, buildNetwork, meet, LEVEL, DRAG, plan, search, snap, lastDeparture, parsePosition, inArea, norm, DIFF });
if (typeof module !== 'undefined') module.exports = root.Core;
})(typeof window !== 'undefined' ? window : globalThis);
