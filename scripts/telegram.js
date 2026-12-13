// Hulk Telegram-bot: dagplanning om ±20:30, weekvraag op zondag om ±18:30, en verwerkt je berichten.
// Draait elke 15 minuten via GitHub Actions. Bewaart de weekplanning in een vastgezet bericht in je Telegram-chat.
const H = require('../planner.js');
const TOKEN = process.env.TELEGRAM_BOT_TOKEN, CHAT = String(process.env.TELEGRAM_CHAT_ID || '').replace(/[^0-9-]/g, ''), MODE = process.env.MODE || 'auto';
if (!TOKEN) { console.log('Geen TELEGRAM_BOT_TOKEN ingesteld, niets te doen.'); process.exit(0); }
const PROF = { ...H.DEF };
const api = async (m, body) => { const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); const j = await r.json(); if (!j.ok) throw new Error(m + ' mislukt: ' + (j.description || r.status)); return j.result; };
const send = (text, chat = CHAT) => api('sendMessage', { chat_id: chat, text, disable_web_page_preview: true });

// Datum en uur in Brussel; datums als UTC-middernacht zodat rekenen eenvoudig blijft.
function brussels(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: new Date(Date.UTC(+p.year, +p.month - 1, +p.day)), min: +p.hour * 60 + +p.minute };
}
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const iso = d => d.toISOString().slice(0, 10);
const dow = d => (d.getUTCDay() + 6) % 7; // 0 = maandag
const monday = d => addDays(d, -dow(d));
const nice = d => d.getUTCDate() + ' ' + H.MON[d.getUTCMonth()];

// ---- Opslag in het vastgezette bericht ----
async function loadState() {
  const chat = await api('getChat', { chat_id: CHAT });
  const pm = chat.pinned_message, st = { weeks: {}, sent: {}, msgId: null };
  if (pm && pm.text && pm.text.startsWith('Hulk planning')) {
    st.msgId = pm.message_id;
    for (const m of pm.text.matchAll(/\((\d{4}-\d\d-\d\d)\): ([BGAHO* ]+)/g)) st.weeks[m[1]] = m[2].trim();
    const s = pm.text.match(/Laatst verstuurd: dag (\S+), week (\S+)/); if (s) st.sent = { day: s[1], week: s[2] };
  }
  return st;
}
async function saveState(st, today) {
  const keep = Object.keys(st.weeks).filter(k => k >= iso(monday(addDays(today, -7)))).sort().slice(-3);
  const text = ['Hulk planning', ...keep.map(k => `Week van ${nice(new Date(k + 'T00:00:00Z'))} (${k}): ${st.weeks[k]}`), `Laatst verstuurd: dag ${st.sent.day || '-'}, week ${st.sent.week || '-'}`].join('\n');
  if (st.msgId) { try { await api('editMessageText', { chat_id: CHAT, message_id: st.msgId, text }); return; } catch (e) { if (/not modified/.test(e.message)) return; } }
  const m = await send(text); st.msgId = m.message_id;
  await api('pinChatMessage', { chat_id: CHAT, message_id: m.message_id, disable_notification: true });
}

// ---- Letters <-> week ----
function parseLetters(s) {
  const out = []; for (const ch of s.toUpperCase().replace(/[^BGAHO*]/g, '')) { if (ch === '*') { if (out.length) out[out.length - 1].gf = true } else out.push({ c: ch, gf: false }); }
  if (!out.length || out.length > 7) return null; while (out.length < 7) out.push({ c: 'O', gf: false }); return out;
}
const toLetters = days => days.map(d => d.c + (d.gf ? '*' : '')).join(' ');
function planFor(st, date) {
  const k = iso(monday(date)), letters = st.weeks[k]; if (!letters) return null;
  const week = H.norm({ days: parseLetters(letters) }), P = H.HulkPlanner({ prof: PROF, week }), pl = P.plan();
  // Wake-up of de maandag erna, voor het licht-uit-uur op zondag
  const nxt = st.weeks[iso(addDays(monday(date), 7))]; let nextWake = null;
  if (nxt) { const nb = H.HulkPlanner({ prof: PROF, week: H.norm({ days: parseLetters(nxt) }) }).base(H.norm({ days: parseLetters(nxt) }).days[0]); nextWake = nb && nb.wake; }
  return { P, pl, i: dow(date), nextWake };
}
function lightsOut(f) { const { pl, i, nextWake } = f; const nx = pl[i + 1] && pl[i + 1].x; const w = nx ? nx.wake : (i === 6 && nextWake != null ? nextWake : H.T(7)); return w + 1440 - PROF.sleep * 60 - 15; }

// ---- Berichten ----
function dayMsg(st, date, label) {
  const f = planFor(st, date), head = `${label}, ${H.DAYL[dow(date)].toLowerCase()} ${nice(date)}`;
  if (!f) return `${head}: nog geen planning. Stuur je week als letters, bv. B* G H B A O O.`;
  const p = f.pl[f.i]; if (!p.x) return `${head}: nog niet ingevuld.`;
  const { x, a } = p, fd = f.P.food(p), L = [`${head} · ${H.CITY[x.c]}`];
  L.push(`${H.fmt(x.wake)} op` + (x.work && !x.home ? ` · ${H.fmt(x.work[0])} vertrek` : ''));
  L.push(`${H.fmt(a.at)} ${a.kind === 'gym' ? (a.where + ': ') : ''}${a.name}, ${a.min} min` + (a.jims ? ` · €${PROF.jimsPrice}` : ''));
  if (a.homeAt) L.push(`${H.fmt(a.homeAt)} thuis`);
  if (x.gf) L.push(`${H.fmt(x.gfFrom)} bij je vriendin in ${PROF.gf}`);
  L.push(`Eten: ${fd.kcal.toLocaleString('nl-BE')} kcal, ${fd.P} g eiwit` + ('BGA'.includes(x.c) ? ', lunch in de cafetaria' : ''));
  L.push(`${H.fmt(lightsOut(f))} licht uit`);
  const pack = []; const away = !'HO'.includes(x.c);
  if (a.kind === 'gym' && away) pack.push(a.jims ? 'gymzak voor Jims' : 'gymzak'); if (a.kind === 'run' && away) pack.push('loopschoenen'); if (a.kind === 'swim') pack.push('zwemzak'); if (x.gf) pack.push('overnachtingstas');
  if (pack.length) L.push('Meenemen: ' + pack.join(', '));
  return L.join('\n');
}
function weekMsg(st, mon) {
  const f = planFor(st, mon); if (!f) return null;
  const L = [`Week van ${nice(mon)}`];
  f.pl.forEach((p, i) => L.push(p.x ? `${H.DAYL[i]} · ${H.CITY[p.x.c]}${p.x.gf ? ' ♥' : ''}: ${p.a.jims ? 'Jims, ' : ''}${p.a.name}` : `${H.DAYL[i]}: nog niet ingevuld`));
  const j = f.pl.filter(p => p.a && p.a.jims).length, gf = f.pl.filter(p => p.x && p.x.gf).map(p => H.DAYL[p.i].toLowerCase());
  L.push(`Jims: ${j} ${j === 1 ? 'beurt' : 'beurten'}, €${j * PROF.jimsPrice}`);
  L.push(gf.length ? `Vriendin: ${gf.join(' en ')}` : 'Nog geen avond bij je vriendin gepland');
  return L.join('\n');
}
const HELP = 'Stuur je week als 7 letters: B Brussel, G Gent, A Antwerpen, H thuis, O vrij, * avond bij je vriendin. Bv. B* G H B A O O.\nOp zondag geldt dat voor volgende week, andere dagen voor deze week. Begin met "volgende week" of "deze week" om dat te kiezen.\n/morgen · /vandaag · /week';

async function inbox(st, now) {
  const ups = await api('getUpdates', { timeout: 0, allowed_updates: ['message'] }); let changed = false;
  for (const u of ups) {
    const m = u.message; if (!m || !m.text) continue; const from = String(m.chat.id), t = m.text.trim();
    if (!CHAT) { await send(`Je chat-id is ${from}. Zet dit als TELEGRAM_CHAT_ID in GitHub.`, from); continue; }
    if (from !== CHAT) continue;
    const low = t.toLowerCase();
    if (low.startsWith('/morgen')) await send(dayMsg(st, addDays(now.date, 1), 'Morgen'));
    else if (low.startsWith('/vandaag')) await send(dayMsg(st, now.date, 'Vandaag'));
    else if (low.startsWith('/week')) { const mon = dow(now.date) === 6 ? addDays(monday(now.date), 7) : monday(now.date); await send(weekMsg(st, mon) || 'Nog geen planning voor die week. ' + HELP); }
    else {
      const next = /volgende/.test(low) ? true : /deze/.test(low) ? false : dow(now.date) === 6;
      const days = parseLetters(t.replace(/volgende week|deze week|:/gi, ''));
      if (!days || /[^bgaho*\s:]/i.test(t.replace(/volgende week|deze week/gi, ''))) { await send(HELP); continue; }
      const mon = next ? addDays(monday(now.date), 7) : monday(now.date);
      st.weeks[iso(mon)] = toLetters(days); changed = true;
      if (next && dow(now.date) === 6) st.sent.week = iso(now.date);
      await send('Opgeslagen.\n\n' + weekMsg(st, mon));
    }
  }
  if (ups.length) await api('getUpdates', { offset: ups[ups.length - 1].update_id + 1, timeout: 0 });
  return changed;
}

(async () => {
  const now = brussels();
  if (!CHAT) { await inbox({ weeks: {}, sent: {} }, now); console.log('Chat-id nog niet ingesteld.'); return; }
  const st = await loadState(); let changed = await inbox(st, now);
  const today = iso(now.date), sunday = dow(now.date) === 6;
  const wantDay = MODE === 'dag' || (MODE === 'auto' && now.min >= H.T(20, 30) && st.sent.day !== today);
  const wantWeek = MODE === 'week' || (MODE === 'auto' && sunday && now.min >= H.T(18, 30) && st.sent.week !== today);
  if (wantWeek) {
    const mon = addDays(monday(now.date), 7), wm = weekMsg(st, mon);
    await send(wm ? wm + '\n\nKlopt dit nog? Stuur nieuwe letters als er iets verandert.' : `Hoe ziet je week van ${nice(mon)} eruit? Stuur 7 letters, bv. B* G H B A O O (B Brussel, G Gent, A Antwerpen, H thuis, O vrij, * avond bij je vriendin).`);
    st.sent.week = today; changed = true;
  }
  if (wantDay) { const f0 = planFor(st, now.date), lo = f0 && f0.pl[f0.i].x ? lightsOut(f0) : null; await send((lo != null ? `Vanavond licht uit om ${H.fmt(lo)}.\n\n` : '') + dayMsg(st, addDays(now.date, 1), 'Morgen')); st.sent.day = today; changed = true; }
  if (changed) await saveState(st, now.date);
  console.log('Klaar.');
})().catch(e => { console.error(String(e.message).replace(TOKEN, '***')); process.exit(1); });
