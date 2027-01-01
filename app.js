/* Skolli – interface. Tout est calculé et stocké sur le téléphone. */
(() => {
'use strict';
const VERSION = 15;                       // à garder égal au numéro de sw.js
const C = window.Core, Share = window.Share, Areas = window.Areas, Relief = window.Relief, Wx = window.Wx, $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const nowS = () => { const d = new Date(); return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(); };
const HM = t => { t = Math.max(0, Math.round(t / 60)); return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const sec = s => { const m = /^(\d\d):(\d\d)/.exec(s || ''); return m ? m[1] * 3600 + m[2] * 60 : null; };
const DUR = t => { const m = Math.max(1, Math.round(t / 60)); return m < 60 ? m + ' min' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const KM = m => m < 950 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km';

/* ---------- État et stockage ---------- */
const S = Object.assign({ stops: [{ t: 'me' }, null], depart: '', limit: '16:30', close: '16:00', wait: 4, ski: 'normal', rules: {}, friends: [], saved: [], cur: null, follow: false, leg: 0, name: '', db: '', group: null, mid: '', share: '', live: [], area: '', areas: {}, closes: {}, lvl: 3, noDrag: false, gc: null, sc: '', sos: {}, idea: '', msg: null, seen: {}, mute: [], wx: null },
  (() => { try { return JSON.parse(localStorage.getItem('pds') || '{}'); } catch (e) { return {}; } })());
const save = () => { try { localStorage.setItem('pds', JSON.stringify(S)); } catch (e) { toast('Mémoire du téléphone pleine : supprimez un itinéraire enregistré.'); } };
const idb = new Promise((ok, ko) => { const r = indexedDB.open('pds', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const kv = async (mode, f) => { const db = await idb; return new Promise((ok, ko) => { const tx = db.transaction('kv', mode), r = f(tx.objectStore('kv')); tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => ko(tx.error); }); };
const get = k => kv('readonly', s => s.get(k)), put = (k, v) => kv('readwrite', s => s.put(v, k));

let net = null, dem = null, meta = null, shade = null, me = null, tab = 'route', sel = null, heading = null, loading = null, offBy = 0, back = null, backAt = 0;
let toastT; const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 4200); };

/* fermée : signalée ici, ou par le groupe sauf si on l'a rouverte soi-même */
const byGroup = k => S.gc && S.gc.day === day() ? S.gc.m[k] : '';
const isOff = k => { const r = S.rules[k] || {}, d = day(); return r.off === d || !!byGroup(k) && r.on !== d; };
const rules = () => { const m = new Map(); for (const k of new Set([...Object.keys(S.rules), ...Object.keys(S.gc && S.gc.day === day() ? S.gc.m : {})])) m.set(k, { off: isOff(k), close: sec((S.rules[k] || {}).close) }); return m; };
const NIV = ['verte', 'bleue', 'rouge', 'noire'];
const defClose = () => S.closes[S.area] || S.close || '16:00';   // heure commune, par domaine
const opts = () => ({ max: S.lvl, noDrag: S.noDrag, wait: S.wait * 60, ski: S.ski, close: sec(defClose()) || 57600, rules: rules() });
const startTime = () => sec(S.depart) ?? (nowS() > 7.5 * 3600 && nowS() < 17 * 3600 ? nowS() : 9 * 3600);

/* ---------- Données ---------- */
const query = ({ s, w, n, e }, BB = `(${s},${w},${n},${e})`) => `[out:json][timeout:120];way["piste:type"~"downhill|connection"]${BB}->.a;relation["piste:type"~"downhill|connection"]${BB}->.r;way(r.r)->.m;
way[aerialway~"^(gondola|cable_car|mixed_lift|chair_lift|drag_lift|t-bar|j-bar|platter|rope_tow|magic_carpet)$"]${BB}->.l;way[railway=funicular]${BB}->.f;
way[tourism=alpine_hut][name]${BB}->.h;(.a;.m;.l;.f;.h;);out geom;.r out body;node(w.l)[aerialway=station];out;
(node[place~"^(town|village|hamlet)$"]${BB};node[tourism=alpine_hut]${BB};node[amenity=restaurant][name]${BB};node[natural=peak][name]${BB};);out;`;
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const okData = d => d && Array.isArray(d.elements) && d.elements.some(e => e.tags && e.tags['piste:type']) && d.elements.some(e => e.type === 'way' && e.tags && e.tags.aerialway);

const area = () => S.area && S.areas[S.area];
const inBox = (p, b) => p.lat > b.s && p.lat < b.n && p.lon > b.w && p.lon < b.e;
const areaOf = p => Object.values(S.areas).concat(Areas.list).find(a => inBox(p, a.box));
const outMsg = (n, p) => { const a = areaOf(p); return `${n} est en dehors de « ${area() ? area().name : 'ce domaine'} »${a && a.id !== S.area ? `, dans « ${a.name} ». Changez de domaine dans l’onglet Carte.` : '.'}`; };
const kid = (k, id = S.area) => k + ':' + id;

/* télécharge un domaine ; l'ancien reste en place tant que le nouveau n'est pas complet */
async function download(a) {
  if (loading) return; const prev = area(), fresh = !prev || prev.id !== a.id;
  loading = { p: 2, m: 'Demande des pistes et des remontées à OpenStreetMap…', name: a.name }; if (fresh) { net = null; draw(); } render();
  try {
    let data = null, why = '', q = 'data=' + encodeURIComponent(query(a.box));
    for (const u of [...SERVERS, SERVERS[0]]) {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 130000);
      try {
        const r = await fetch(u, { method: 'POST', body: q, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ac.signal });
        if (!r.ok) throw new Error('réponse ' + r.status);
        const d = await r.json(); if (!d || !Array.isArray(d.elements) || d.remark) throw new Error('réponse incomplète');
        if (!okData(d)) { const e = new Error(''); e.none = true; throw e; } data = d; break;
      } catch (e) { if (e.none) throw new Error(`Aucune remontée avec des pistes trouvée autour de « ${a.name} ». Essayez une zone plus grande ou une station voisine.`); why = e.name === 'AbortError' ? 'délai dépassé' : e.message; loading.m = 'Serveur occupé, nouvel essai…'; render(); await new Promise(r => setTimeout(r, 2500)); }
      finally { clearTimeout(t); }
    }
    if (!data) throw new Error('OpenStreetMap ne répond pas (' + why + '). Réessayez dans quelques minutes.');
    C.setArea(a.box, a.id); const relief = await loadDem();
    await install(a, data, relief || (fresh ? null : dem));
    toast(`« ${a.name} » est prêt et fonctionne sans réseau.`); loading = null;
  } catch (e) { loading = null; const m = e.name === 'QuotaExceededError' ? 'Mémoire du téléphone pleine : supprimez un domaine.' : e.message; if (fresh && prev) await load(prev.id); else if (fresh) net = null; toast(m); }
  render();
}
/* ouvre un domaine déjà téléchargé */
async function load(id) {
  const a = S.areas[id], [o, d, m] = [await get(kid('osm', id)), await get(kid('dem', id)), await get(kid('meta', id))];
  if (!a || !o || !m) return false;
  C.setArea(a.box, id); meta = m; if (S.area !== id) leaveArea(); S.area = id; save(); build(o, d); home(); setTimeout(weather, 400); return true;
}
function leaveArea() { S.stops = [{ t: 'me' }, null]; S.cur = null; S.follow = false; S.leg = 0; S.live = []; sel = null; back = null; track(false); }
async function choose(a) {
  $('#search').hidden = true; if (a.id === S.area && net) return;
  if (S.areas[a.id] && await load(a.id)) { tab = 'route'; render(); toast('Domaine : ' + a.name); tick(); return; }
  tab = 'data'; setH(1); await download(a); if (net) { tab = 'route'; render(); tick(); }
}
async function loadDem() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const cx = cv.getContext('2d', { willReadFrequently: true });
  const out = new Int16Array(C.DW * C.DH).fill(-32768), list = []; let done = 0, bad = 0;
  for (let y = C.TY0; y <= C.TY1; y++) for (let x = C.TX0; x <= C.TX1; x++) list.push([x, y]);
  const one = async ([x, y]) => {
    for (let k = 0; k < 3; k++) try {
      const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${C.Z}/${x}/${y}.png`); if (!r.ok) throw 0;
      const bmp = await createImageBitmap(await r.blob()); cx.clearRect(0, 0, 256, 256); cx.drawImage(bmp, 0, 0);
      const p = cx.getImageData(0, 0, 256, 256).data, ox = (x - C.TX0) * 256, oy = (y - C.TY0) * 256;
      for (let i = 0; i < 65536; i++) out[(oy + (i >> 8)) * C.DW + ox + (i & 255)] = Math.round(p[i * 4] * 256 + p[i * 4 + 1] + p[i * 4 + 2] / 256 - 32768);
      break;
    } catch (e) { if (k === 2) bad++; }
    loading.p = 40 + 55 * ++done / list.length; loading.m = `Relief : ${done} sur ${list.length}`; progress();
  };
  const q = list.slice(); await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) await one(q.shift()); }));
  return bad ? null : out;
}
async function install(a, data, relief) {
  const m = { at: Date.now(), osm: data.osm3s && data.osm3s.timestamp_osm_base || '', relief: !!relief };
  build(data, relief);
  await put(kid('osm', a.id), data); await put(kid('dem', a.id), relief || null); await put(kid('meta', a.id), m); meta = m;
  S.areas[a.id] = { id: a.id, name: a.name, box: a.box }; if (S.area !== a.id) leaveArea(); S.area = a.id; save();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  home(); setTimeout(weather, 400);
}
function build(data, relief) {
  dem = relief || null; const ele = C.eleFrom(dem); net = C.buildNetwork(data, ele); net.eleAt = ele; shade = null; prepare();
}

/* ---------- Carte ---------- */
const cv = $('#map'), c3 = $('#map3'), g = cv.getContext('2d'); let W = 0, H = 0, dpr = 1, view = { x: C.DW / 2, y: C.DH / 2, k: .5 }, paths = null, dirty = true;
let v3 = null, on3 = false, iso = null, lineSrc = null; const cam = { yaw: 0, pitch: .7 };
const freeC = () => wide() ? [W / 2 + 210, H / 2] : [W / 2, Math.max(60, (H - $('#sheet').offsetHeight + (S.follow ? 170 : 0)) / 2)];
const scr = (x, y) => { if (on3) { const p = v3.project(x, y); return p || [-9999, -9999, 0]; } return [(x - view.x) * view.k + W / 2, (y - view.y) * view.k + H / 2]; }, scrLL = p => scr(...C.toWorld(p[0], p[1]));
const unscr = (sx, sy) => { if (on3) { const q = v3.ground(sx, sy); return q ? C.toLonLat(...q) : null; } return C.toLonLat((sx - W / 2) / view.k + view.x, (sy - H / 2) / view.k + view.y); };
const wide = () => innerWidth >= 760, draw = () => { dirty = true; };
function size() { dpr = Math.min(devicePixelRatio || 1, 3); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; c3.width = Math.round(W * Math.min(dpr, 2)); c3.height = Math.round(H * Math.min(dpr, 2)); draw(); }
function prepare() {
  const xy = n => C.toWorld(net.lon[n], net.lat[n]);
  const mk = ns => { const p = new Path2D(); ns.forEach((n, i) => { const [x, y] = xy(n); i ? p.lineTo(x, y) : p.moveTo(x, y); }); return p; };
  const groups = new Map(), areas = [];
  for (const P of net.pistes) {
    if (P.area) { areas.push([P.color, mk(P.nodes), P.nodes[0] === P.nodes[P.nodes.length - 1]]); continue; }
    const dash = !!(P.conn || P.raw || P.diff === 'freeride'), k = P.color + (dash ? '|tirets' : ''); if (!groups.has(k)) groups.set(k, { color: P.color, dash, p: new Path2D() });
    groups.get(k).p.addPath(mk(P.nodes));
  }
  const L = new Path2D(); net.lifts.forEach(l => L.addPath(mk(l.nodes)));
  const mid = ns => xy(ns[ns.length >> 1]);
  const labels = [];
  for (const l of net.lifts) if (l.name) { const a = xy(l.bottom), b = xy(l.top); labels.push({ s: l.name, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, min: l.len > 1200 ? 3 : 5, c: '#14213d', lift: true, pr: l.len }); }
  for (const r of net.runs) if (r.name || r.ref) { const w = r.ways.reduce((a, b) => b.len > a.len ? b : a), m = mid(w.nodes); labels.push({ s: r.name || r.ref, x: m[0], y: m[1], min: r.len > 1500 ? 4.5 : 7, c: r.color, pr: r.len / 10 }); }
  for (const p of net.places) { const m = C.toWorld(p.lon, p.lat); labels.push({ s: p.name, x: m[0], y: m[1], min: p.rank === 'town' || p.rank === 'village' ? 0 : p.kind === 'place' ? 4 : p.kind === 'peak' ? 5 : 8, c: p.kind === 'resto' ? '#7a3d00' : '#14213d', big: p.rank === 'town' || p.rank === 'village', pr: p.rank === 'town' ? 9e9 : p.rank === 'village' ? 8e9 : 10 }); }
  labels.sort((a, b) => b.pr - a.pr);
  paths = { groups: [...groups.values()], areas, L, labels }; draw();
}
function hill() {
  const bas = net.lifts.map(l => net.el[l.bottom]).filter(z => z != null).sort((a, b) => a - b), z0 = Math.max(300, (bas[bas.length >> 3] || 1100) - 200), z1 = Math.min(700, Math.max(250, ((bas[bas.length >> 1] || 1600) - z0)));
  const w = C.DW, h = C.DH, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), im = x.createImageData(w, h), d = im.data;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = j * w + i, z = dem[o], e = dem[j * w + Math.min(w - 1, i + 1)], v = dem[Math.max(0, j - 1) * w + i], ww = dem[j * w + Math.max(0, i - 1)], s = dem[Math.min(h - 1, j + 1) * w + i];
    const dx = (e - ww) / 53, dy = (s - v) / 53, sh = (.62 + .55 * dx + .55 * dy) / Math.sqrt(1 + dx * dx + dy * dy);
    const l = Math.max(0, Math.min(1, .35 + sh * .95)), snow = Math.max(0, Math.min(1, (z - z0) / z1));
    const r = 226 + 29 * snow, gg = 233 + 21 * snow, b = 219 + 35 * snow, k = 1 - l;      // vallée claire → neige, ombres violettes
    d[o * 4] = r - 105 * k; d[o * 4 + 1] = gg - 108 * k; d[o * 4 + 2] = b - 62 * k; d[o * 4 + 3] = z < -500 ? 0 : 255;
  }
  x.putImageData(im, 0, 0); return c;
}
const LX = { lift: '#14213d', walk: '#7a3d00', link: '#6b7280' };
/* courbes de niveau en plan, avec l'altitude sur les courbes maîtresses */
function courbes(k, boxes, T) {
  if (!dem || S.iso === false) return; if (!iso || iso.dem !== dem) iso = new Relief.Contours(dem, C.DW, C.DH);
  const iv = Relief.interval(k), hw = W / 2 / k, hh = H / 2 / k, { blocks, ready } = iso.visible(view.x - hw, view.y - hh, view.x + hw, view.y + hh, iv, 12); if (!ready) draw();
  g.strokeStyle = '#8a5224'; for (const b of blocks) { g.globalAlpha = .34; g.lineWidth = .8 / k; g.stroke(b.minor); g.globalAlpha = .62; g.lineWidth = 1.3 / k; g.stroke(b.major); } g.globalAlpha = 1;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.font = '600 11px -apple-system,system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; const seen = [];
  for (const b of blocks) for (const l of b.labels) { const [x, y] = scr(l.x, l.y); if (x < 20 || y < 20 || x > W - 20 || y > H - 20 || seen.some(q => Math.hypot(q[0] - x, q[1] - y) < 105)) continue; seen.push([x, y]); let a = l.a; if (Math.cos(a) < 0) a += Math.PI; g.save(); g.translate(x, y); g.rotate(a); g.strokeStyle = '#ffffffdd'; g.lineWidth = 3.5; g.strokeText(l.s, 0, 0); g.fillStyle = '#7a4315'; g.fillText(l.s, 0, 0); g.restore(); }
  T();
}
/* câble d'une remontée : tendu entre ses points, jamais sous le sol */
function cable(p) {
  const z = p.map(q => v3.height(q[0], q[1]) + 15), out = [];
  p.forEach((a, i) => { const b = p[i + 1]; if (!b) { out.push([a[0], a[1], z[i]]); return; } const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (let j = 0; j < n; j++) { const f = j / n, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f; out.push([x, y, Math.max(z[i] + (z[i + 1] - z[i]) * f, v3.height(x, y) + 10)]); } });
  return out;
}
/* scène 3D : relief, pistes et remontées ; les noms restent dessinés par-dessus */
function scene3(legs, dim, w) {
  if (v3.src !== shade) { v3.terrain(dem, C.DW, C.DH, shade, C.M_PER_WORLD); lineSrc = null; }
  const xy = n => C.toWorld(net.lon[n], net.lat[n]), air = n => { const [x, y] = xy(n); return [x, y, v3.height(x, y) + 14]; }, ll = p => C.toWorld(p[0], p[1]);
  if (lineSrc !== paths) {
    v3.lines('zones', net.pistes.filter(P => P.area).map(P => ({ pts: P.nodes.map(xy), color: P.color }))); v3.lines('pistes', net.pistes.filter(P => !P.area).map(P => ({ pts: P.nodes.map(xy), color: P.color, dash: P.conn || P.raw || P.diff === 'freeride' })));
    v3.lines('lifts', net.lifts.map(l => ({ pts: l.nodes.map(air), color: '#14213d' }))); lineSrc = paths; v3.cur = v3.selk = undefined;
  }
  if (v3.cur !== S.cur) {
    const run = [], foot = [], lift = []; v3.air = new Map();
    for (const l of legs) { if (l.approach) run.push({ pts: l.approach.map(ll), color: LX.link }); if (l.kind === 'lift') { const q = cable(l.pts.map(ll)); v3.air.set(l, q); lift.push({ pts: q, color: LX.lift }); } else (l.kind === 'walk' ? foot : run).push({ pts: l.pts.map(ll), color: l.kind === 'run' ? l.color : LX[l.kind] || LX.link }); }
    v3.lines('route', run); v3.lines('foot', foot); v3.lines('footd', foot.map(q => ({ ...q, dash: true }))); v3.lines('cable', lift); v3.cur = S.cur;
  }
  if (v3.selk !== sel) { v3.lines('sel', sel && sel.nodes ? sel.nodes.map(ns => ({ pts: sel.s.t === 'lift' ? ns.map(air) : ns.map(xy), color: '#ff4fa3' })) : []); v3.selk = sel; }
  const [cx, cy] = freeC(); v3.camera({ x: view.x, y: view.y, k: view.k, yaw: cam.yaw, pitch: cam.pitch, W, H, cx, cy });
  v3.render([['zones', 1.2, null, dim], ['pistes', w + 2, '#ffffff', dim], ['pistes', w, null, dim], ['lifts', 1.8, null, dim], ['route', 15, '#14213d'], ['route', 11, '#ffcb05'], ['route', 4, null], ['foot', 8, '#ffffff'], ['footd', 4, null], ['cable', 11, '#ffffff'], ['cable', 3.2, null], ['sel', 7, null]], S.iso === false ? 0 : Relief.interval(view.k), Math.min(dpr, 2));
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); $('#btnN svg').style.transform = `rotate(${-cam.yaw}rad)`;
}
function set3(v) {
  if (v === on3) return;
  if (v) {
    if (!net) return; if (!dem) { toast('La vue 3D a besoin du relief : actualisez la carte du domaine.'); return; }
    try { if (!v3) { v3 = new Relief.View3D(c3); c3.addEventListener('webglcontextlost', e => { e.preventDefault(); set3(false); }); c3.addEventListener('webglcontextrestored', () => { v3 = null; }); } } catch (e) { v3 = null; toast('La vue 3D n’est pas disponible sur ce téléphone.'); return; }
    if (v3.g.isContextLost()) { toast('Vue 3D interrompue. Réessayez dans un instant.'); return; }
  }
  const [cx, cy] = freeC(), dx = (cx - W / 2) / view.k, dy = (cy - H / 2) / view.k; view.x += v ? dx : -dx; view.y += v ? dy : -dy; on3 = v; cam.yaw = 0; cam.pitch = .7;
  c3.hidden = !v; $('#btnN').hidden = !v; $('#btn3').textContent = v ? '2D' : '3D'; clampV();
  if (v && !S.tip3) { S.tip3 = 1; save(); toast('Un doigt : déplacer. Deux doigts : zoomer, tourner, ou glisser vers le haut pour incliner.'); }
}
/* dessins des remontées, communs à la carte et à la liste (cadre de 24) */
const DRAW = {
  cab: 'M3 7 21 3M12 5v5M6 10h12v9H6zM12 10v9', chair: 'M3 6.5 21 3M13 4.6V9M6 9h7M7 9v7h10v4',
  drag: 'M3 6.5 21 3M14 4.4 10.5 16M5 14.5l11 3.2', belt: 'M6 10.5h12a3.5 3.5 0 0 1 0 7H6a3.5 3.5 0 0 1 0-7zM9 14h6'
};
const P2 = {}, drawOf = t => /siège/i.test(t) ? 'chair' : /ski|neige/i.test(t) ? 'drag' : /tapis/i.test(t) ? 'belt' : 'cab', p2 = n => P2[n] || (P2[n] = new Path2D(DRAW[n]));
/* numéro de chaque étape tracée, le même sur la carte et dans la liste */
const nums = L => { let n = 0; return L.map(l => l.pts.length > 1 ? ++n : 0); };
/* flèches, pylônes, gares, pictogrammes et numéros du trajet */
function marques(legs, k, fade, boxes) {
  if (!legs.length) return; const seeZ = a => !on3 || a[2] > .4 * k && !v3.hidden(a[3]), inW = (x, y, m) => x > -m && y > -m && x < W + m && y < H + m;
  const num = nums(legs), marks = []; g.lineJoin = g.lineCap = 'round';
  const arrow = (x, y, a, m, c) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(-5 * m, -6 * m); g.lineTo(6 * m, 0); g.lineTo(-5 * m, 6 * m); g.closePath(); g.fillStyle = c; g.strokeStyle = c === '#fff' ? '#14213d' : '#fff'; g.lineWidth = 1.5; g.stroke(); g.fill(); g.restore(); };
  for (const pass of ['run', 'lift']) legs.forEach((l, i) => {
    const up = l.kind === 'lift'; if (up !== (pass === 'lift')) return;
    const air = up && on3 && v3.air && v3.air.get(l), P = air ? air.map(q => v3.project(q[0], q[1], q[2] - v3.height(q[0], q[1])) || [-9999, -9999, 0]) : l.pts.map(scrLL);
    const step = up ? 14 : 70, vis = []; let run = 0, n = 0, next = up ? 14 : 40; g.globalAlpha = on3 ? 1 : fade(l);
    for (let j = 1; j < P.length; j++) {
      const a = P[j - 1], b = P[j]; if (a[0] === -9999 || b[0] === -9999) continue; const d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!d) continue;
      const out = Math.max(a[0], b[0]) < -12 || Math.max(a[1], b[1]) < -12 || Math.min(a[0], b[0]) > W + 12 || Math.min(a[1], b[1]) > H + 12;
      if (!out) { const t = Math.atan2(b[1] - a[1], b[0] - a[0]), at = s => [a[0] + (b[0] - a[0]) * s / d, a[1] + (b[1] - a[1]) * s / d, Math.min(a[2], b[2]), a[3]];
        for (let s = Math.ceil(run / 10) * 10 - run; s <= d; s += 10) { const q = at(s); if (inW(q[0], q[1], -20)) vis.push(q); }
        for (; next <= run + d; next += step, n++) { const q = at(next - run); if (!inW(q[0], q[1], 10) || !seeZ(q)) continue; if (!up) { if (l.kind !== 'walk') arrow(q[0], q[1], t, 1, '#fff'); } else if (n % 5 === 2) arrow(q[0], q[1], t, .85, '#14213d'); else { const c = -Math.sin(t) * 5, e = Math.cos(t) * 5; g.strokeStyle = '#14213d'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(q[0] - c, q[1] - e); g.lineTo(q[0] + c, q[1] + e); g.stroke(); } }
      } else if (next <= run + d) { const m = Math.floor((run + d - next) / step) + 1; next += m * step; n += m; }
      run += d;
    }
    if (up) for (const q of [P[0], P[P.length - 1]]) if (run > 16 && inW(q[0], q[1], 10) && seeZ(q)) { g.fillStyle = '#fff'; g.strokeStyle = '#14213d'; g.lineWidth = 2.6; g.beginPath(); g.rect(q[0] - 4.5, q[1] - 4.5, 9, 9); g.fill(); g.stroke(); }
    const near = k > 3; if (l.kind === 'walk' || run < 46 || !up && !near || !vis.length) return; const q = vis[vis.length >> 1]; if (!seeZ(q)) return;
    marks.push({ x: q[0], y: q[1], up, c: up ? '#14213d' : l.color || LX.link, d: up ? drawOf(l.type || '') : '', n: near ? [num[i]] : [], key: l.kind + l.id, al: on3 ? 1 : fade(l) });
  });
  /* deux passages au même endroit : une seule pastille, avec les deux numéros */
  const put = []; for (const m of marks.sort((a, b) => b.up - a.up)) { const q = put.find(o => Math.abs(o.x - m.x) < 38 && Math.abs(o.y - m.y) < 28); if (!q) put.push(m); else if (q.key === m.key) { q.n.push(...m.n); q.al = Math.max(q.al, m.al); } }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 14px -apple-system,system-ui,sans-serif';
  for (const m of put) {
    const t = m.n.join(' · '), tw = t ? g.measureText(t).width : 0, w = m.up ? 26 + (t ? tw + 5 : 0) : Math.max(24, tw + 13), h = m.up ? 26 : 24, x = m.x - w / 2, y = m.y - h / 2; g.globalAlpha = m.al;
    g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, m.up ? 7 : 12); else g.rect(x, y, w, h); g.fillStyle = m.c; g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); g.fill(); g.fillStyle = '#fff';
    if (m.up) { g.save(); g.translate(x + 3.5 + (t ? tw + 4 : 0), y + 3); g.scale(.8, .8); g.lineWidth = 2.3; g.stroke(p2(m.d)); g.restore(); if (t) g.fillText(t, x + 6 + tw / 2, m.y + .5); } else g.fillText(t, m.x, m.y + .5);
    boxes.push([m.x, m.y - 5, w / 2 + 3], [m.x, m.y + 5, w / 2 + 3]);
  }
  g.globalAlpha = 1;
}
function frame() {
  requestAnimationFrame(frame); if (!dirty) return; dirty = false;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#eceaf1'; g.fillRect(0, 0, W, H); if (!net || !paths) { if (on3) set3(false); return; }
  if (dem && !shade) shade = hill();
  const k = view.k, legs = S.cur && !S.cur.error ? S.cur.legs.filter(l => l.pts.length > 1) : [], now = S.follow && S.cur ? S.cur.legs[S.leg] : null, done = now ? new Set(S.cur.legs.slice(0, S.leg)) : new Set(), fade = l => done.has(l) ? .3 : 1, dim = legs.length ? .5 : 1, w = Math.max(1.6, Math.min(4.5, 1 + k * .5)), boxes = [];
  if (on3) scene3(legs, dim, w); else {
  const T = () => g.setTransform(dpr * k, 0, 0, dpr * k, dpr * (W / 2 - view.x * k), dpr * (H / 2 - view.y * k));
  T(); g.imageSmoothingQuality = 'high'; if (shade) g.drawImage(shade, 0, 0);
  g.lineCap = g.lineJoin = 'round';
  courbes(k, boxes, T);
  g.globalAlpha = dim;
  for (const [c, p, closed] of paths.areas) { g.fillStyle = g.strokeStyle = c; g.lineWidth = 1 / k; if (closed) { g.globalAlpha = dim * .16; g.fill(p); g.globalAlpha = dim; } g.stroke(p); }
  for (const q of paths.groups) { g.strokeStyle = '#fff'; g.lineWidth = (w + 2) / k; g.stroke(q.p); }
  for (const q of paths.groups) { g.strokeStyle = q.color; g.lineWidth = w / k; g.setLineDash(q.dash ? [6 / k, 6 / k] : []); g.stroke(q.p); }
  g.setLineDash([]); g.strokeStyle = '#14213d'; g.lineWidth = 1.5 / k; g.stroke(paths.L);
  if (k > 2) { g.setLineDash([1.4 / k, 14 / k]); g.lineCap = 'butt'; g.lineWidth = 8 / k; g.stroke(paths.L); g.setLineDash([]); g.lineCap = 'round'; }
  g.globalAlpha = 1;
  const line = pts => { g.beginPath(); pts.forEach((p, i) => { const [x, y] = C.toWorld(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); };
  /* ruban jaune : ce qu'on skie ; pointillé : à pied ; câble blanc et bleu nuit : remontée */
  const trace = (ok, c, lw, dash) => { g.lineWidth = lw / k; g.setLineDash(dash ? [.1 / k, 8 / k] : []); for (const l of legs) for (const pts of ok(l)) { g.globalAlpha = fade(l); g.strokeStyle = c || (l.kind === 'run' && pts === l.pts ? l.color : pts === l.pts && LX[l.kind] || LX.link); line(pts); g.stroke(); } };
  const ski = l => l.kind === 'lift' ? l.approach ? [l.approach] : [] : l.kind === 'walk' ? [] : [(l.approach || []).concat(l.pts)], skiIn = l => l.kind === 'lift' || l.kind === 'walk' ? ski(l) : [l.pts], foot = l => l.kind === 'walk' ? [l.pts] : [], lift = l => l.kind === 'lift' ? [l.pts] : [];
  trace(ski, '#14213d', 15); trace(ski, '#ffcb05', 11); trace(skiIn, null, 4); trace(foot, '#fff', 8); trace(foot, null, 4, true); trace(lift, '#fff', 11); trace(lift, null, 3.2);
  g.setLineDash([]); g.globalAlpha = 1;
  if (sel && sel.nodes) { g.strokeStyle = '#ff4fa3'; g.lineWidth = 7 / k; sel.nodes.forEach(ns => { line(ns.map(n => [net.lon[n], net.lat[n]])); g.stroke(); }); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  marques(legs, k, fade, boxes);
  /* étiquettes sans chevauchement */
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; let nb = 0;
  for (const L of paths.labels) {
    if (nb > 70 || !on3 && k < L.min) continue; const [x, y, ke, p3] = scr(L.x, L.y); if (on3 && ke < Math.max(L.min, k * .35)) continue; if (x < -40 || y < -10 || x > W + 40 || y > H + 10) continue;
    g.font = `${L.big ? '700 15px' : L.lift ? '600 13px' : '600 12.5px'} -apple-system,system-ui,sans-serif`;
    const tw = g.measureText(L.s).width / 2 + 4; if (boxes.some(b => Math.abs(b[0] - x) < b[2] + tw && Math.abs(b[1] - y) < 17) || on3 && v3.hidden(p3)) continue;
    boxes.push([x, y, tw]); nb++; g.strokeStyle = '#ffffffee'; g.lineWidth = 4; g.strokeText(L.s, x, y); g.fillStyle = L.c; g.fillText(L.s, x, y);
  }
  const dot = (lo, la, c, s, ink) => { const [x, y] = scrLL([lo, la]); g.beginPath(); g.arc(x, y, 14, 0, 7); g.fillStyle = c; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); g.font = '700 14px -apple-system,system-ui,sans-serif'; g.fillStyle = ink || '#fff'; g.fillText(s, x, y + .5); };
  S.stops.forEach((s, i) => { const p = stopPos(s); if (p && s.t !== 'me') dot(p[0], p[1], '#14213d', i === 0 ? 'D' : i === S.stops.length - 1 ? 'A' : String(i)); });
  for (const f of people()) dot(f.lon, f.lat, Date.now() - f.at > 900000 ? '#7d7482' : '#c2188f', (f.name || '?').trim().slice(0, 2));
  for (const f of S.live) { const q = msgOf(f); if (!q) continue; const [x, y] = scrLL([f.lon, f.lat]); if (x < -80 || x > W + 80 || y < 0 || y > H + 40) continue; g.font = '700 14px -apple-system,system-ui,sans-serif'; const tw = g.measureText(q.s).width / 2 + 10; g.fillStyle = '#c2188f'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); if (g.roundRect) g.roundRect(x - tw, y - 47, tw * 2, 27, 13); else g.rect(x - tw, y - 47, tw * 2, 27); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.fillText(q.s, x, y - 33); }
  if (sel && !sel.nodes) dot(sel.lon, sel.lat, '#ff4fa3', '');
  if (me) { const [x, y] = scrLL([me.lon, me.lat]); g.beginPath(); g.arc(x, y, Math.max(12, Math.min(200, me.acc / C.M_PER_WORLD * (on3 ? 0 : k))), 0, 7); g.fillStyle = '#1766c926'; g.fill(); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = '#0a7bff'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3.5; g.stroke(); }
}
const clampV = () => { view.k = Math.max(.25, Math.min(on3 ? 22 : 45, view.k)); view.x = Math.max(0, Math.min(C.DW, view.x)); view.y = Math.max(0, Math.min(C.DH, view.y)); draw(); };
function fit(pts) {
  if (!pts.length) return; let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
  for (const p of pts) { const [x, y] = C.toWorld(p[0], p[1]); a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  const sh = wide() ? 0 : $('#sheet').offsetHeight, left = wide() ? 430 : 0, top = S.follow ? 210 : 60, fw = W - left - 60, fh = Math.max(80, H - sh - top - 40);
  view.k = Math.min(fw / Math.max(c - a, 8), fh / Math.max(d - b, 8), 14); if (on3) { view.k *= .85; view.x = (a + c) / 2; view.y = (b + d) / 2; return clampV(); } view.x = (a + c) / 2 - left / 2 / view.k; view.y = (b + d) / 2 + (H / 2 - (top + fh / 2 + 10)) / view.k; clampV();
}
const home = () => { if (net) fit(net.lifts.map(l => [net.lon[l.top], net.lat[l.top]])); };
const fitRoute = () => S.cur && !S.cur.error && fit(S.cur.legs.flatMap(l => l.pts));
function center(lo, la, k) { const [x, y] = C.toWorld(lo, la); if (k) view.k = Math.max(view.k, k); if (on3) { view.x = x; view.y = y; return clampV(); } view.x = x - (wide() ? 210 / view.k : 0); view.y = y + (wide() ? 0 : ($('#sheet').offsetHeight - (S.follow ? 170 : 0)) / 2 / view.k); clampV(); }

const ptr = new Map(); let moved = 0, pinch = 0, tracking = false;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); if (ptr.size === 1) moved = 0; pinch = 0; });
cv.addEventListener('pointermove', e => {
  const o = ptr.get(e.pointerId); if (!o) return; const n = [e.clientX, e.clientY];
  if (ptr.size === 1) { moved += Math.hypot(n[0] - o[0], n[1] - o[1]); if (moved > 6 && on3) { pan3(n[0] - o[0], n[1] - o[1]); track(false); } else if (moved > 6) { view.x -= (n[0] - o[0]) / view.k; view.y -= (n[1] - o[1]) / view.k; track(false); clampV(); } }
  ptr.set(e.pointerId, n);
  if (ptr.size === 2 && on3) { moved = 99; two3(); } else if (ptr.size === 2) { moved = 99; const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (pinch) { zoom(d / pinch[0], ...m); view.x -= (m[0] - pinch[1]) / view.k; view.y -= (m[1] - pinch[2]) / view.k; track(false); clampV(); } pinch = [d, ...m]; }
});
function pan3(dx, dy) { const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw), a = -dx / view.k, b = dy / view.k / Math.max(.35, Math.sin(cam.pitch)); view.x += a * c + b * s; view.y -= b * c - a * s; clampV(); }
let g3 = null;
function two3() {                         // zoom + rotation, ou inclinaison si les deux doigts glissent ensemble
  const [a, b] = [...ptr.values()], q = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), r: Math.atan2(b[1] - a[1], b[0] - a[0]), a: a[1], b: b[1], m: (a[1] + b[1]) / 2 }; track(false);
  if (!pinch) { pinch = 1; g3 = { s: q, l: q, mode: '' }; return; } const { s, l } = g3, wr = v => Math.atan2(Math.sin(v), Math.cos(v));
  if (!g3.mode) { const ya = q.a - s.a, yb = q.b - s.b; if (Math.abs(q.d - s.d) > 14 || Math.abs(wr(q.r - s.r)) > .12) g3.mode = 'z'; else if (Math.abs(ya) > 9 && Math.abs(yb) > 9 && ya * yb > 0) g3.mode = 't'; else return; g3.l = q; return; }
  if (g3.mode === 't') cam.pitch = Math.max(.2, Math.min(1.55, cam.pitch + (q.m - l.m) * .006)); else { view.k *= q.d / Math.max(1, l.d); cam.yaw = wr(cam.yaw - wr(q.r - l.r)); }
  g3.l = q; clampV();
}
const up = e => { if (!ptr.delete(e.pointerId)) return; pinch = 0; if (e.type === 'pointerup' && moved < 8 && !ptr.size) tap(e.clientX, e.clientY); };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
function zoom(f, sx, sy) { const x = (sx - W / 2) / view.k + view.x, y = (sy - H / 2) / view.k + view.y; view.k = Math.max(.25, Math.min(45, view.k * f)); view.x = x - (sx - W / 2) / view.k; view.y = y - (sy - H / 2) / view.k; clampV(); }
cv.addEventListener('wheel', e => { e.preventDefault(); if (on3) { if (e.shiftKey) { cam.yaw += (e.deltaX || e.deltaY) * .003; } else if (e.altKey) cam.pitch = Math.max(.2, Math.min(1.55, cam.pitch + e.deltaY * .002)); else view.k *= Math.exp(-e.deltaY * .0015); return clampV(); } zoom(Math.exp(-e.deltaY * .0015), e.clientX, e.clientY); }, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());
function segD(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return [Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t]; }
function tap(sx, sy) {
  if (!net) return; if (wxOpen) { wxOpen = false; return showWx(); } const p = on3 ? [sx, sy] : [(sx - W / 2) / view.k + view.x, (sy - H / 2) / view.k + view.y], px = on3 ? 1 : view.k, lim = 20 / px; let best = null, bd = lim;
  const test = (ns, f, bias) => { let q = null; for (const n of ns) { let r = C.toWorld(net.lon[n], net.lat[n]); if (on3) r = v3.project(r[0], r[1]); if (q && r) { const d = segD(p, q, r)[0] + bias / px; if (d < bd && !(on3 && v3.hidden(r[3]))) { bd = d; best = f; } } q = r; } };
  net.lifts.forEach(l => test(l.nodes, { t: 'lift', id: l.id }, 0)); net.pistes.forEach(P => P.area || test(P.nodes, { t: 'run', id: P.run.id }, 2));
  if (!best) net.pistes.forEach(P => P.area && test(P.nodes, { t: 'run', id: P.run.id }, 2));
  if (best) return select(best); const q = unscr(sx, sy); if (q) select({ t: 'pt', lon: q[0], lat: q[1], name: 'Point sur la carte' });
}

/* ---------- Lieux ---------- */
const liftName = l => `${l.type} ${l.name || 'sans nom'}`;
const runName = r => r.conn && !r.name ? 'Liaison' : r.name ? `${r.name}${r.ref && r.ref !== r.name ? ' (' + r.ref + ')' : ''}` : r.ref ? 'Piste ' + r.ref : 'Piste sans nom';
const meSub = () => 'Ma position, ' + stopInfo({ t: 'me' }).sub;
/* départ = ma position : la ligne lance elle-même la localisation */
let locating = false;
const meCell = () => me ? `<button class="nm" data-a="pick" data-i="0">Position de départ<span>${esc(meSub())}</span></button>`
  : `<button class="nm" data-a="pick" data-i="0">Position de départ</button><button class="locb" data-a="locate" ${locating ? 'disabled' : ''}>${locating ? 'Localisation en cours…' : gpsErr ? 'Position introuvable. Touchez pour réessayer' : 'Touchez ici pour me localiser'}</button>`;
const showMe = () => { const c = $('#c0'); if (c) c.innerHTML = meCell(); };
function stopInfo(s) {
  if (!s) return { name: 'Destination', sub: 'Touchez pour chercher, ou touchez la carte' };
  if (s.t === 'me') return { name: 'Ma position', sub: me ? 'GPS à ' + Math.round(me.acc) + ' m près' : 'GPS en attente' };
  if (s.t === 'lift') { const l = net && net.byLift.get(s.id); return l ? { name: liftName(l), sub: 'Remontée à prendre' } : { name: s.name || 'Remontée absente de la carte', sub: '' }; }
  if (s.t === 'run') { const r = net && net.byRun.get(s.id); return r ? { name: runName(r), sub: r.label && !r.conn ? 'Piste ' + r.label + ' à descendre' : 'À parcourir' } : { name: s.name || 'Piste absente de la carte', sub: '' }; }
  return { name: s.name || 'Point', sub: s.sub || '' };
}
function stopPos(s) {
  if (!s || !net) return null; if (s.t === 'me') return me ? [me.lon, me.lat] : null; if (s.t === 'pt') return [s.lon, s.lat];
  const n = s.t === 'lift' ? (net.byLift.get(s.id) || {}).bottom : (net.byRun.get(s.id) || {}).top; return n == null ? null : [net.lon[n], net.lat[n]];
}
const liftIc = t => `<span class="ic sq"><svg viewBox="0 0 24 24"><path d="${DRAW[drawOf(t)]}"/></svg></span>`;
const IC = {
  lift: liftIc(''),
  walk: '<span class="ic" style="background:#7a3d00"><svg viewBox="0 0 24 24"><path d="M13 4v.1M12 8l-2 6 4 2v5M10 14l-3 7M12 8l4 4"/></svg></span>',
  pause: '<span class="ic" style="background:#7a3d00"><svg viewBox="0 0 24 24"><path d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10h2a2 2 0 0 1 0 5h-2M8 5V3M12 5V3"/></svg></span>',
  pt: '<span class="ic" style="background:#56617a"><svg viewBox="0 0 24 24"><path d="M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11z"/></svg></span>'
};
const runIc = (c, r) => `<span class="ic" style="background:${c}">${esc(String(r || '').slice(0, 3))}</span>`;
IC.link = runIc('#6b7280', '');

function select(s) {
  if (s.t === 'lift') { const l = net.byLift.get(s.id); sel = { s, nodes: [l.nodes] }; }
  else if (s.t === 'run') sel = { s, nodes: net.byRun.get(s.id).ways.map(w => w.nodes) };
  else sel = { s, lon: s.lon, lat: s.lat };
  if (hPos === 0) setH(1); card(); draw();
}
function card() {
  const el = $('#card'); if (!sel) { el.hidden = true; return; }
  const s = sel.s, i = stopInfo(s); let ic = IC.pt, sub = '', extra = '';
  if (s.t === 'lift') { const l = net.byLift.get(s.id), z = net.el[l.top], a = net.el[l.bottom]; ic = liftIc(l.type); sub = `${DUR(l.dur)}, ${KM(l.len)}${z != null ? `, ${Math.round(a)} à ${Math.round(z)} m` : ''}`; }
  else if (s.t === 'run') { const r = net.byRun.get(s.id); ic = runIc(r.color, r.ref); sub = `${r.label && !r.conn ? 'Piste ' + r.label + ', ' : ''}${r.len ? KM(r.len) : 'zone de glisse'}${r.drop > 9 ? `, ${r.drop} m de dénivelé` : ''}`; }
  else { const z = net.eleAt(s.lon, s.lat); sub = z == null ? '' : Math.round(z) + ' m d’altitude'; }
  if (s.t !== 'pt') { const k = s.t + ':' + s.id, off = isOff(k); extra = `<div class="row"><button class="sec ${off ? 'off' : ''}" data-a="off" data-k="${k}">${off ? 'Fermée aujourd’hui' + (byGroup(k) ? ', selon ' + esc(byGroup(k)) : '') : 'Signaler fermée'}</button></div>`; }
  else extra = `<div class="row"><button class="sec" data-a="friendHere">Un ami est ici</button></div>`;
  el.innerHTML = `<div class="hd">${ic}<div><b>${esc(i.name)}</b><div class="soft">${esc(sub)}</div></div><button data-a="unsel" aria-label="Fermer la fiche">✕</button></div>
  <div class="row"><button class="sec" data-a="from">Départ</button><button class="pri" data-a="via">Étape</button><button class="sec" data-a="to">Arrivée</button></div>${extra}`;
  el.hidden = false;
}

/* ---------- Panneau ---------- */
let hPos = 1; const hs = () => wide() ? ['26px', '55dvh', '94dvh'] : ['calc(76px + var(--b))', '46dvh', 'calc(100dvh - var(--t) - 40px)'];
function setH(i) { hPos = i; document.documentElement.dataset.h = i; document.documentElement.style.setProperty('--h', hs()[i]); if (on3) { draw(); setTimeout(draw, 120); setTimeout(draw, 260); } }
{ let y0 = null; const gr = $('#grip'); gr.onpointerdown = e => { y0 = e.clientY; gr.setPointerCapture(e.pointerId); }; gr.onpointerup = e => { if (y0 == null) return; const d = e.clientY - y0; y0 = null; if (Math.abs(d) < 8) setH(hPos === 1 ? 2 : 1); else setH(Math.max(0, Math.min(2, hPos + (d > 0 ? -1 : 1)))); }; gr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setH((hPos + 1) % 3); } }; }
const standalone = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const an = askH && ((S.areas[askH.area] || Areas.get(askH.area) || {}).name || 'autre domaine');
  const pre = askH ? `<div class="warn"><b>Appliquer les horaires reçus ?</b><br>${esc(an)} : fermeture à ${askH.def} pour toutes${askH.closes.length ? `, sauf ${askH.closes.length} remontée${askH.closes.length > 1 ? 's' : ''} avec leur propre heure` : ''}. Ces heures remplacent les vôtres. Vérifiez-les sur les panneaux.<div class="row"><button class="pri" data-a="okHours">Appliquer</button><button class="sec" data-a="noHours">Annuler</button></div></div>` : ask ? `<div class="warn"><b>Rejoindre le groupe « ${esc(ask.name)} » ?</b>${S.group ? `<br>Vous quitterez « ${esc(S.group.name)} ».` : ''}<div class="row"><button class="pri" data-a="accept">Rejoindre</button><button class="sec" data-a="refuse">Annuler</button></div></div>` : inv ? '<div class="warn"><b>' + (/^#h/.test(inv) ? 'Vous avez reçu des horaires.' : 'Vous avez reçu une invitation de groupe.') + '</b><p>Copiez-la, ouvrez l’app installée depuis son icône, puis Amis &gt; Coller.</p><button class="pri wide" data-a="cpInv">Copier</button></div>' : '';
  $('#body').innerHTML = pre + ((!net || !area()) && tab !== 'friends' ? first() : { route: vRoute, friends: vFriends, hours: vHours, data: vData }[tab]());
  $('#btnFit').hidden = !(S.cur && !S.cur.error); card(); guide(); draw();
}
const progress = () => { const p = $('#body progress'), m = $('#lm'); if (p) p.value = loading.p; if (m) m.textContent = loading.m; };
const loadBox = () => `<p id="lm">${esc(loading.m)}</p><progress max="100" value="${loading.p}"></progress><p class="soft">Gardez l’app ouverte. Une à trois minutes selon le réseau.</p>`;
function first() {
  if (loading) return `<h2>${esc(loading.name || 'Préparation de la carte')}</h2>` + loadBox();
  if (iOS && !standalone()) return `<h2>Installez d’abord l’app</h2><ol><li>Dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».</li><li>Fermez Safari et ouvrez l’app avec sa nouvelle icône.</li><li>Téléchargez la carte depuis l’app installée.</li></ol><p class="soft">Safari et l’app installée ont chacun leur mémoire : une carte téléchargée ici ne serait pas dans l’app.</p><button class="sec wide" data-a="areas">Continuer quand même ici</button>`;
  return `<h2>Choisissez votre domaine skiable</h2><p>France et Suisse. La carte se télécharge une fois, en Wi-Fi si possible. Ensuite, tout fonctionne sans réseau.</p><button class="pri wide" data-a="areas">Choisir un domaine</button><p><button class="sec wide" data-a="imp">Importer un fichier de carte</button></p>`;
}
function vRoute() {
  const n = S.stops.length;
  const rows = S.stops.map((s, i) => { const f = stopInfo(s), end = i === 0 || i === n - 1;
    return `<div class="stop"><span class="ic" ${s ? '' : 'style="background:#9aa3b5"'}>${i === 0 ? 'D' : i === n - 1 ? 'A' : i}</span>${i === 0 && s && s.t === 'me' ? `<div id="c0">${meCell()}</div>` : `<button class="nm" data-a="pick" data-i="${i}">${esc(f.name)}<span>${esc(i === 0 && s && s.t !== 'me' ? 'Position de départ' : i === n - 1 && s ? 'Destination' : f.sub)}</span></button>`}
    <span class="ops">${end ? (s && i ? `<button data-a="clr" data-i="${i}" aria-label="Effacer">✕</button>` : '') : `<button data-a="mv" data-i="${i}" data-d="-1" aria-label="Monter" ${i === 1 ? 'disabled style="opacity:.25"' : ''}>↑</button><button data-a="mv" data-i="${i}" data-d="1" aria-label="Descendre" ${i === n - 2 ? 'disabled style="opacity:.25"' : ''}>↓</button><button data-a="rm" data-i="${i}" aria-label="Supprimer">✕</button>`}</span>
    ${end ? '' : `<select data-pause="${i}" aria-label="Pause à cette étape">${[0, 15, 30, 45, 60, 90].map(m => `<option value="${m}" ${(s.pause || 0) === m ? 'selected' : ''}>${m ? 'Pause de ' + m + ' min' : 'Sans pause'}</option>`).join('')}</select>`}</div>`; }).join('');
  let h = `<button class="dom" data-a="areas"><span>${esc(area().name)}</span><small>Changer</small></button>${rows}<div class="row"><button class="sec" data-a="add">+ Étape</button><button class="sec" data-a="loop">Boucle vers le départ</button></div>
  <div class="row"><label>Heure de départ<input type="time" id="fDep" value="${esc(S.depart)}"></label><label>Être arrivé avant<input type="time" id="fLim" value="${esc(S.limit)}"></label></div>
  <p class="soft">${S.depart ? `${sec(S.depart) < nowS() - 600 ? `${esc(S.depart)} est déjà passé aujourd’hui. ` : ''}<button class="sec" data-a="nowDep">Partir maintenant</button>` : 'Sans heure de départ, le calcul part de maintenant (ou de 09:00 la nuit).'}</p>
  <div class="row"><label>Niveau maximal<select id="fLvl">${NIV.map((n, i) => `<option value="${i}" ${S.lvl === i ? 'selected' : ''}>Piste ${n}</option>`).join('')}</select></label><label>Téléskis<select id="fDrag"><option value="">Acceptés</option><option value="1" ${S.noDrag ? 'selected' : ''}>À éviter</option></select></label></div>
  <button class="pri wide" data-a="calc">Calculer l’itinéraire</button>`;
  return h + `<div id="res">${vResult()}</div>`;
}
function vResult() {
  const r = S.cur; let h = '';
  if (r && r.error) h += `<div class="warn err">${esc(r.msg)}</div>`;
  else if (r) {
    const L = r.legs, sum = (f, k) => L.filter(f).reduce((a, l) => a + (l[k] || 0), 0), late = sec(r.limit) != null && r.end > sec(r.limit);
    h += `<div class="sum"><div><b>${HM(r.start)} à ${HM(r.end)}</b>${DUR(r.end - r.start)}</div><div><b>${L.filter(l => l.kind === 'lift').length}</b>remontées</div><div><b>${KM(sum(l => l.kind === 'run', 'len'))}</b>de pistes</div></div>
    ${late ? `<div class="warn err">Arrivée ${HM(r.end)}, après votre limite de ${esc(r.limit)}.</div>` : ''}
    ${r.last ? `<div class="warn">${r.last}</div>` : ''}${(r.warn || []).map(w => `<div class="warn">${esc(w)}</div>`).join('')}
    ${L.some(l => (l.kind === 'lift' || l.kind === 'run') && isOff(l.kind + ':' + l.id)) ? `<div class="warn err">Signalé fermé sur ce trajet : ${esc([...new Set(L.filter(l => (l.kind === 'lift' || l.kind === 'run') && isOff(l.kind + ':' + l.id)).map(legName))].join(', '))}. Recalculez l’itinéraire.</div>` : ''}
    ${S.lvl < 3 && L.some(l => l.kind === 'run' && !l.label) ? '<div class="warn">Une piste de ce trajet n’a pas de niveau indiqué sur la carte : vérifiez sa couleur sur place.</div>' : ''}
    ${S.lvl < 3 && L.some(l => l.kind === 'run' && NIV.indexOf(l.label) > S.lvl) ? '<div class="warn">Une piste que vous avez choisie dépasse votre niveau maximal.</div>' : ''}
    ${L.some(l => l.label === 'noire') ? '<div class="warn">Cet itinéraire passe par une piste noire.</div>' : ''}
    ${L.some(l => l.kind === 'walk' && !/^Rejoindre/.test(l.name)) ? '<div class="warn">Traversée de village à faire à pied ou en navette : vérifiez l’accès sur place.</div>' : ''}
    <div class="row">${S.follow ? '<button class="sec" data-a="stop">Arrêter le guidage</button>' : '<button class="pri" data-a="go">Démarrer</button>'}<button class="sec" data-a="keep">Enregistrer</button></div>
    ${(q => L.map((l, i) => legRow(l, i, q[i])).join(''))(nums(L))}`;
  }
  h += `<h2>Mes itinéraires</h2>` + (S.saved.some(mine) ? S.saved.map((x, i) => !mine(x) ? '' : `<div class="li">${IC.pt}<div><b>${esc(x.name)}</b><small>${DUR(x.cur.end - x.cur.start)}, ${x.cur.legs.filter(l => l.kind === 'lift').length} remontées</small></div><span class="act"><button class="sec" data-a="open" data-i="${i}">Ouvrir</button><button data-a="del" data-i="${i}" aria-label="Supprimer">✕</button></span></div>`).join('') : '<p class="soft">Un itinéraire enregistré reste disponible sans réseau.</p>');
  return h;
}
const mine = x => (x.area || 'pds') === S.area;
const legName = l => l.kind === 'lift' ? `${l.type} ${l.name || 'sans nom'}` : l.kind === 'run' ? (l.name || (l.ref ? 'Piste ' + l.ref : l.label === 'liaison' ? 'Liaison' : `Piste ${l.label || ''} sans nom`)) : l.name;
const legIc = l => l.kind === 'run' ? runIc(l.color, l.ref) : l.kind === 'lift' ? liftIc(l.type || '') : IC[l.kind] || IC.link;
const legSub = l => l.kind === 'pause' ? DUR(l.t1 - l.t0) : l.kind === 'lift' ? `${l.down ? 'En descente, ' : ''}${DUR(l.t1 - l.t0)} avec l’attente${l.drop ? `, ${Math.abs(l.drop)} m` : ''}` : `${l.kind === 'run' && l.label && l.name ? 'Piste ' + l.label + ', ' : ''}${KM(l.len)}, ${DUR(l.t1 - l.t0)}${l.kind === 'run' && l.drop > 9 ? `, −${l.drop} m` : ''}`;
const legRow = (l, i, n) => `<button class="leg ${S.follow && i === S.leg ? 'cur' : ''}" data-a="leg" data-i="${i}"><time>${HM(l.t0)}${n ? `<i aria-label="étape ${n}">${n}</i>` : ''}</time>${legIc(l)}<span><b>${esc(legName(l))}</b><small>${esc(legSub(l).replace('liaison, ', ''))}</small></span></button>`;
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `il y a ${Math.floor(m / 1440)} j`; };
const PAGE = location.origin + location.pathname.replace(/index\.html$/, '');
const sharing = () => !!S.group && S.share === day();
const people = () => [...S.live.map(f => Object.assign({ live: f.id }, f)), ...S.friends];
function personRow(f) {
  const d = me ? C.dist(me.lon, me.lat, f.lon, f.lat) : null, k = f.live ? 'live:' + f.live : 'f:' + S.friends.indexOf(f), old = Date.now() - f.at > 900000;
  return `<div class="li">${runIc(old ? '#7d7482' : '#c2188f', f.name.trim().slice(0, 2))}<div><b>${esc(f.name)}</b><small>${msgOf(f) ? `<span class="say">« ${esc(f.q.s)} » ${ago(f.q.at)}</span>` : ''}${f.live ? 'En direct, vu ' : f.rdv ? 'Reçu ' : 'Position reçue '}${ago(f.at)}${d != null ? ', à ' + KM(d) : ''}</small></div>${f.live ? '<span></span>' : `<button data-a="delF" data-k="${k}" aria-label="Supprimer">✕</button>`}</div>
  <div class="row" style="margin-top:6px"><button class="pri" data-a="join" data-k="${esc(k)}">Rejoindre</button><button class="sec" data-a="viaF" data-k="${esc(k)}">Étape</button><button class="sec" data-a="seeF" data-k="${esc(k)}">Voir</button></div>`;
}
let liveErr = '', liveOut = 0;
const vPeople = () => S.mute.filter(f => S.group && msgOf(f)).map(f => `<div class="li">${runIc('#7d7482', f.name.trim().slice(0, 2))}<div><b>${esc(f.name)}</b><small><span class="say">« ${esc(f.q.s)} » ${ago(f.q.at)}</span>Position non partagée</small></div><span></span></div>`).join('') + people().map(personRow).join('') || '<p class="soft">Personne sur la carte pour l’instant.</p>';
const vLiveState = () => (liveOut ? `<p class="soft">${liveOut} membre${liveOut > 1 ? 's' : ''} du groupe hors de ce domaine.</p>` : '') + (liveErr ? `<div class="warn err">${esc(liveErr)}</div>` : sharing() ? '<div class="warn ok">Vous êtes visible par le groupe jusqu’à ce soir, tant que l’app reste ouverte à l’écran.</div>' : '<p class="soft">Le groupe ne vous voit pas.</p>');
function vGroup() {
  if (S.group) return `<h2>Groupe « ${esc(S.group.name)} »</h2><div id="lst">${vLiveState()}</div>
    <button class="${sharing() ? 'off' : 'pri'} wide" data-a="share">${sharing() ? 'Arrêter de partager ma position' : 'Partager ma position en direct'}</button>
    <div class="row"><button class="sec" data-a="invite">Inviter</button><button class="sec" data-a="leave">Quitter le groupe</button></div>
    <p class="soft">Toute personne qui a l’invitation voit les positions du groupe. Les pistes et remontées que vous signalez fermées sont envoyées au groupe, même sans partager votre position.</p>`;
  return `<h2>Groupe en direct</h2><p class="soft">Un ami a déjà un groupe ? Copiez son invitation, puis touchez « Coller » ci-dessus.</p>
  <details ${S.db ? 'open' : ''}><summary>Créer un groupe</summary><label>Nom du groupe<input id="gName" maxlength="40" autocomplete="off" placeholder="Ski du jour"></label>
  <label>Adresse de la base Firebase<input id="gDb" inputmode="url" autocapitalize="off" autocorrect="off" autocomplete="off" value="${esc(S.db)}" placeholder="https://….firebasedatabase.app"></label><div id="gErr"></div>
  <button class="pri wide" data-a="mkGroup" style="margin-top:10px">Créer le groupe</button>
  <details><summary>Comment obtenir cette adresse (une seule fois)</summary><ol><li>Sur console.firebase.google.com, créez un projet gratuit. Google Analytics est inutile.</li><li>Ouvrez Realtime Database, puis « Créer une base de données ». Choisissez la Belgique et le mode verrouillé.</li><li>Onglet « Règles » : remplacez tout par le texte ci-dessous, puis « Publier ».</li><li>Onglet « Données » : copiez l’adresse qui commence par https:// et collez-la ci-dessus.</li></ol><pre>${esc(Share.RULES)}</pre><button class="sec wide" data-a="cpRules">Copier les règles</button></details></details>`;
}
let meetR = null, meetNo = new Set();
const pk = f => f.live ? 'live:' + f.live : 'f:' + S.friends.indexOf(f), guests = () => people().filter(f => !f.rdv);
function vMeet() {
  const g = guests(); if (!g.length || !net) return '';
  const inG = g.filter(f => !meetNo.has(f.name)), old = inG.filter(f => Date.now() - f.at > 1200000);
  let h = `<h2>Point de rendez-vous</h2><p class="soft">Touchez un prénom pour le retirer ou le remettre.</p><div class="chips"><span class="chip on">Moi</span>${g.map(f => `<button class="chip ${meetNo.has(f.name) ? '' : 'on'}" data-a="meetT" data-k="${esc(pk(f))}">${esc(f.name)}</button>`).join('')}</div>
  <button class="pri wide" data-a="meet" ${inG.length ? '' : 'disabled'}>Où se retrouver au plus vite ?</button>`;
  if (old.length) h += `<p class="soft">Position ancienne : ${esc(old.map(f => f.name + ' ' + ago(f.at)).join(', '))}.</p>`;
  if (meetR && meetR.msg) h += `<div class="warn err">${esc(meetR.msg)}</div>`;
  else if (meetR) h += meetR.places.map((p, i) => `<div class="li">${p.kind === 'resto' ? IC.pause : p.kind === 'place' ? IC.pt : IC.lift}<div><b>${esc(p.name)}</b><small>Tous là vers ${HM(p.last)}. ${esc(meetR.names.map((n, q) => `${n} ${HM(p.at[q])}`).join(', '))}</small></div><span></span></div><div class="row" style="margin-top:6px"><button class="pri" data-a="meetGo" data-i="${i}">Y aller</button><button class="sec" data-a="meetSend" data-i="${i}">Envoyer</button><button class="sec" data-a="meetSee" data-i="${i}">Voir</button></div>`).join('') + '<p class="soft">Calculé avec vos réglages : niveau, rythme et horaires. Un restaurant peut être fermé ou complet.</p>';
  return h;
}
function meetCands() {
  const c = [], seen = new Set(), add = (l, n, w) => { if (seen.has(n)) return; seen.add(n); c.push({ node: n, lon: net.lon[n], lat: net.lat[n], kind: 'lift', name: `${w} ${liftName(l)}` }); };
  for (const l of net.lifts) if (l.name) { add(l, l.bottom, 'Départ'); add(l, l.top, 'Arrivée'); }
  for (const p of net.places) if (p.kind === 'resto' || p.rank === 'town' || p.rank === 'village') c.push({ lon: p.lon, lat: p.lat, name: p.name, kind: p.kind === 'resto' ? 'resto' : 'place' });
  return c;
}
function vFriends() {
  return `<label style="margin-top:0">Mon prénom<input id="myName" maxlength="30" autocomplete="off" value="${esc(S.name)}"></label>
  <div class="row"><button class="pri" style="flex:1.8;padding:0 6px" data-a="sendPos">Envoyer ma position</button><button class="sec" data-a="paste">Coller</button></div>
  <p class="soft">« Coller » lit le message copié : la position d’un ami, une invitation de groupe ou des horaires.</p>
  <div id="msgs">${vMsgs()}</div>
  <h2>Sur la carte</h2><div id="ppl">${vPeople()}</div><div id="rdv">${vMeet()}</div>
  ${vGroup()}
  <details id="man"><summary>Saisir une position à la main</summary><label>Prénom<input id="fName" autocomplete="off" maxlength="30"></label><label>Lien, message ou coordonnées<textarea id="fPos" rows="3" placeholder="Lien Plans, Google Maps ou WhatsApp, ou 46.19, 6.77"></textarea></label>
  <div id="fErr"></div><button class="pri wide" data-a="addF" style="margin-top:10px">Placer sur la carte</button>
  <p class="soft">Depuis Localiser : repérez l’endroit, touchez-le sur la carte, puis « Un ami est ici ».</p></details>`;
}
let hq = '';
const ownClose = () => net.lifts.filter(l => (S.rules['lift:' + l.id] || {}).close);
const vReset = () => { const n = ownClose().length; return n ? `<button class="sec wide" data-a="allClose">Réinitialiser toutes les heures à ${defClose()}</button><p class="soft">${n} remontée${n > 1 ? 's ont' : ' a'} une heure choisie à part, en noir. Les autres suivent l’heure commune, en gris.</p>` : '<p class="soft">Cette heure vaut pour toutes les remontées. Changez une remontée ci-dessous si elle ferme à une autre heure.</p>'; };
function hoursList() { const h = document.createElement('div'); h.innerHTML = vHours(); for (const i of ['#hl', '#hr']) $(i).innerHTML = h.querySelector(i).innerHTML; }
function vHours() {
  const inR = new Set((S.cur && S.cur.legs || []).filter(l => l.kind === 'lift').map(l => l.id)), q = C.norm(hq);
  const has = l => isOff('lift:' + l.id) || (S.rules['lift:' + l.id] || {}).close;
  const list = net.lifts.filter(l => l.name && (!q || C.norm(liftName(l)).includes(q))).sort((a, b) => (inR.has(b.id) - inR.has(a.id)) || (!!has(b) - !!has(a)) || a.name.localeCompare(b.name, 'fr')).slice(0, q ? 60 : 200);
  const runsOff = [...rules()].filter(([k, r]) => /^run/.test(k) && r.off).map(([k]) => [k, net.byRun.get(+k.slice(4))]).filter(x => x[1]);
  return `<label style="margin-top:0">Heure de fermeture pour toutes les remontées<input type="time" id="fClose" value="${esc(defClose())}"></label><div id="hr" style="margin-top:10px">${vReset()}</div>
  <div class="row"><button class="sec" data-a="sendHours">Envoyer mes horaires</button><button class="sec" data-a="paste">Coller des horaires</button></div>
  <div class="row"><label>Attente par remontée<select id="fWait">${[0, 2, 4, 6, 10, 15].map(m => `<option value="${m}" ${S.wait === m ? 'selected' : ''}>${m} min</option>`).join('')}</select></label>
  <label>Mon rythme de ski<select id="fSki">${[['calme', 'Calme, 13 km/h'], ['normal', 'Normal, 20 km/h'], ['rapide', 'Rapide, 30 km/h']].map(([v, s]) => `<option value="${v}" ${S.ski === v ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div>
  <div class="warn">Les heures ne viennent pas des stations. Reportez celles des panneaux${S.area === 'pds' ? ', surtout pour les liaisons entre la France et la Suisse' : ''}.</div>
  ${Areas.live[S.area] ? `<a class="lnk" href="${Areas.live[S.area]}" target="_blank" rel="noopener">Voir les ouvertures officielles</a><p class="soft">État et horaires en direct, sur le site des stations. Demande du réseau. Signalez ensuite ici ce qui est fermé.</p>` : ''}
  ${runsOff.length ? '<h2>Pistes fermées aujourd’hui</h2>' + runsOff.map(([k, r]) => `<div class="li">${runIc(r.color, r.ref)}<div><b>${esc(runName(r))}</b></div><button class="sec" data-a="off" data-k="${k}">Rouvrir</button></div>`).join('') : ''}
  <h2>Remontées</h2><input id="hq" type="search" placeholder="Chercher une remontée" value="${esc(hq)}">
  <div id="hl">${list.map(l => { const k = 'lift:' + l.id, r = S.rules[k] || {}, off = isOff(k), by = off && byGroup(k); return `<div class="li">${liftIc(l.type)}<div><b>${esc(l.name)}</b><small>${esc(l.type)}${inR.has(l.id) ? ', sur l’itinéraire' : ''}${by ? ', fermée selon ' + esc(by) : ''}</small></div><span class="act"><span class="hc"><input type="time" data-close="${k}" class="${r.close ? '' : 'def'}" value="${esc(r.close || defClose())}" aria-label="Fermeture de ${esc(l.name)}"><small>Heure de fermeture</small></span><button class="sec ${off ? 'off' : ''}" data-a="off" data-k="${k}">${off ? 'Fermée' : 'Ouverte'}</button></span></div>`; }).join('') || '<p class="soft">Aucune remontée trouvée.</p>'}</div>
  <p class="soft">En gris : heure commune à toutes. « Fermée » ne vaut que pour aujourd’hui.</p>`;
}
function vData() {
  const d = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  return `<p class="ver">Skolli, version ${VERSION}</p><h2>${esc(area().name)}</h2>${loading ? loadBox() : `<div class="sum"><div><b>${net.lifts.length}</b>remontées</div><div><b>${net.runs.filter(r => r.name || r.ref).length}</b>pistes nommées</div></div>
  <p>Téléchargée le ${d(meta.at)}. Disponible sans réseau.</p>${meta.relief ? '' : '<div class="warn err">Le relief n’a pas pu être téléchargé. Le sens de certaines pistes et les durées sont moins sûrs : actualisez la carte.</div>'}
  <button class="pri wide" data-a="areas">Changer de domaine</button><button class="sec wide" style="margin-top:10px" data-a="dl">Actualiser cette carte</button><div class="row"><button class="sec" data-a="exp">Exporter le fichier</button><button class="sec" data-a="imp">Importer</button></div>`}
  <h2>Une idée, un problème ?</h2><textarea id="idea" rows="3" maxlength="1500" placeholder="Ce qui manque, ce qui est faux sur la carte, ce qui vous gêne…">${esc(S.idea)}</textarea><button class="sec wide" style="margin-top:10px" data-a="sendIdea">Envoyer mon idée</button><p class="soft">Envoyez le message à la personne qui vous a donné Skolli. Il contient votre texte, le domaine, la version de l’app et celle du téléphone, pas votre position.</p>
  <h2>Affichage</h2><button class="sec wide" data-a="iso">${S.iso === false ? 'Afficher' : 'Masquer'} les courbes de niveau</button>
  <h2>Avant de partir</h2><ol><li>Calculez puis enregistrez l’itinéraire.</li><li>Passez en mode avion et rouvrez l’app depuis son icône.</li><li>Vérifiez que la carte et l’itinéraire s’affichent. Le GPS fonctionne aussi en mode avion.</li></ol>
  <h2>À savoir</h2><p>L’ouverture réelle des pistes et des remontées n’est pas connue de l’app. La signalisation et les consignes des pisteurs priment toujours.</p>
  <p class="soft">Pistes et remontées : © contributeurs <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, licence ODbL. Relief : <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>, Mapzen et sources associées. Météo : <a href="https://open-meteo.com/">Open-Meteo</a>, CC BY 4.0. Recherche de stations : Nominatim. App personnelle, sans lien avec les stations.</p>`;
}

/* ---------- Recherche ---------- */
let pick = null;
function openSearch(i, insert) { $('#toast').hidden = true; pick = { i, insert }; $('#search').hidden = false; $('#q').value = ''; $('#q').placeholder = 'Remontée, piste, village, restaurant'; results(); $('#q').focus(); }
let hits = [];
function results() {
  const q = C.norm($('#q').value), ws = q.split(' ').filter(Boolean); hits = [];
  const ok = s => { const n = C.norm(s); return ws.every(w => n.includes(w)); }, add = (s, ic, name, sub, pr) => hits.push({ s, ic, name, sub, pr: pr - (q && C.norm(name).startsWith(q) ? 5 : 0) });
  if (!q || ok('ma position')) add({ t: 'me' }, IC.pt, 'Ma position', me ? 'GPS actif' : 'GPS', 0);
  people().forEach(f => (!q || ok(f.name)) && add(fStop(f, f.live ? 'live:' + f.live : 'f'), runIc('#c2188f', f.name.slice(0, 2)), f.name, 'Vu ' + ago(f.at), 1));
  net.places.forEach(p => { const v = p.rank === 'town' || p.rank === 'village'; if (q ? ok(p.name) : v) add({ t: 'pt', lon: p.lon, lat: p.lat, name: p.name }, IC.pt, p.name, { place: v ? 'Village' : 'Lieu-dit', resto: 'Restaurant ou refuge', peak: 'Sommet' }[p.kind], v ? 2 : 6); });
  if (q) { net.lifts.forEach(l => l.name && ok(l.type + ' ' + l.name) && add({ t: 'lift', id: l.id, name: liftName(l) }, liftIc(l.type), l.name, l.type, 3)); net.runs.forEach(r => (r.name || r.ref) && ok(`piste ${r.label} ${r.name} ${r.ref}`) && add({ t: 'run', id: r.id, name: runName(r) }, runIc(r.color, r.ref), runName(r), r.conn ? 'Liaison' : `Piste ${r.label}${r.len ? ', ' + KM(r.len) : ''}`, 4)); }
  hits.sort((a, b) => a.pr - b.pr || a.name.localeCompare(b.name, 'fr')); hits = hits.slice(0, 80);
  $('#qRes').innerHTML = hits.map((h, i) => `<button class="li" data-a="hit" data-i="${i}">${h.ic}<span><b>${esc(h.name)}</b><small>${esc(h.sub)}</small></span><span></span></button>`).join('') || '<p class="soft">Rien trouvé. Vous pouvez aussi toucher l’endroit sur la carte.</p>';
}
/* choix du domaine */
let found = [], geoAt = 0;
function openAreas() { pick = null; $('#toast').hidden = true; $('#search').hidden = false; $('#q').value = ''; $('#q').placeholder = 'Domaine ou station'; areaList(); $('#qRes').scrollTop = 0; }
function areaList() {
  const q = C.norm($('#q').value), ws = q.split(' ').filter(Boolean), ok = a => { const n = C.norm(`${a.name} ${a.sub || ''} ${a.region || ''}`); return ws.every(w => n.includes(w)); };
  const own = Object.values(S.areas).filter(ok), rest = Areas.list.filter(a => !S.areas[a.id] && ok(a)); let h = '', reg = '';
  if (own.length) h += '<h2>Sur ce téléphone</h2>' + own.map(a => `<div class="li">${IC.pt}<div><b>${esc(a.name)}</b><small>${a.id === S.area ? 'Domaine actuel' : 'Disponible sans réseau'}</small></div>${a.id === S.area ? '<span></span>' : `<span class="act"><button class="pri" data-a="area" data-id="${esc(a.id)}">Ouvrir</button><button data-a="rmArea" data-id="${esc(a.id)}" aria-label="Supprimer la carte et ses itinéraires">✕</button></span>`}</div>`).join('');
  const geo = q.length > 1 ? `<button class="${rest.length || own.length ? 'sec' : 'pri'} wide" style="margin:14px 0" data-a="geo">Chercher la station « ${esc($('#q').value.trim())} »</button>` : '';
  if (!rest.length) h += geo;
  for (const a of rest) { if (a.region !== reg) h += `<h2>${esc(reg = a.region)}</h2>`; h += `<button class="li" data-a="area" data-id="${a.id}">${IC.pt}<span><b>${esc(a.name)}</b><small>${esc(a.sub)}</small></span><span></span></button>`; }
  $('#qRes').innerHTML = h + (rest.length ? geo : '') + (q ? '' : '<p class="soft">Autre station : tapez son nom ci-dessus.</p>');
}
async function geocode() {              // une recherche par appui, jamais pendant la frappe
  const q = $('#q').value.trim(); if (!q || Date.now() - geoAt < 1500) return; geoAt = Date.now();
  $('#qRes').innerHTML = '<p>Recherche…</p>';
  try {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 15000), r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&countrycodes=fr,ch&accept-language=fr&q=' + encodeURIComponent(q), { signal: ac.signal }); clearTimeout(t);
    if (!r.ok) throw 0; const seen = new Set();
    found = (await r.json()).map(x => ({ name: x.name || String(x.display_name).split(',')[0], sub: x.display_name, lat: +x.lat, lon: +x.lon })).filter(p => { const k = C.norm(p.name) + p.lat.toFixed(1) + p.lon.toFixed(1); return isFinite(p.lat) && isFinite(p.lon) && !seen.has(k) && seen.add(k); });
    $('#qRes').innerHTML = found.map((p, i) => `<button class="li" data-a="place" data-i="${i}">${IC.pt}<span><b>${esc(p.name)}</b><small>${esc(p.sub)}</small></span><span></span></button>`).join('') + (found.length ? '<p class="soft">© contributeurs OpenStreetMap</p>' : '<p>Aucune station trouvée. Essayez le nom de la commune.</p>');
  } catch (e) { $('#qRes').innerHTML = '<p>La recherche demande du réseau. Réessayez, ou choisissez dans la liste.</p>'; }
}
$('#q').oninput = () => pick ? results() : areaList(); $('#q').onkeydown = e => { if (e.key === 'Enter' && !pick) geocode(); };
$('#qClose').onclick = () => { $('#search').hidden = true; };

/* ---------- Itinéraire ---------- */
const changed = () => { if (!S.follow) S.cur = null; save(); render(); };
function setStop(i, s) { S.stops[i] = s; changed(); }
function via(s) { S.stops.splice(S.stops.length - 1, 0, Object.assign({ pause: 0 }, s)); changed(); toast('Étape ajoutée : ' + stopInfo(s).name); }
async function needMe() {
  if (me && Date.now() - me.at < (watch != null ? 120000 : 30000)) return true;
  gps(true); if (!navigator.geolocation) { toast(gpsErr); return false; }
  toast('Recherche de votre position GPS…');
  const p = await new Promise(r => navigator.geolocation.getCurrentPosition(r, e => { if (e.code === 1) gpsErr = GPSNO; r(null); }, { enableHighAccuracy: true, maximumAge: 20000, timeout: me && Date.now() - me.at < 600000 ? 4000 : 15000 }));
  if (p) setMe(p); $('#toast').hidden = true;
  if (me && Date.now() - me.at < 600000) return true;           // immobile : la dernière position reste bonne
  toast(gpsErr || 'Position GPS introuvable. Choisissez un départ sur la carte.'); return false;
}
async function calc(stops, t0) {
  const st = (stops || S.stops).filter(Boolean).map(freshStop); if (st.length < 2) { toast('Choisissez au moins une étape ou une arrivée.'); return false; }
  if (st.some(s => s.t === 'me') && !await needMe()) return false;
  const real = st.map(s => s.t === 'me' ? { t: 'pt', lon: me.lon, lat: me.lat, name: 'Ma position' } : Object.assign({}, s, { name: stopInfo(s).name }));
  for (const s of real) if (s.t === 'pt' && !C.inArea({ lon: s.lon, lat: s.lat })) { S.cur = { error: true, msg: outMsg(s.name, s) }; save(); render(); return false; }
  const o = opts(), t = t0 ?? startTime(); let r = C.plan(net, real, t, o);
  if (r.error) {
    const nm = real[r.at] ? real[r.at].name : 'cette étape', free = C.plan(net, real, Math.min(t, 9 * 3600), Object.assign({}, o, { rules: new Map(), close: 86400 }));
    let msg = `Aucun passage trouvé jusqu’à « ${nm} » avec les pistes connues de la carte. Essayez un point plus proche d’une remontée ou d’une piste.`;
    const easy = S.lvl < 3 || S.noDrag ? C.plan(net, real, t, Object.assign({}, o, { max: 3, noDrag: false })) : null;
    if (easy && !easy.error) {
      const no = [...new Set(easy.legs.filter(l => l.kind === 'run' && net.byRun.get(l.id).ways.some(w => w.diff && C.LEVEL[w.diff] > S.lvl) || l.kind === 'lift' && S.noDrag && C.DRAG[net.byLift.get(l.id).kind]).map(l => l.kind === 'run' ? `${legName(l)} (${l.label})` : legName(l)))];
      msg = `Pas de passage vers « ${nm} » avec vos choix${S.lvl < 3 ? ` (piste ${NIV[S.lvl]} au maximum${S.noDrag ? ', sans téléski' : ''})` : ' (sans téléski)'}.${no.length ? ` Il faudrait prendre : ${no.join(', ')}.` : ''}`;
    } else if (!free.error) {
      const off = free.legs.filter(l => (l.kind === 'lift' || l.kind === 'run') && (o.rules.get(l.kind + ':' + l.id) || {}).off).map(legName);
      msg = off.length ? `« ${nm} » n’est pas accessible : ${off.join(', ')} est signalé fermé et il n’y a pas d’autre passage à temps.` : `Trop tard pour « ${nm} » : en partant à ${HM(t)}, une remontée du trajet serait déjà fermée.`;
    }
    r = { error: true, msg }; S.cur = r; save(); render(); return false;
  }
  r.limit = S.limit; r.stops = real;
  const A = real[real.length - 1], ap = stopPos(A), k = real.length - 2, lim = Math.min(sec(S.limit) ?? 86400, 86400);
  if (ap && k >= 1) {
    const leg = r.legs.filter(l => l.stage === k && l.pts.length).pop(), p = leg && leg.pts[leg.pts.length - 1];
    if (p) { const d = C.lastDeparture(net, { lon: p[0], lat: p[1] }, { lon: ap[0], lat: ap[1] }, r.arrive[k], lim, o); if (d) r.last = d.lifts ? `Quittez « ${esc(real[k].name)} » au plus tard à <b>${HM(d.t)}</b> pour rejoindre « ${esc(A.name)} » (${d.lifts} remontée${d.lifts > 1 ? 's' : ''} à prendre).` : `Retour de « ${esc(real[k].name)} » sans remontée à prendre.`; }
  }
  S.cur = r; S.leg = 0; save(); render(); return true;
}

/* ---------- GPS et guidage ---------- */
let watch = null, gpsErr = '', lock = null;
const GPSNO = 'Accès au GPS refusé. Autorisez-le dans Réglages, Confidentialité et sécurité, Service de localisation.';
const setMe = p => { me = { lon: p.coords.longitude, lat: p.coords.latitude, acc: p.coords.accuracy, at: Date.now() }; gpsErr = ''; showMe(); draw(); };
function gps(on) {
  if (!navigator.geolocation) { gpsErr = 'Ce navigateur ne donne pas accès au GPS.'; return; }
  if (!on) { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; return; }
  gpsErr = ''; if (watch != null) return;
  watch = navigator.geolocation.watchPosition(p => {
    setMe(p);
    if (S.follow) advance(); if (tracking) center(me.lon, me.lat); draw();
  }, e => { if (e.code === 1) { gpsErr = GPSNO; gps(false); toast(gpsErr); } }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 });
}
function track(on) { tracking = on; $('#btnMe').classList.toggle('on', on); }
const awake = async () => { try { if ((S.follow || sharing()) && navigator.wakeLock && document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen'); } catch (e) { /* facultatif */ } };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { awake(); if (S.follow) guide(); if (sharing()) gps(true); tick(); weather(); } });
function where(l) {                        // distance à l'étape et fraction parcourue
  const p = [me.lon * C.MLON, me.lat * C.MLAT], P = (l.approach || []).concat(l.pts); let best = 1e9, at = 0, acc = 0;
  for (let i = 1; i < P.length; i++) { const a = [P[i - 1][0] * C.MLON, P[i - 1][1] * C.MLAT], b = [P[i][0] * C.MLON, P[i][1] * C.MLAT], L = Math.hypot(b[0] - a[0], b[1] - a[1]), [d, t] = segD(p, a, b); if (d < best) { best = d; at = acc + t * L; } acc += L; }
  return { d: best, f: acc ? at / acc : 0, left: acc - at };
}
let pos = { f: 0, left: 0 };
function advance() {
  const L = S.cur.legs; if (!me || me.acc > 150) return;
  const tol = 45 + Math.min(me.acc, 60); let hit = null;
  const ahead = [], cap = Math.min(L.length, S.leg + 3);
  for (let i = S.leg; i < cap; i++) if (L[i].pts.length > 1) { const w = where(L[i]); ahead.push([i, w]); }
  const cur = ahead.find(a => a[0] === S.leg);
  if (cur && cur[1].d < tol && cur[1].f < .985) hit = cur;
  else hit = ahead.filter(a => a[0] > S.leg && a[1].d < tol).sort((a, b) => a[0] - b[0])[0] || (cur && cur[1].d < tol ? cur : null);
  if (hit) { if (hit[0] !== S.leg) { S.leg = hit[0]; save(); if (tab === 'route') render(); } pos = hit[1]; offBy = 0; }
  else offBy = ahead.length ? Math.min(...ahead.map(a => a[1].d)) : 0;
  if (Date.now() - backAt > 90000) returnBy();
  guide();
}
function returnBy() {
  backAt = Date.now(); const st = S.cur.stops, A = st && st[st.length - 1], ap = A && stopPos(A); if (!ap || !me || !net) return;
  back = C.lastDeparture(net, me, { lon: ap[0], lat: ap[1] }, nowS(), sec(S.limit) ?? 86400, opts()) || 'non';
}
function guide() {
  showWx();
  const el = $('#guide'); if (!S.follow || !S.cur || S.cur.error) { el.hidden = true; return; }
  const L = S.cur.legs, l = L[S.leg], n = L[S.leg + 1], left = (l.t1 - l.t0) * (1 - (l.pts.length ? pos.f : 0)), eta = nowS() + left + (S.cur.end - l.t1), lim = sec(S.limit);
  const A = S.cur.stops[S.cur.stops.length - 1];
  let al = ''; const shut = L.slice(S.leg).find(l => (l.kind === 'lift' || l.kind === 'run') && isOff(l.kind + ':' + l.id)); const mv = A.live && freshStop(A), far = mv ? C.dist(mv.lon, mv.lat, A.lon, A.lat) : 0;
  if (shut) al = `${esc(legName(shut))} : signalé fermé. Recalculez.`; else if (far > 250) al = `${esc(A.name)} a bougé de ${KM(far)}. Recalculez.`; else if (offBy > 130) al = `Vous êtes à ${KM(offBy)} de l’itinéraire.`; else if (lim != null && eta > lim) al = `Arrivée estimée après ${esc(S.limit)}.`;
  else if (back === 'non') al = `Aucun trajet à temps vers ${esc(A.name)}.`; else if (back && back.lifts) al = `Dernier départ direct vers ${esc(A.name)} : ${HM(back.t)}.`;
  el.innerHTML = `<div class="now">${legIc(l)}<div><b>${esc(legName(l))}</b>${esc(legSub(l).replace('liaison, ', ''))}</div><div class="big">${l.kind === 'lift' || l.kind === 'pause' ? DUR(left) : KM(l.pts.length ? pos.left || l.len : l.len)}</div></div>
  <div class="nxt"><span>${n ? 'Puis ' + esc(legName(n)) : 'Dernière étape'}</span><span>Arrivée ${HM(eta)}</span></div>${al ? `<div class="al">${al}</div>` : ''}
  <div class="row"><button data-a="prevL" aria-label="Étape précédente">◀</button><button data-a="nextL" aria-label="Étape suivante">▶</button><button class="${shut || offBy > 130 || far > 250 ? 'pri' : ''}" data-a="redo">Recalculer</button><button data-a="stop">Arrêter</button></div>`;
  el.hidden = false;
}

/* ---------- Amis ---------- */
const who = k => k[0] === 'l' ? S.live.find(f => f.id === k.slice(5)) : S.friends[+k.slice(2)];
const fStop = (f, k) => Object.assign({ t: 'pt', lon: f.lon, lat: f.lat, name: f.name, sub: 'Ami' }, k && k[0] === 'l' ? { live: f.id } : {});
const freshStop = s => { const f = s && s.live && S.live.find(x => x.id === s.live); return f ? Object.assign({}, s, { lon: f.lon, lat: f.lat }) : s; };
function putFriend(name, p, at, rdv) { const f = { name, lon: p.lon, lat: p.lat, at: at || Date.now(), rdv: !!rdv }, i = S.friends.findIndex(x => C.norm(x.name) === C.norm(name)); i < 0 ? S.friends.push(f) : S.friends[i] = f; save(); }
/* lit un texte reçu ; renvoie un message d'erreur ou '' */
function receive(txt, name) {
  const g = Share.readInvite(txt); if (g) { ask = g; render(); $('#body').scrollTop = 0; return ''; }
  const h = Share.readHours(txt); if (h) { askH = h; render(); $('#body').scrollTop = 0; return ''; }
  if (/#h=/.test(txt)) return 'Ces horaires sont incomplets. Copiez le message entier.';
  if (/#g=/.test(txt)) return 'Cette invitation est incomplète. Copiez le message entier.';
  const p = C.parsePosition(txt), info = Share.readPosText(txt) || {}; name = info.rdv ? info.name : name || info.name;
  if (p.error === 'court') return 'Ce lien court ne contient pas la position. Ouvrez-le dans Plans ou Google Maps, copiez les coordonnées affichées, puis collez-les.';
  if (p.error) return 'Aucune position trouvée. Copiez le message reçu, un lien Plans ou Google Maps, ou des coordonnées comme 46.1923, 6.7741.';
  if (!C.inArea(p)) return outMsg('Cette position', p);
  if (!name) { $('#man').open = true; $('#fPos').value = `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`; $('#fName').focus(); toast('Position trouvée. Indiquez le prénom.'); return ''; }
  putFriend(name, p, info.at, info.rdv); render(); if (net) center(p.lon, p.lat, 4); toast(name + ' est sur la carte.'); return '';
}
function addFriend() { const n = $('#fName').value.trim(), t = $('#fPos').value, e = !n && !/#[gh]=/.test(t) && !Share.readPosText(t) ? 'Indiquez un prénom.' : receive(t, n); if (e) $('#fErr').innerHTML = `<div class="warn err">${esc(e)}</div>`; }
async function give(text) {            // vrai si le message est parti vers une autre app ou copié
  if (navigator.share) try { await navigator.share({ text }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  try { await navigator.clipboard.writeText(text); toast('Message copié. Collez-le dans WhatsApp ou Messages.'); return true; } catch (e) { toast('Impossible de partager depuis ce navigateur.'); }
}
const myName = () => { const n = (S.name || '').trim(); if (!n) { toast('Indiquez d’abord votre prénom.'); const f = $('#myName'); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } } return n; };

/* ---------- Météo ---------- */
let wxOpen = false, wxDay = null, wxH = null, wxBusy = false, wxTry = 0;
const H0 = 8, H1 = 17, atH = (d, h) => { const x = new Date(); x.setHours(h, 0, 0, 0); x.setDate(x.getDate() + d); return +x; };
const wxNow = () => new Date().getHours(), wxDef = () => wxNow() >= H1 ? 1 : 0;         // dès 17 h : la journée de demain
/* trois altitudes du domaine : sommet des remontées, village d'altitude, départ le plus bas */
function wxPoints() {
  const L = net.lifts.filter(l => net.el[l.top] != null && net.el[l.bottom] != null); if (!L.length) return null;
  const P = (n, name) => ({ lat: net.lat[n], lon: net.lon[n], z: net.el[n], name }), top = L.reduce((a, b) => net.el[b.top] > net.el[a.top] ? b : a).top, low = L.reduce((a, b) => net.el[b.bottom] < net.el[a.bottom] ? b : a).bottom;
  const zt = net.el[top], zl = net.el[low], near = p => net.stations.some(n => C.dist(p.lon, p.lat, net.lon[n], net.lat[n]) < 900);
  const v = net.places.filter(p => p.kind === 'place' && p.rank !== 'hamlet').map(p => ({ p, z: net.eleAt(p.lon, p.lat) })).filter(x => x.z != null && x.z > zl + 250 && x.z < zt - 250 && near(x.p)).sort((a, b) => b.z - a.z)[0];
  let mid; if (v) mid = { lat: v.p.lat, lon: v.p.lon, z: v.z, name: v.p.name }; else { const b = L.map(l => l.bottom).sort((a, b) => net.el[a] - net.el[b]); mid = P(b[b.length >> 1], 'Mi-hauteur'); }
  return [P(top, 'Sommet'), mid, P(low, 'Vallée')];
}
const wxData = () => S.wx && S.wx.area === S.area ? S.wx : null;
async function weather(force) {
  if (!net || wxBusy || document.visibilityState !== 'visible') return; const d = wxData(), a = S.area;
  if (!force && d && Date.now() - d.at < 3600000 || Date.now() - wxTry < 20000) return showWx();
  const pts = wxPoints(); if (!pts) return; wxBusy = true; wxTry = Date.now(); showWx();
  try { const p = await Wx.load(pts); if (S.area === a) { S.wx = { area: a, at: Date.now(), p }; save(); } } catch (e) { /* hors réseau : la dernière prévision reste affichée */ }
  wxBusy = false; showWx();
}
const wxTitle = d => { const x = new Date(atH(d, 12)); return (d === 0 ? 'Aujourd’hui, ' : 'Demain, ') + x.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/ 1 /, ' 1er '); };
function wxCard(D, d) {
  const mid = D.p[1], hs = []; for (let h = H0; h <= H1; h++) { const q = Wx.at(mid, atH(d, h)); if (q) hs.push([h, q]); } if (!hs.length) return '<p>Pas de prévision pour ce jour. Elle se mettra à jour avec du réseau.</p>';
  const now = wxNow(), cur = d === 0 && now >= H0 && now <= H1 ? now : null, sel = hs.some(x => x[0] === wxH) ? wxH : cur != null ? cur : hs.some(x => x[0] === 12) ? 12 : hs[0][0];
  const all = D.p.map(p => { let g = 0, gh = 0, s = 0; for (let h = H0; h <= H1; h++) { const q = Wx.at(p, atH(d, h)); if (!q || cur != null && h < cur) continue; if ((q.gust || 0) > g) { g = q.gust; gh = h; } if (h > H0) s += q.snow; } return { g, gh, s }; }), T = all[0], note = [];
  if (T.g >= 60) note.push(`Rafales jusqu’à ${T.g} km/h au sommet vers ${T.gh} h : des liaisons peuvent fermer.`); if (T.s >= 1) note.push(`Neige prévue au sommet : environ ${Math.round(T.s)} cm${cur != null ? ' d’ici ce soir' : ''}.`);
  return `<div class="wxt"><b>${wxTitle(d)}</b><button data-a="wxDay">${d ? 'Aujourd’hui' : 'Demain'}</button></div>
  <div class="wxh" id="wxh">${hs.map(([h, q]) => `<button data-a="wxH" data-h="${h}" class="${h === sel ? 'on' : ''}" aria-pressed="${h === sel}"><span>${h} h</span>${Wx.icon(q.k, 34)}<b>${Wx.deg(q.t)}</b></button>`).join('')}</div>
  <div class="wxa">${D.p.map(p => { const q = Wx.at(p, atH(d, sel)); return q ? `<div><span><b>${esc(p.name)}</b><em>${p.z.toLocaleString('fr-FR')} m</em></span>${Wx.icon(q.k, 36)}<span class="d"><b>${Wx.deg(q.t)}</b>${q.feel != null && q.feel < q.t - 2 ? `<em>ressenti ${Wx.deg(q.feel)}</em>` : ''}</span><span class="d">${q.wind == null ? '' : `${q.wind} km/h`}${q.gust ? `<em>rafales ${q.gust}</em>` : ''}</span></div>` : ''; }).join('')}</div>
  ${note.map(n => `<div class="warn">${n}</div>`).join('')}<p class="soft">Prévision reçue ${ago(D.at)}, <a href="https://open-meteo.com/">Open-Meteo</a>. Elle ne remplace ni le bulletin de la station, ni celui des avalanches.</p>`;
}
function showWx() {
  const el = $('#wx'); if (!net || S.follow) { el.hidden = true; return; }
  const D = wxData(), base = wxDef(), d = wxDay == null ? base : wxDay, now = wxNow(), h = base === 0 && now >= H0 ? now : 12, q = D && Wx.at(D.p[1], atH(base, h));
  if (!q) { el.hidden = !wxBusy && !D; el.innerHTML = `<button class="wxp" data-a="wxRe">${wxBusy ? 'Météo…' : 'Météo indisponible, réessayer'}</button>`; return; }
  const old = Date.now() - D.at > 21600000, x = $('#wxh') ? $('#wxh').scrollLeft : null;
  el.innerHTML = `<button class="wxp" data-a="wx" aria-expanded="${wxOpen}">${Wx.icon(q.k, 38)}<b>${Wx.deg(q.t)}</b><span>${q.wind == null ? '' : Wx.icon('wind', 20) + q.wind + ' km/h'}</span>${base ? '<i>Demain</i>' : now < H0 ? '<i>À midi</i>' : old ? '<i>ancienne</i>' : ''}</button>${wxOpen ? `<div class="wxc">${wxCard(D, d)}</div>` : ''}`; el.hidden = false;
  const s = $('#wxh'); if (s) { if (x != null) s.scrollLeft = x; else { const on = s.querySelector('.on'); if (on) s.scrollLeft = on.offsetLeft - s.clientWidth / 2 + 28; } }
}

/* ---------- Secours ---------- */
let sosT = null, lastPat = '';
const DMS = (v, a, b) => { const x = Math.abs(v), d = Math.floor(x), m = Math.floor((x - d) * 60), s = ((x - d) * 60 - m) * 60; return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(1).padStart(4, '0')}" ${v < 0 ? b : a}`; };
function nearest() {                    // piste et remontée nommées les plus proches
  let R = null, rd = 400, L = null, ld = 1500; if (!net || !me) return '';
  for (const P of net.pistes) if (P.run.name || P.run.ref) for (const n of P.nodes) { const d = C.dist(me.lon, me.lat, net.lon[n], net.lat[n]); if (d < rd) { rd = d; R = P; } }
  for (const l of net.lifts) if (l.name) for (const n of [l.bottom, l.top]) { const d = C.dist(me.lon, me.lat, net.lon[n], net.lat[n]); if (d < ld) { ld = d; L = [l, n]; } }
  return [R && `Piste ${R.label && !R.conn ? R.label + ' ' : ''}${runName(R.run)}, à ${KM(rd)}`, L && `${L[1] === L[0].top ? 'Arrivée' : 'Départ'} ${liftName(L[0])}, à ${KM(ld)}`].filter(Boolean).join('. ');
}
const telOf = s => String(s || '').replace(/^(\s*(?:\+|00).*?)\(0\)/, '$1').replace(/[^\d+]/g, '');
function sosPos() {
  if (!me) return `<div class="warn err"><b>${gpsErr ? 'Position introuvable' : 'Recherche de votre position…'}</b><br>Appelez sans attendre. Donnez le nom de la piste et le numéro de la balise la plus proche.</div>`;
  const z = net && net.eleAt ? net.eleAt(me.lon, me.lat) : null, old = Date.now() - me.at > 120000;
  return `<div class="coord"><b>${me.lat.toFixed(5)}, ${me.lon.toFixed(5)}</b><span>${DMS(me.lat, 'N', 'S')}  ${DMS(me.lon, 'E', 'O')}</span><span>Précision ${Math.round(me.acc)} m${z == null ? '' : `, altitude environ ${Math.round(z)} m`}</span>${old ? `<span class="olds">Position prise ${ago(me.at)}</span>` : ''}</div>${nearest() ? `<p><b>${esc(nearest())}</b></p>` : ''}`;
}
/* services des pistes du domaine, le plus proche de la position en premier */
function patrols() {
  const l = (Areas.rescue[S.area] || []).map(([names, tel]) => {
    let best = null; if (me && net) for (const p of net.places) if (p.kind === 'place' && names.some(n => C.norm(n) === C.norm(p.name))) { const d = C.dist(me.lon, me.lat, p.lon, p.lat); if (!best || d < best.d) best = { d, name: p.name }; }
    return { names, tel, best };
  });
  return me && C.inArea(me) ? l.sort((a, b) => (a.best ? a.best.d : 1e9) - (b.best ? b.best.d : 1e9)) : l;
}
function vPatrols() {
  const l = patrols(), own = S.sos[S.area] || '', t = telOf(own), row = (name, tel, sub) => `<a class="pat" href="tel:${esc(telOf(tel))}"><span><b>${esc(name)}</b><small>${esc(tel)}${sub ? ', ' + esc(sub) : ''}</small></span><i>Appeler</i></a>`;
  return l.map(p => row(p.names.join(', '), p.tel, p.best && C.inArea(me) ? `${p.best.name} à ${KM(p.best.d)}` : '')).join('') + (t && !l.some(p => telOf(p.tel) === t) ? row('Numéro ajouté par vous', own, '') : '');
}
function sos() {
  const swiss = /Valais|Oberland|Grisons/.test((Areas.get(S.area) || {}).region || ''), l = Areas.rescue[S.area], b = [['112', 'France'], ['144', 'Suisse']]; if (swiss) b.reverse();
  $('#sosB').innerHTML = `<div class="two">${b.map(([n, p]) => `<a class="call big" href="tel:${n}">${n}<small>${p}</small></a>`).join('')}</div><p class="soft">En cas de doute, le 112 répond des deux côtés.</p><div id="sosP">${sosPos()}</div><button class="sec wide" data-a="sosSend">Envoyer ma position par message</button>
  <h2>Service des pistes</h2><p class="soft">Chaque station a le sien, joignable pendant l’ouverture du domaine. En dehors, appelez le 112 ou le 144.</p><div id="sosL">${vPatrols()}</div>
  ${l ? `<p class="soft">La station la plus proche n’est pas toujours celle de votre piste : au moindre doute, 112 ou 144. Numéros relevés le ${esc(Areas.rescue.date)}.</p>` : ''}
  <label>${l ? 'Ajouter un autre numéro' : 'Numéro du service des pistes'}<input id="sosN" type="tel" value="${esc(S.sos[S.area] || '')}" placeholder="Au dos du forfait ou sur le plan"></label>
  <h2>Les bons réflexes</h2><ol><li><b>Protégez.</b> Plantez des skis en croix en amont, sans bloquer un passage sans visibilité.</li><li><b>Situez.</b> Nom de la piste, secteur et numéro de la balise la plus proche.</li><li><b>Alertez.</b> Nombre de blessés et leur état. Ne raccrochez pas en premier.</li><li><b>Couvrez</b> la victime et ne la déplacez pas, sauf danger immédiat.</li></ol>
  <h2>Autres numéros</h2><div class="nums"><a href="tel:15"><b>15</b> SAMU, France</a><a href="tel:18"><b>18</b> Pompiers, France</a><a href="tel:1414"><b>1414</b> Rega, hélicoptère, Suisse. En Valais (Champéry, Morgins…), c’est le 144</a><a href="sms:114"><b>114</b> Par SMS, France, si vous ne pouvez pas parler ou entendre</a></div>
  <p class="soft">Pas de réseau ? Essayez quand même le 112, qui peut passer par un autre opérateur. Sinon, envoyez quelqu’un à la remontée la plus proche. Cette page s’ouvre sans réseau, mais l’appel et le message en demandent.</p>`;
}
function openSos() { $('#sos').hidden = false; sos(); gps(true); clearInterval(sosT); sosT = setInterval(() => { const p = $('#sosP'); if (p) p.innerHTML = sosPos(); const l = $('#sosL'); if (l && !ptr.size) { const h = vPatrols(); if (h !== lastPat) l.innerHTML = lastPat = h; } }, 3000); }

/* ---------- Groupe en direct ---------- */
let ask = null, askH = null, busy = false, again = false, lastSent = null, sentAt = 0;
const liveOn = () => S.group && document.visibilityState === 'visible';
async function tick() {
  if (busy) { again = true; return; } if (!liveOn()) return; busy = true; const g = S.group;
  try {
    if (S.share && !sharing()) { await Share.remove(g, S.mid); S.share = ''; save(); }   // le partage d'hier s'efface
    const cl = Object.keys(S.rules).filter(k => S.rules[k].off === day()).slice(0, 20).map(Share.key), q = myMsg(), cs = cl.length || q ? day() + cl.join() + '|' + (q ? q.join() : '') : '', near = me && Date.now() - me.at < 300000;
    if (cs !== S.sc || sharing() && near && (!lastSent || Date.now() - sentAt > 55000 || C.dist(me.lon, me.lat, lastSent.lon, lastSent.lat) > 15)) {
      const p = sharing() && me ? { lon: me.lon, lat: me.lat } : null, late = me ? Math.round((Date.now() - me.at) / 1000) : 0;
      if (p || cl.length || q) await Share.send(g, S.mid, Object.assign({ n: S.name }, p ? { la: +me.lat.toFixed(6), lo: +me.lon.toFixed(6), a: Math.round(me.acc) } : {}, p && late > 60 ? { d: late } : {}, cl.length ? { f: cl } : {}, q ? { q } : {})); else await Share.remove(g, S.mid);
      lastSent = p; sentAt = Date.now(); S.sc = cs;
    }
    const l = await Share.list(g, S.mid); if (S.group !== g) return;
    groupClosed(l); newMsgs(l); const rec = l.filter(f => f.loc && Date.now() - f.at < 12 * 3600000); S.live = rec.filter(f => C.inArea(f)); liveOut = rec.length - S.live.length; liveErr = ''; save();
  } catch (e) { liveErr = e.status === 401 || e.status === 403 ? 'La base refuse l’accès : vérifiez les règles Firebase.' : e.status === 404 ? 'Base introuvable : vérifiez son adresse.' : 'Pas de réseau pour le groupe. Dernières positions connues.'; }
  finally { busy = false; showLive(); if (again) { again = false; setTimeout(tick, 300); } }
}
/* messages rapides : visibles 30 minutes */
const MSGT = 1800000, myMsg = () => S.msg && Date.now() - S.msg[1] * 1000 < MSGT ? S.msg : null, msgOf = f => f.q && Date.now() - f.q.at < MSGT ? f.q : null;
function newMsgs(l) {
  const nw = l.filter(f => msgOf(f) && S.seen[f.id] !== f.q.at); for (const f of nw) S.seen[f.id] = f.q.at;
  S.mute = l.filter(f => !f.loc && msgOf(f)).map(f => ({ id: f.id, name: f.name, q: f.q }));
  if (nw.length) toast(nw.map(f => `${f.name} : ${f.q.s}`).join(' · '));
}
const vMsgs = () => { const q = myMsg(); return S.group ? `<h2>Message au groupe</h2><div class="chips msgs">${Share.MSG.map((t, i) => `<button class="chip ${q && q[0] === i ? 'on' : ''}" data-a="msg" data-i="${i}">${t}</button>`).join('')}</div><p class="soft">${q ? `« ${Share.MSG[q[0]]} » ${S.sc.endsWith('|' + q.join()) ? `envoyé à ${HM(sec(new Date(q[1] * 1000).toTimeString()))}, visible 30 minutes` : 'en attente de réseau'}. Touchez de nouveau pour l’effacer.${sharing() ? '' : ' Votre position n’est pas partagée.'}` : 'Un appui suffit. Vos amis le voient quand Skolli est ouvert. En cas d’accident, utilisez SOS.'}</p>` : ''; };
function groupClosed(l) {
  const old = S.gc && S.gc.day === day() ? S.gc.m : {}, m = {}, d0 = new Date().toDateString();
  for (const f of l) if (new Date(f.at).toDateString() === d0) for (let k of f.closed) { if (net && /^run/.test(k)) { const r = net.byRun.get(+k.slice(4)); if (r) k = 'run:' + r.id; } m[k] = m[k] || f.name; }
  S.gc = { day: day(), m }; const nw = Object.keys(m).filter(k => !old[k] && !(S.rules[k] || {}).off), nm = k => { const x = net && (/^run/.test(k) ? net.byRun.get(+k.slice(4)) : net.byLift.get(+k.slice(5))); return x ? (/^run/.test(k) ? runName(x) : liftName(x)) : ''; };
  const first = nw.find(nm); if (first) toast(`${m[first]} signale : ${nm(first)} fermé${nw.length > 1 ? ` (et ${nw.length - 1} autre${nw.length > 2 ? 's' : ''})` : ''}.`);
  if (Object.keys(m).sort().join() !== Object.keys(old).sort().join()) { if (tab === 'hours' && net && !/INPUT|SELECT/.test((document.activeElement || {}).tagName)) hoursList(); if (tab === 'route' && $('#res')) $('#res').innerHTML = vResult(); }
}
const myOk = () => !!(S.name || '').trim();
function showLive() { if (tab === 'friends') { const m = $('#rdv'); if (m && !!m.innerHTML !== !!vMeet()) m.innerHTML = vMeet(); const a = $('#ppl'), b = $('#lst'); const w = $('#msgs'); if (w) w.innerHTML = vMsgs(); if (a) a.innerHTML = vPeople(); if (b) b.innerHTML = vLiveState(); } if (S.follow) guide(); draw(); }
const idle = async () => { for (let i = 0; busy && i < 130; i++) await new Promise(r => setTimeout(r, 100)); };
async function stopShare() { S.share = ''; lastSent = null; S.sc = ''; save(); await idle(); S.sc = ''; if (S.group) await Share.remove(S.group, S.mid); }
function enter(g) { S.group = g; S.mid = Share.rnd(12); S.live = []; S.share = ''; S.sc = ''; S.gc = null; S.msg = null; S.mute = []; S.seen = {}; S.db = S.db || g.url; liveErr = ''; lastSent = null; save(); render(); tick(); }

/* ---------- Actions ---------- */
const A = {
  reload() { save(); location.reload(); },
  wx() { wxOpen = !wxOpen; wxDay = wxH = null; showWx(); weather(); }, wxRe() { wxTry = 0; weather(true); }, wxH(d) { wxH = +d.h; showWx(); }, wxDay() { wxDay = (wxDay == null ? wxDef() : wxDay) ? 0 : 1; wxH = null; const s = $('#wxh'); if (s) s.remove(); showWx(); },
  sos() { openSos(); }, sosX() { $('#sos').hidden = true; clearInterval(sosT); },
  sosSend() { if (!me) return toast('Position pas encore trouvée.'); give(`Besoin d’aide. ${(S.name || '').trim() ? S.name.trim() + ' est' : 'Je suis'} ici (relevé à ${HM(sec(new Date(me.at).toTimeString()))}, précision ${Math.round(me.acc)} m) : https://maps.google.com/?q=${me.lat.toFixed(6)},${me.lon.toFixed(6)} ${nearest()}`); },
  async sendIdea() { const x = $('#idea').value.trim(); if (!x) { $('#idea').focus(); return toast('Écrivez d’abord votre idée.'); } const os = (/(?:iPhone OS|CPU OS|Android) ([\d_.]+)/.exec(navigator.userAgent) || [])[0] || 'autre appareil'; if (await give(`Idée pour Skolli${S.name ? ', de ' + S.name : ''} :\n${x}\n\n(version ${VERSION}, ${area() ? area().name : 'aucun domaine'}, ${os.replace(/_/g, '.')})`)) { S.idea = ''; save(); if ($('#idea')) $('#idea').value = ''; } },
  msg(d) { if (!S.name.trim() && !myName()) return; const i = +d.i, q = myMsg(); S.msg = q && q[0] === i ? null : [i, Math.floor(Date.now() / 1000)]; save(); $('#msgs').innerHTML = vMsgs(); tick(); },
  meetT(d) { const f = who(d.k); if (!f) return; meetNo.has(f.name) ? meetNo.delete(f.name) : meetNo.add(f.name); meetR = null; $('#rdv').innerHTML = vMeet(); },
  async meet() {
    if (!await needMe()) return; const g = guests().filter(f => !meetNo.has(f.name)), all = [me, ...g], names = ['Moi', ...g.map(f => f.name)]; if (!C.inArea(me)) return toast(outMsg('Votre position', me));
    toast('Calcul du rendez-vous…'); await new Promise(r => setTimeout(r, 60)); const r = C.meet(net, all, meetCands(), nowS(), opts()); $('#toast').hidden = true;
    meetR = r.stuck.length ? { msg: `${r.stuck.map(i => names[i]).join(', ')} : trop loin d’une piste ou d’une remontée.` } : r.places.length ? { places: r.places, names } : { msg: 'Aucun endroit accessible à tous maintenant, avec vos horaires, votre niveau maximal et vos choix de téléskis.' };
    $('#rdv').innerHTML = vMeet(); $('#rdv').scrollIntoView({ block: 'start' });
  },
  async meetGo(d) { const p = meetR.places[d.i]; S.stops = [{ t: 'me' }, { t: 'pt', lon: p.lon, lat: p.lat, name: p.name, sub: 'Rendez-vous' }]; S.depart = ''; S.cur = null; S.follow = false; tab = 'route'; save(); render(); if (await calc()) { setH(1); fitRoute(); } },
  meetSend(d) { const p = meetR.places[d.i]; give(Share.meetText(p.name.slice(0, 60), HM(p.last), p)); }, meetSee(d) { const p = meetR.places[d.i]; track(false); setH(1); select({ t: 'pt', lon: p.lon, lat: p.lat, name: p.name }); center(p.lon, p.lat, 5); },
  async locate() { locating = true; gpsErr = ''; showMe(); const ok = await needMe(); locating = false; if (!ok) gpsErr = gpsErr || 'introuvable'; showMe(); if (ok) { if (C.inArea(me)) center(me.lon, me.lat, 4); else toast(outMsg('Votre position', me)); } },
  dl() { download(area()); }, iso() { S.iso = S.iso === false; save(); render(); }, areas() { openAreas(); }, area(d) { choose(S.areas[d.id] || Areas.get(d.id)); },
  async rmArea(d, b) { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Supprimer ?'; b.classList.add('off'); return; } const a = S.areas[d.id]; delete S.areas[d.id]; S.saved = S.saved.filter(x => (x.area || 'pds') !== d.id); save(); for (const k of ['osm', 'dem', 'meta']) await kv('readwrite', s => s.delete(kid(k, d.id))); areaList(); toast(`Carte « ${a.name} » supprimée.`); },
  place(d) { const p = found[d.i]; $('#qRes').innerHTML = `<h2>${esc(p.name)}</h2><p>Quelle taille a le domaine ?</p>` + [[6, 'Petite station', '12 km de côté'], [10, 'Domaine moyen', '20 km de côté'], [16, 'Grand domaine relié', '32 km de côté, plus long à charger']].map(([r, n, t]) => `<button class="li" data-a="zone" data-i="${d.i}" data-r="${r}">${IC.pt}<span><b>${n}</b><small>${t}</small></span><span></span></button>`).join('') + '<p class="soft">En cas de doute, prenez « Domaine moyen ».</p>'; },
  zone(d) { const p = found[d.i], r = +d.r, y = r / 111.195, x = y / Math.cos(p.lat * Math.PI / 180), f = v => +v.toFixed(4); choose({ id: `z${p.lat.toFixed(2)}_${p.lon.toFixed(2)}_${r}`, name: p.name, box: { s: f(p.lat - y), w: f(p.lon - x), n: f(p.lat + y), e: f(p.lon + x) } }); }, geo() { geocode(); },
  unsel() { sel = null; card(); draw(); },
  from() { const s = sel.s; sel = null; tab = 'route'; setStop(0, s); }, via() { const s = sel.s; sel = null; tab = 'route'; via(s); }, to() { const s = sel.s; sel = null; tab = 'route'; setStop(S.stops.length - 1, s); },
  friendHere() { const s = sel.s; sel = null; tab = 'friends'; if (hPos !== 2) setH(2); render(); $('#man').open = true; $('#fPos').value = `${s.lat.toFixed(6)}, ${s.lon.toFixed(6)}`; $('#fName').focus(); },
  off(d) { const r = S.rules[d.k] || (S.rules[d.k] = {}), was = isOff(d.k); r.off = was || byGroup(d.k) ? '' : day(); r.on = was && byGroup(d.k) ? day() : ''; if (!S.follow) S.cur = null; save(); render(); tick(); if (S.follow) toast('Noté. Touchez « Recalculer » pour en tenir compte.'); },
  pick(d) { openSearch(+d.i); }, add() { openSearch(S.stops.length - 1, true); }, clr(d) { setStop(+d.i, null); }, rm(d) { S.stops.splice(+d.i, 1); changed(); },
  mv(d) { const i = +d.i, j = i + +d.d; [S.stops[i], S.stops[j]] = [S.stops[j], S.stops[i]]; changed(); },
  async loop() { const s = S.stops[0]; if (s && s.t === 'me') { if (!await needMe()) return; setStop(S.stops.length - 1, { t: 'pt', lon: me.lon, lat: me.lat, name: 'Retour au départ' }); } else if (s) setStop(S.stops.length - 1, Object.assign({}, s, { pause: 0 })); },
  nowDep() { S.depart = ''; changed(); }, async calc() { S.follow = false; if (await calc()) { if (hPos === 2) setH(1); fitRoute(); } const r = $('#res'); if (r && S.cur) r.scrollIntoView({ block: 'start' }); },
  hit(d) { const s = hits[d.i].s; $('#search').hidden = true; if (pick.insert) via(s); else setStop(pick.i, Object.assign({}, S.stops[pick.i] && S.stops[pick.i].pause ? { pause: S.stops[pick.i].pause } : {}, s)); const p = stopPos(s); if (p) center(p[0], p[1], 3); },
  leg(d) { const l = S.cur.legs[d.i]; if (l.pts.length) { setH(1); fit(l.pts); } },
  keep() { const r = S.cur, n = r.stops, name = `${n[0].name} → ${n[n.length - 1].name}`; S.saved.unshift({ area: S.area, name, at: Date.now(), stops: r.stops, cur: r }); save(); render(); toast('Itinéraire enregistré, disponible sans réseau.'); },
  open(d) { const x = S.saved[d.i]; S.follow = false; S.cur = JSON.parse(JSON.stringify(x.cur)); S.stops = JSON.parse(JSON.stringify(x.stops)); S.leg = 0; save(); render(); $('#body').scrollTop = 0; setH(1); fitRoute(); },
  del(d) { const x = S.saved.splice(+d.i, 1)[0]; save(); render(); toast('« ' + x.name + ' » supprimé.'); },
  go() { S.follow = true; S.leg = 0; offBy = 0; back = null; backAt = 0; pos = { f: 0, left: 0 }; save(); gps(true); track(true); awake(); setH(0); render(); if (me) { advance(); center(me.lon, me.lat, 6); } else fitRoute(); },
  stop() { S.follow = false; back = null; if (lock) { lock.release().catch(() => {}); lock = null; } save(); setH(1); render(); },
  prevL() { S.leg = Math.max(0, S.leg - 1); pos = { f: 0, left: 0 }; save(); render(); }, nextL() { S.leg = Math.min(S.cur.legs.length - 1, S.leg + 1); pos = { f: 0, left: 0 }; save(); render(); },
  async redo() { const old = S.cur, st = old.stops, k = Math.max(1, old.legs[S.leg].stage || 1), next = [{ t: 'me' }, ...st.slice(k)]; const keepLeg = S.leg; if (await calc(next, nowS())) { S.stops = S.cur.stops.slice(); S.stops[0] = { t: 'me' }; offBy = 0; back = null; backAt = 0; pos = { f: 0, left: 0 }; save(); render(); fitRoute(); toast('Itinéraire recalculé.'); } else { const m = S.cur && S.cur.error ? S.cur.msg : ''; S.cur = old; S.leg = keepLeg; save(); render(); if (m) toast(m); } },
  addF: addFriend, delF(d) { S.friends.splice(+d.k.slice(2), 1); save(); render(); },
  viaF(d) { const f = who(d.k); if (f) { tab = 'route'; via(fStop(f, d.k)); } }, seeF(d) { const f = who(d.k); if (f) { track(false); setH(1); center(f.lon, f.lat, 5); } },
  async join(d) { const f = who(d.k); if (!f) return; S.stops = [{ t: 'me' }, fStop(f, d.k)]; S.depart = ''; S.cur = null; S.follow = false; tab = 'route'; save(); render(); if (await calc()) { setH(1); fitRoute(); } },
  async sendPos() { if (!myName()) return; const had = me && Date.now() - me.at < 60000; if (!had && !await needMe()) return; const t = Share.posText(S.name.trim(), me); if (had) return give(t); toast('Position trouvée. Touchez de nouveau « Envoyer ma position ».'); },
  async paste() { let t = ''; try { t = await navigator.clipboard.readText(); } catch (e) { if (tab !== 'friends') { tab = 'friends'; render(); } $('#man').open = true; $('#fPos').focus(); return toast('Collez le message dans la case.'); } const e = receive(t); if (e) toast(e); },
  mkGroup() { const u = Share.cleanUrl($('#gDb').value), n = $('#gName').value.trim() || 'Ski'; if (!u) { $('#gErr').innerHTML = '<div class="warn err">Adresse non reconnue. Elle finit par firebasedatabase.app ou firebaseio.com.</div>'; return; } S.db = u; enter({ url: u, secret: Share.rnd(16), name: n }); toast('Groupe créé. Envoyez l’invitation à vos amis.'); },
  invite() { give(Share.invite(S.group, PAGE)); }, async cpRules() { try { await navigator.clipboard.writeText(Share.RULES); toast('Règles copiées.'); } catch (e) { toast('Sélectionnez le texte des règles pour le copier.'); } },
  async share() { if (sharing()) { render(); try { await stopShare(); toast('Vous n’êtes plus visible.'); } catch (e) { toast('Partage arrêté. Sans réseau, votre dernière position reste visible du groupe.'); } return render(); } if (!myName() || !await needMe()) return; S.share = day(); save(); awake(); render(); tick(); },
  async leave() { const g = S.group; let ok = true; S.share = ''; try { await idle(); await Share.remove(g, S.mid); } catch (e) { ok = false; } S.group = null; S.share = ''; S.sc = ''; S.gc = null; S.msg = null; S.mute = []; S.live = []; liveErr = ''; save(); render(); toast(ok ? 'Vous avez quitté le groupe.' : 'Groupe quitté. Sans réseau, votre dernière position n’a pas pu être effacée.'); },
  async accept() { const g = ask; ask = null; S.share = ''; if (S.group) try { await idle(); await Share.remove(S.group, S.mid); } catch (e) { /* hors réseau */ } enter(g); toast('Vous êtes dans le groupe. Votre position n’est pas encore partagée.'); }, refuse() { ask = null; render(); },
  allClose(d, b) { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = `Confirmer : ${defClose()} partout`; b.classList.add('off'); return; } for (const l of ownClose()) S.rules['lift:' + l.id].close = ''; save(); stale(); hoursList(); toast('Toutes les remontées ferment à ' + defClose() + '.'); },
  sendHours() { give(Share.hoursText(S.area, area().name, defClose(), ownClose().map(l => [l.id, S.rules['lift:' + l.id].close]), PAGE)); }, noHours() { askH = null; render(); },
  okHours() { const h = askH; askH = null; if (h.area === S.area) for (const l of ownClose()) S.rules['lift:' + l.id].close = ''; S.closes[h.area] = h.def; for (const [id, t] of h.closes) (S.rules['lift:' + id] || (S.rules['lift:' + id] = {})).close = t; if (!S.follow) S.cur = null; tab = 'hours'; save(); render(); toast(h.area === S.area ? 'Horaires appliqués.' : 'Horaires gardés pour ce domaine.'); },
  async cpInv() { try { await navigator.clipboard.writeText(PAGE + inv); toast('Copié. Ouvrez l’app, puis Amis > Coller.'); } catch (e) { toast('Copiez le message d’invitation reçu.'); } },
  imp() { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json'; i.onchange = async () => { try { const d = JSON.parse(await i.files[0].text()); if (!okData(d)) throw 0; loading = { p: 40, m: 'Relief…' }; render(); const a = d.skolli && d.skolli.box && d.skolli.id ? { id: String(d.skolli.id), name: String(d.skolli.name), box: d.skolli.box } : area() || Areas.get('pds'), same = net && a.id === S.area; C.setArea(a.box, a.id); if (!same) net = null; const z = same && dem || await loadDem(); await install(a, d, z); toast('Carte importée.'); } catch (e) { toast('Ce fichier n’est pas une carte reconnue.'); if (!net && S.area) { loading = null; await load(S.area); } } loading = null; render(); }; i.click(); },
  async exp() { const b = new Blob([JSON.stringify(Object.assign({}, await get(kid('osm')), { skolli: area() }))], { type: 'application/json' }), f = new File([b], `carte-${S.area}.json`, { type: b.type }); try { if (navigator.canShare && navigator.canShare({ files: [f] })) return await navigator.share({ files: [f] }); } catch (e) { return; } const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = f.name; a.click(); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) A[b.dataset.a](b.dataset, b); });
$('#tabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.tab; if (tab === 'friends' && S.name && me === null) navigator.permissions && navigator.permissions.query({ name: 'geolocation' }).then(p => p.state === 'granted' && gps(true)).catch(() => {}); if (hPos === 0) setH(1); sel = null; render(); $('#body').scrollTop = 0; };
document.addEventListener('change', e => {
  const t = e.target, set = (k, v) => { S[k] = v; save(); };
  if (t.id === 'fLvl' || t.id === 'fDrag') { if (t.id === 'fLvl') S.lvl = +t.value; else S.noDrag = !!t.value; if (!S.follow) S.cur = null; save(); $('#res').innerHTML = vResult(); $('#btnFit').hidden = !S.cur; draw(); }
  else if (t.id === 'fDep' || t.id === 'fLim') { const k = t.id === 'fDep' ? 'depart' : 'limit'; if (S[k] === t.value) return; S[k] = t.value; if (!S.follow) S.cur = null; save(); $('#res').innerHTML = vResult(); $('#btnFit').hidden = !S.cur; draw(); }
  else if (t.id === 'myName') { S.name = t.value.trim(); save(); lastSent = null; }
  else if (t.id === 'fClose') { if (!t.value) t.value = defClose(); S.closes[S.area] = t.value; save(); stale(); hoursList(); } else if (t.id === 'fWait') { set('wait', +t.value); stale(); } else if (t.id === 'fSki') { set('ski', t.value); stale(); }
  else if (t.dataset.close) { (S.rules[t.dataset.close] || (S.rules[t.dataset.close] = {})).close = t.value; t.classList.toggle('def', !t.value); if (!t.value) t.value = defClose(); save(); stale(); $('#hr').innerHTML = vReset(); }
  else if (t.dataset.pause) { S.stops[t.dataset.pause].pause = +t.value; changed(); }
});
const stale = () => { if (S.cur && !S.follow) { S.cur = null; save(); draw(); $('#btnFit').hidden = true; } };
document.addEventListener('input', e => { if (e.target.id === 'idea') { S.idea = e.target.value; save(); } if (e.target.id === 'sosN') { S.sos[S.area] = e.target.value.trim(); save(); $('#sosL').innerHTML = lastPat = vPatrols(); } if (e.target.id === 'hq') { hq = e.target.value; hoursList(); } });
$('#btnMe').onclick = async () => { if (await needMe()) { track(true); center(me.lon, me.lat, 5); if (!C.inArea(me)) { track(false); toast(outMsg('Votre position', me)); home(); } } };
$('#btnSos').onclick = openSos;
$('#btn3').onclick = () => set3(!on3); $('#btnN').onclick = () => { cam.yaw = 0; draw(); };
$('#btnFit').onclick = () => { track(false); fitRoute(); };

/* ---------- Démarrage ---------- */
addEventListener('resize', size); size(); setH(1); requestAnimationFrame(frame);
setInterval(() => { if (S.follow) guide(); }, 20000); setInterval(tick, 15000); setInterval(weather, 300000);
let inv = '';
{ const g = Share.readInvite(location.hash), h = Share.readHours(location.hash); if (g || h) { if (standalone() || !iOS) { ask = g; askH = h; tab = 'friends'; } else inv = location.hash; } if (location.hash) history.replaceState(null, '', location.pathname); }
(async () => {
  if ('serviceWorker' in navigator) {
    const sw = navigator.serviceWorker, had = !!sw.controller;       // nouvelle version installée : proposer de recharger
    sw.addEventListener('controllerchange', () => { if (!had) return; const b = $('#banner'); b.innerHTML = '<div class="row" style="margin:0;align-items:center"><span>Nouvelle version prête</span><button class="pri" data-a="reload">Mettre à jour</button></div>'; b.hidden = false; });
    sw.register('sw.js').then(r => { let t = Date.now(); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - t > 60000) { t = Date.now(); r.update().catch(() => {}); } }); }).catch(() => {});
  }
  try {
    if (!S.area) { const o = await get('osm'), m = await get('meta'); if (o && m) { const a = Areas.get('pds'); await put('osm:pds', o); await put('dem:pds', await get('dem') || null); await put('meta:pds', m); S.areas.pds = { id: 'pds', name: a.name, box: a.box }; S.area = 'pds'; save(); for (const k of ['osm', 'dem', 'meta']) await kv('readwrite', s => s.delete(k)); } }
    if (S.area) await load(S.area);
  } catch (e) { toast('Le stockage du téléphone est inaccessible (navigation privée ?).'); }
  render(); if (net) { S.cur && !S.cur.error ? fitRoute() : home(); if (sharing()) { gps(true); awake(); } tick(); if (S.follow) { gps(true); track(true); setH(0); awake(); } else if (navigator.permissions) navigator.permissions.query({ name: 'geolocation' }).then(p => p.state === 'granted' && gps(true)).catch(() => {}); }
})();
})();
