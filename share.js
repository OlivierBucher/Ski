/* Partage de position : messages à copier et groupe en direct chiffré.
   Le serveur ne reçoit que des données illisibles sans le lien d'invitation. */
(function (root) {
'use strict';
const HOST = /^https:\/\/[a-z0-9-]+(\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)$/i;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const rnd = n => b64(crypto.getRandomValues(new Uint8Array(n)));
const cleanUrl = s => { const m = String(s || '').trim().match(/https:\/\/[^\s/?#]+/i); return m && HOST.test(m[0]) ? m[0].toLowerCase() : null; };
const sha = s => crypto.subtle.digest('SHA-256', enc.encode(s));
const keys = new Map();
async function keyOf(secret) {
  if (!keys.has(secret)) keys.set(secret, { id: b64(await sha('pds-id:' + secret)), key: await crypto.subtle.importKey('raw', await sha('pds-key:' + secret), 'AES-GCM', false, ['encrypt', 'decrypt']) });
  return keys.get(secret);
}
async function seal(secret, o) { const { key } = await keyOf(secret), iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(o)))), a = new Uint8Array(12 + c.length); a.set(iv); a.set(c, 12); return b64(a); }
async function open(secret, s) { const { key } = await keyOf(secret), a = un64(s); return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: a.slice(0, 12) }, key, a.slice(12)))); }
async function call(url, init) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 12000);
  try { const r = await fetch(url, Object.assign({ signal: ac.signal, cache: 'no-store' }, init)); if (!r.ok) { const e = new Error('réponse ' + r.status); e.status = r.status; throw e; } return await r.json(); } finally { clearTimeout(t); }
}
const path = async (g, m) => `${g.url}/g/${(await keyOf(g.secret)).id}${m ? '/' + m : ''}.json`;
const send = async (g, mid, o) => call(await path(g, mid), { method: 'PUT', body: JSON.stringify({ c: await seal(g.secret, o), t: { '.sv': 'timestamp' } }) });
const remove = async (g, mid) => call(await path(g, mid), { method: 'DELETE' });
/* messages rapides : seul le numéro circule. Ne pas changer l'ordre, ajouter à la fin. */
const MSG = ['J’arrive', 'Attendez-moi', 'Je vous attends ici', 'Encore une descente', 'Je fais une pause', 'Je mange', 'Je rentre', 'OK'];
/* fermetures : 'lift:123' ↔ 'l3f' */
const key = k => { const [t, id] = k.split(':'); return (t === 'lift' ? 'l' : 'r') + Number(id).toString(36); };
const unkey = s => { const m = /^([lr])([0-9a-z]{1,10})$/.exec(String(s)); return m ? (m[1] === 'l' ? 'lift:' : 'run:') + parseInt(m[2], 36) : null; };
async function list(g, mid) {
  const d = await call(await path(g)) || {}, out = [];
  for (const [m, v] of Object.entries(d)) { if (m === mid || !v || typeof v.c !== 'string' || !(v.t > 0)) continue;
    try { const o = await open(g.secret, v.c); const loc = Math.abs(o.la) <= 90 && Math.abs(o.lo) <= 180, f = (Array.isArray(o.f) ? o.f : []).slice(0, 20).map(unkey).filter(Boolean);
      const q = Array.isArray(o.q) && MSG[o.q[0]] && o.q[1] > 0 ? { s: MSG[o.q[0]], at: Math.min(o.q[1] * 1000, Date.now()) } : null;
      if (loc || f.length || q) out.push({ id: m, name: String(o.n || 'Un ami').slice(0, 30), loc, lat: +o.la, lon: +o.lo, acc: +o.a || 0, closed: f, q, at: Math.min(v.t, Date.now()) - Math.max(0, +o.d || 0) * 1000 }); } catch (e) { /* entrée illisible : ignorée */ } }
  return out;
}
const invite = (g, page) => `Groupe Skolli « ${g.name} »\nCopiez tout ce message, puis dans l’app Skolli : Amis > Coller.\n${page}#g=${b64(enc.encode(JSON.stringify([g.url.slice(8), g.secret, g.name])))}`;
function readInvite(txt) {
  const m = /#g=([A-Za-z0-9_-]{20,600})/.exec(txt || ''); if (!m) return null;
  try { const [h, secret, name] = JSON.parse(dec.decode(un64(m[1]))), url = cleanUrl('https://' + h); return url && /^[A-Za-z0-9_-]{22}$/.test(secret) ? { url, secret, name: String(name || 'Groupe').slice(0, 40) } : null; } catch (e) { return null; }
}
const HMs = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const posText = (name, p) => `Position de ${name} à ${HMs(new Date(p.at))} : https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
const meetText = (name, hm, p) => `Rendez-vous : ${name} vers ${hm}. Copiez ce message, puis dans Skolli : Amis > Coller. https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
function readPosText(txt) {            // prénom et heure d'un message envoyé par l'app
  const v = /Rendez-vous : (.{1,60}?) vers (\d\d:\d\d)\./.exec(txt || ''); if (v) return { name: `RDV ${v[2]}, ${v[1].trim()}`.slice(0, 60), at: Date.now(), rdv: true };
  const m = /Position de (.{1,30}?) à (\d\d):(\d\d) :/.exec(txt || ''); if (!m) return null;
  const d = new Date(); d.setHours(+m[2], +m[3], 0, 0); if (d > Date.now() + 120000) d.setDate(d.getDate() - 1);
  return { name: m[1].trim(), at: Math.min(+d, Date.now()) };
}
const RULES = JSON.stringify({ rules: { g: { $g: { '.read': '$g.length == 43', $m: { '.write': '$g.length == 43 && $m.length <= 24', '.validate': "newData.hasChildren(['c', 't'])", c: { '.validate': 'newData.isString() && newData.val().length < 600' }, t: { '.validate': 'newData.val() == now' }, $other: { '.validate': false } } } } } }, null, 1);
/* horaires : #h=domaine~défaut~heure.id.id~heure.id… (identifiants OSM en base 36) */
const T4 = /^([01]\d|2[0-3])[0-5]\d$/;
function hoursText(area, name, def, closes, page) {
  const by = new Map(); for (const [id, t] of closes) { const k = t.replace(':', ''); if (T4.test(k)) { if (!by.has(k)) by.set(k, []); by.get(k).push(Number(id).toString(36)); } }
  return `Horaires de fermeture Skolli, ${name}\nCopiez tout ce message, puis dans l’app Skolli : Amis > Coller.\n${page}#h=${[area, def.replace(':', ''), ...[...by].sort().map(([k, ids]) => k + '.' + ids.join('.'))].join('~')}`;
}
function readHours(txt) {
  const m = /#h=([A-Za-z0-9_.~-]{4,40000})/.exec(txt || ''); if (!m) return null; const [area, def, ...g] = m[1].split('~'), f = t => t.slice(0, 2) + ':' + t.slice(2);
  if (!/^[A-Za-z0-9_.-]{1,40}$/.test(area) || !T4.test(def)) return null; const closes = [];
  for (const q of g) { const [t, ...ids] = q.split('.'); if (!T4.test(t)) return null; for (const i of ids) { const n = /^[0-9a-z]{1,10}$/.test(i) ? parseInt(i, 36) : 0; if (n > 0) closes.push([n, f(t)]); } }
  return { area, def: f(def), closes };
}
root.Share = { MSG, key, meetText, hoursText, readHours, cleanUrl, rnd, send, remove, list, invite, readInvite, posText, readPosText, RULES, seal, open };
if (typeof module !== 'undefined') module.exports = root.Share;
})(typeof window !== 'undefined' ? window : globalThis);
