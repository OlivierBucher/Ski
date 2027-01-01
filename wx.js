/* Skolli – météo : lecture d'Open-Meteo (sans clé), symboles et textes. Aucun calcul de position ici. */
(function (root) {
'use strict';
const CL = 'M16 37a9 9 0 0 1-1-17.9A12.5 12.5 0 0 1 39 16.5 10.3 10.3 0 0 1 38 37z';
const cloud = (f, t) => `<path d="${CL}" fill="${f}" stroke="#14213d" stroke-width="2.4" stroke-linejoin="round" ${t ? `transform="${t}"` : ''}/>`;
const sun = (x, y, r) => [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a), q = v => v.toFixed(1); return `<path d="M${q(x + c * (r + 4))} ${q(y + s * (r + 4))}L${q(x + c * (r + 8.5))} ${q(y + s * (r + 8.5))}" stroke="#f0a400" stroke-width="3" stroke-linecap="round"/>`; }).join('') + `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffcb05" stroke="#f0a400" stroke-width="2"/>`;
const flake = (x, y) => `<g stroke="#1766c9" stroke-width="2.2" stroke-linecap="round"><path d="M${x - 3.6} ${y}h7.2M${x - 1.8} ${y - 3.1}l3.6 6.2M${x + 1.8} ${y - 3.1}l-3.6 6.2"/></g>`;
const drop = (x, y) => `<path d="M${x + 1.5} ${y - 4}l-3 8" stroke="#1766c9" stroke-width="3" stroke-linecap="round"/>`;
const ICON = {
  sun: sun(24, 24, 10), part: sun(17, 16, 7.5) + cloud('#fff', 'translate(5 6.5) scale(.92)'), cloud: cloud('#dfe3ea'),
  snow: cloud('#eef1f6', 'translate(0 -7)') + flake(15, 38) + flake(25, 42) + flake(35, 38), rain: cloud('#dfe3ea', 'translate(0 -7)') + drop(15, 39) + drop(25, 42) + drop(35, 39),
  fog: cloud('#dfe3ea', 'translate(3 -8) scale(.9)') + '<path d="M8 33h32M12 39h26M8 45h22" stroke="#7b8496" stroke-width="3" stroke-linecap="round"/>',
  storm: cloud('#c9cfda', 'translate(0 -7)') + '<path d="M26 30l-7 9h7l-3 8 9-11h-7l4-6z" fill="#ffcb05" stroke="#f0a400" stroke-width="1.5" stroke-linejoin="round"/>',
  wind: '<path d="M6 18h22a6 6 0 1 0-6-6M6 26h31a6 6 0 1 1-6 6M6 34h15a5 5 0 1 1-5 5" fill="none" stroke="#14213d" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>'
};
const NAME = { sun: 'Soleil', part: 'Éclaircies', cloud: 'Couvert', snow: 'Neige', rain: 'Pluie', fog: 'Brouillard', storm: 'Orage', wind: 'Vent' };
const icon = (n, s) => `<svg viewBox="0 0 48 48" width="${s}" height="${s}" role="img" aria-label="${NAME[n]}">${ICON[n]}</svg>`;
/* code WMO → symbole ; la température à l'altitude du point tranche entre pluie et neige */
function kind(c, t) {
  if (c >= 95) return 'storm'; if (c === 56 || c === 57 || c === 66 || c === 67) return 'rain';
  if (c >= 51 && c <= 86) { const snow = c >= 71 && c <= 77 || c >= 85; return snow ? (t > 2.5 ? 'rain' : 'snow') : (t < 0 ? 'snow' : 'rain'); }
  if (c === 45 || c === 48) return 'fog'; return c <= 1 ? 'sun' : c === 2 ? 'part' : 'cloud';
}
const url = pts => { const j = f => pts.map(f).join(','); return `https://api.open-meteo.com/v1/forecast?latitude=${j(p => p.lat.toFixed(3))}&longitude=${j(p => p.lon.toFixed(3))}&elevation=${j(p => Math.round(p.z))}&hourly=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,snowfall&timeformat=unixtime&forecast_days=3`; };
async function load(pts) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 15000);
  try {
    const r = await fetch(url(pts), { signal: ac.signal, cache: 'no-store' }); if (!r.ok) throw new Error('réponse ' + r.status);
    let d = await r.json(); if (!Array.isArray(d)) d = [d]; if (d.length !== pts.length) throw new Error('réponse incomplète');
    const n = v => v == null || !isFinite(v) ? null : +v;
    return d.map((x, i) => { const h = x.hourly, N = h.time.length; if (!N || n(h.time[0]) < 1e9) throw new Error('réponse illisible');
      return { name: pts[i].name, z: Math.round(pts[i].z), t0: +h.time[0], h: h.time.map((_, k) => [n(h.temperature_2m[k]), n(h.apparent_temperature && h.apparent_temperature[k]), n(h.weather_code[k]), n(h.wind_speed_10m[k]), n(h.wind_gusts_10m && h.wind_gusts_10m[k]), n(h.snowfall && h.snowfall[k])]) }; });
  } finally { clearTimeout(t); }
}
/* heure pile (ms) → relevé, ou null */
function at(p, ms) { const a = p.h[Math.round((ms / 1000 - p.t0) / 3600)]; if (!a || a[0] == null || a[2] == null) return null; return { t: Math.round(a[0]), feel: a[1] == null ? null : Math.round(a[1]), k: kind(a[2], a[0]), wind: a[3] == null ? null : Math.round(a[3]), gust: a[4] == null ? null : Math.round(a[4]), snow: a[5] || 0 }; }
const deg = t => (t < 0 ? '−' : '') + Math.abs(t) + '°';
root.Wx = { icon, kind, url, load, at, deg, NAME };
if (typeof module !== 'undefined') module.exports = root.Wx;
})(typeof window !== 'undefined' ? window : globalThis);
