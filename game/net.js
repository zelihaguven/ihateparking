/* Racing against other people without a server of our own. Everybody in a room tells the others where their car is,
 * through two public MQTT brokers (both at once: if one is down, the other still works). Only seat numbers and car
 * positions are sent. Anybody can write to a public broker, so everything that comes in is checked. */
const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'], BASE = 'ihateparking/r1/', text = new TextEncoder(), plain = new TextDecoder();
const { max, min, random, floor } = Math, now = () => performance.now(), LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const nameOf = s => typeof s === 'string' ? [...s.normalize('NFC').replace(/[^\p{L}\p{N} '.-]/gu, '').replace(/ +/g, ' ').trimStart()].slice(0, 12).join('') : ''; // a name from another player is checked like everything else
export const code = (n = 6) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => LETTERS[b % LETTERS.length]).join(''), me = code(10), ME = me, roadOf = c => LETTERS.indexOf(c.at(-1)) % 5, clean = s => [...s.toUpperCase()].filter(c => LETTERS.includes(c)).join('').slice(0, 4), OK = /^[A-Z2-9]{4,10}$/;

/* ---------- as much of MQTT 3.1.1 as we need: connect, subscribe, publish without receipt ---------- */
const field = s => { const b = typeof s === 'string' ? text.encode(s) : s; return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, body) { const size = []; let n = body.length; do { size.push(n % 128 | (n > 127 ? 128 : 0)); n = floor(n / 128); } while (n); return new Uint8Array([type, ...size, ...body]); }
function broker(url, heard, opened) {
  let ws, alive = false, beat, wait, over = false, tries = 0, left; const topics = new Set(), send = p => { if (alive) ws.send(p); }, sub = t => send(packet(0x82, [0, 1, ...field(t), 0]));
  const drop = () => { alive = false; clearInterval(beat); clearTimeout(wait); if (ws) { ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null; ws.close(); ws = null; } };
  const lost = () => { drop(); if (!over) wait = setTimeout(() => { if (hears) open(); }, min(30000, 1000 * 2 ** tries++)); }; // only while we are in a room
  function open() {
    drop(); left = new Uint8Array(0); try { ws = new WebSocket(url, 'mqtt'); } catch { return; } ws.binaryType = 'arraybuffer'; ws.onclose = ws.onerror = lost;
    ws.onopen = () => { ws.send(packet(0x10, [...field('MQTT'), 4, 2, 0, 40, ...field('ihp' + ME)])); beat = setInterval(() => send(new Uint8Array([0xc0, 0])), 25000); };
    ws.onmessage = e => { // packets may come cut in pieces or several at once
      const b = new Uint8Array(left.length + e.data.byteLength); b.set(left); b.set(new Uint8Array(e.data), left.length); let at = 0;
      for (;;) {
        let n = 0, k = at + 1, shift = 1; while (k < b.length && b[k] & 128) { n += (b[k++] & 127) * shift; shift *= 128; } if (k >= b.length) break; n += b[k++] * shift; if (n > 20000) return lost(); if (k + n > b.length) break;
        if (b[at] >> 4 === 2 && b[k + 1] === 0) { alive = true; tries = 0; topics.forEach(sub); opened(); } else if (b[at] >> 4 === 3) { const t = b[k] << 8 | b[k + 1]; heard(plain.decode(b.subarray(k + 2, k + 2 + t)), plain.decode(b.subarray(k + 2 + t, k + n))); }
        at = k + n;
      }
      left = b.slice(at);
    };
  }
  open(); return { open, join: t => { topics.add(t); sub(t); }, leave: t => { topics.delete(t); send(packet(0xa2, [0, 1, ...field(t)])); }, say: (t, m) => send(packet(0x30, [...field(t), ...text.encode(m)])), close: () => { over = true; drop(); }, get alive() { return alive; } };
}
// a phone cuts the connection while you are in another app, often without telling the page
let away = 0; document.addEventListener('visibilitychange', () => { if (document.hidden) away = now(); else if (hears) lines?.forEach(l => { if (!l.alive || now() - away > 3000) l.open(); }); });
let lines = null, ready, hears = null, count = 0; const last = new Map();
export function connect(urls = globalThis.BROKERS ?? BROKERS) { // true when at least one broker answers in time
  if (lines?.some(l => l.alive)) return Promise.resolve(true); lines?.forEach(l => l.close()); last.clear();
  return ready = new Promise(done => { const heard = (topic, m) => { let o; try { o = JSON.parse(m); } catch { return; } if (!o || typeof o !== 'object' || o.i === ME || !OK.test(o.i) || !(o.q > (last.get(o.i) ?? -1))) return; if (last.size > 200) last.clear(); last.set(o.i, o.q); hears?.(topic.slice(BASE.length), o); }; lines = urls.map(u => broker(u, heard, () => done(true))).filter(Boolean); setTimeout(() => done(false), 3000); });
}
const say = (topic, o) => { const m = JSON.stringify({ i: ME, q: ++count, ...o }); lines?.forEach(l => l.say(BASE + topic, m)); }, join = t => lines?.forEach(l => l.join(BASE + t)), leave = t => lines?.forEach(l => l.leave(BASE + t));

// the code for a friend's room: four letters, the last one also says which road
export function invitation(road) { let c; do c = code(4); while (roadOf(c) !== road); return c; }

/* ---------- a room: who is here, when it starts ----------
 * The one with the lowest name keeps the clock; if it goes, the next one goes on with the same clock.
 * room = null: any race that is about to start on this road, or a new one. Otherwise a friend's room, which waits for somebody. */
export function enter({ road, room, wait, seats, name = () => '', changed, state }) {
  const open = !room, lobby = `open${road}`, people = new Map(), names = new Map(); let here = room ?? null, startAt = null, final = null, closed = false, full = false, again = null, born = now(), offers = [], sent = 0;
  const left = () => startAt === null ? null : max(0, startAt - now()), host = () => [...people.keys(), ME].sort()[0] === ME, list = () => final ?? [ME, ...people.keys()].sort().slice(0, seats);
  const move = to => { if (here) { say(here, { k: 'bye' }); leave(here); } people.clear(); here = to; born = now(); join(here); };
  hears = (topic, o) => {
    if (closed) return;
    if (topic === lobby && o.k === 'offer' && OK.test(o.r) && o.left > 2500 && o.left < 60000) { if (!here) offers.push(o); else if (open && !people.size && o.r < here && !final) { startAt = null; move(o.r); } return; }
    if (topic !== here) return;
    if (o.k === 'bye') { people.delete(o.i); changed(); return; }
    if (o.k === 'here' && o.left === null && final && !open && left() === 0) again = o.i; // this race is over and a friend is already in the next one
    if (o.k === 'here' && !final) {
      const fresh = !people.has(o.i); if (fresh && people.size >= 12) return; people.set(o.i, now()); if (!open) names.set(o.i, nameOf(o.n)); const lowest = [...people.keys(), ME].sort()[0], given = typeof o.left === 'number' && o.left >= 0 && o.left < 60000 ? o.left : null;
      if (given !== null && (startAt === null || lowest === o.i)) startAt = now() + given; if (lowest === o.i && given !== null && given < 900 && Array.isArray(o.seats) && o.seats.every(x => OK.test(x))) final = o.seats.slice(0, seats); if (fresh) changed();
    }
    if (o.k === 's') state(o);
  };
  if (open) { join(lobby); setTimeout(() => { if (closed || here) return; const best = offers.sort((a, b) => b.n - a.n)[0]; if (best) move(best.r); else { startAt = now() + wait * 1000; move(code()); } }, 900); } else join(here);
  let tick = 0; const clock = setInterval(() => {
    if (closed || !here || final && left() === 0 || !open && startAt === null && document.hidden) return; // sending the link in another app: no start without me
    for (const [i, t] of people) if (now() - t > 2500) { people.delete(i); changed(); }
    if (!list().includes(ME)) { full = !open; final = null; startAt = now() + wait * 1000; move(code()); } // one too many: a race of my own, which others can join
    if (startAt === null && people.size && now() - born > 900 && host()) startAt = now() + wait * 1000; // a friend is here
    if (startAt === null && open && now() - born > 2500) startAt = now() + 3000; // the race we wanted to join is gone
    if (host() && left() !== null && left() < 900) final ??= list(); if (!open && startAt === null && !people.size && tick++ % 4) return; say(here, { k: 'here', left: left(), seats: final ?? undefined, n: open ? undefined : name() || undefined }); // strangers do not get my name
    if (open && host() && people.size + 1 < seats && left() > 2500 && now() - sent > 400) { sent = now(); say(lobby, { k: 'offer', r: here, left: left(), n: people.size + 1 }); }
  }, 250);
  return { left, list, get room() { return here; }, get full() { return full; }, get again() { return again; }, name: i => names.get(i) ?? '', hurry: () => { startAt = now() + 3200; }, tell: o => { if (!closed && here) say(here, { k: 's', ...o }); }, quit: () => { if (closed) return; if (here) { say(here, { k: 'bye' }); leave(here); } if (open) leave(lobby); closed = true; clearInterval(clock); hears = null; } };
}
