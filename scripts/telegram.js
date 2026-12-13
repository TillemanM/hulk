// Hulk Telegram-bot: dagplanning om ±20:30, weekvraag op zondag om ±18:30, en verwerkt je berichten.
// Draait elke 5 minuten via GitHub Actions. Bewaart de weekplanning in een vastgezet bericht in je Telegram-chat.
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
    for (const m of pm.text.matchAll(/\((\d{4}-\d\d-\d\d)\): ([BGAHO?*x ]+)/g)) st.weeks[m[1]] = m[2].trim();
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
// Per dag: letter, * = avond bij vriendin, x = gym overgeslagen, ? = nog niet ingevuld
function parseLetters(s, keepCase) {
  const out = []; for (const ch of (keepCase ? s : s.toUpperCase()).replace(/[^BGAHO?*x]/gi, '')) { if (ch === '*') { if (out.length) out[out.length - 1].gf = true } else if (ch === 'x' || ch === 'X') { if (out.length) out[out.length - 1].st = 'skip' } else out.push({ c: ch.toUpperCase(), gf: false, st: '' }); }
  if (!out.length || out.length > 7) return null; while (out.length < 7) out.push({ c: 'O', gf: false, st: '' }); return out;
}
const toLetters = days => days.map(d => d.c + (d.gf ? '*' : '') + (d.st === 'skip' ? 'x' : '')).join(' ');
const weekDays = (st, mon) => parseLetters(st.weeks[iso(mon)] || '? ? ? ? ? ? ?', true);
function planFor(st, date) {
  const k = iso(monday(date)), letters = st.weeks[k]; if (!letters) return null;
  const week = H.norm({ days: parseLetters(letters, true) }), P = H.HulkPlanner({ prof: PROF, week }), pl = P.plan();
  // Wake-up of de maandag erna, voor het licht-uit-uur op zondag
  const nxt = st.weeks[iso(addDays(monday(date), 7))]; let nextWake = null;
  if (nxt) { const nw = H.norm({ days: parseLetters(nxt, true) }), nb = H.HulkPlanner({ prof: PROF, week: nw }).base(nw.days[0]); nextWake = nb && nb.wake; }
  return { P, pl, i: dow(date), nextWake };
}
function lightsOut(f) { const { pl, i, nextWake } = f; const nx = pl[i + 1] && pl[i + 1].x; const w = nx ? nx.wake : (i === 6 && nextWake != null ? nextWake : H.T(7)); return w + 1440 - PROF.sleep * 60 - 15; }

// ---- Berichten ----
function dayMsg(st, date, label) {
  const f = planFor(st, date), head = H.DAYL.includes(label) ? `${label} ${nice(date)}` : `${label}, ${H.DAYL[dow(date)].toLowerCase()} ${nice(date)}`;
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
  if (a.kind === 'gym' && away) pack.push('gymzak voor Jims'); if (a.kind === 'run' && away) pack.push('loopschoenen'); if (a.kind === 'swim') pack.push('zwemzak'); if (x.gf) pack.push('overnachtingstas');
  if (pack.length) L.push('Meenemen: ' + pack.join(', '));
  return L.join('\n');
}
function weekMsg(st, mon) {
  const f = planFor(st, mon); if (!f) return null;
  const L = [`Week van ${nice(mon)}`];
  f.pl.forEach((p, i) => L.push(p.x ? `${H.DAYL[i]} · ${H.CITY[p.x.c]}${p.x.gf ? ' ♥' : ''}: ${p.a.name}` : `${H.DAYL[i]}: nog niet ingevuld`));
  const j = f.pl.filter(p => p.a && p.a.jims).length, gf = f.pl.filter(p => p.x && p.x.gf).map(p => H.DAYL[p.i].toLowerCase());
  L.push(`Jims: ${j} ${j === 1 ? 'beurt' : 'beurten'}, €${j * PROF.jimsPrice} (ongeveer €${Math.round(j * PROF.jimsPrice * 52 / 12)} per maand)`);
  L.push(gf.length ? `Vriendin: ${gf.join(' en ')}` : 'Nog geen avond bij je vriendin gepland');
  return L.join('\n');
}
function trainMsg(st, date, label) {
  const f = planFor(st, date); if (!f || !f.pl[f.i].x) return `${label}: nog geen planning.`;
  const a = f.pl[f.i].a, L = [`${H.DAYL.includes(label) ? label + ' ' + nice(date) : label + ', ' + H.DAYL[dow(date)].toLowerCase() + ' ' + nice(date)}: ${a.name}, ${H.fmt(a.at)}, ${a.min} min` + (a.jims ? ` (${a.where}, €${PROF.jimsPrice})` : '')];
  if (a.kind === 'gym') { L.push(H.WARM); a.s.ex.slice(0, a.light ? 4 : 9).forEach(e => L.push(`- ${e[0]}: ${a.light ? Math.min(3, e[1]) : e[1]} x ${e[2]}, rust ${e[3]}`)); L.push(H.PROG); }
  else (H.NOTE[a.long ? 'long' : a.kind] || []).forEach(n => L.push('- ' + n));
  return L.join('\n');
}
function foodMsg(st, date, label) {
  const f = planFor(st, date); if (!f || !f.pl[f.i].x) return `${label}: nog geen planning.`;
  const fd = f.P.food(f.pl[f.i]);
  return [`Eten ${label.toLowerCase()}: ${fd.kcal.toLocaleString('nl-BE')} kcal, ${fd.P} g eiwit, ${fd.C} g koolhydraten, ${fd.F} g vet`, ...fd.meals.map(m => `${H.fmt(m.t)} ${m.n}: ${m.s}`)].join('\n');
}
// ---- Gewone taal: dagen, plaatsen, vriendin, gym overslaan ----
const DAYWORDS = [['overmorgen', n => addDays(n, 2)], ['vandaag', n => n], ['vanavond', n => n], ['morgen', n => addDays(n, 1)]];
const WD = [['maandag', 'ma'], ['dinsdag', 'di'], ['woensdag', 'wo'], ['donderdag', 'do'], ['vrijdag', 'vr'], ['zaterdag', 'za'], ['zondag', 'zo']];
function findDate(t, now) {
  for (const [w, fn] of DAYWORDS) if (new RegExp('\\b' + w + '\\b').test(t)) return fn(now.date);
  for (let i = 0; i < 7; i++) if (new RegExp('\\b(' + WD[i][0] + '|' + WD[i][1] + ')\\b').test(t)) { let d = addDays(monday(now.date), i); if (d < now.date) d = addDays(d, 7); if (/volgende week/.test(t) && d < addDays(monday(now.date), 7)) d = addDays(d, 7); return d; }
  return null;
}
const PLACES = [[/\bbrussel/, 'B'], [/\bgent\b/, 'G'], [/\bantwerpen/, 'A'], [/\b(thuis|thuiswerk|home)\b/, 'H'], [/\b(vrij|verlof|vakantie|ziek)\b/, 'O']];
function parseEdits(text, now) {
  const edits = [];
  for (const part of text.toLowerCase().split(/[,;\n]|\ben\b/)) {
    const t = part.trim(); if (!t) continue; const date = findDate(t, now); if (!date) continue;
    const e = { date }; let any = false;
    if (/(geen|niet).{0,12}(vriendin|lief)/.test(t)) { e.gf = false; any = true } else if (/vriendin|\blief\b/.test(t)) { e.gf = true; any = true }
    if (/(geen|zonder|skip|overslaan|sla .* over).{0,15}(gym|training|sport|jims)|(gym|training|jims).{0,10}(overslaan|skip|valt weg)/.test(t)) { e.skip = true; any = true }
    else if (/toch.{0,10}(gym|trainen|training|jims)/.test(t)) { e.skip = false; any = true }
    for (const [re, c] of PLACES) if (re.test(t.replace(/(vriendin|lief).{0,15}gent/, ''))) { e.c = c; any = true; break; }
    if (any) edits.push(e);
  }
  return edits;
}
function applyEdits(st, edits) {
  const done = [];
  for (const e of edits) {
    const mon = monday(e.date), days = weekDays(st, mon), d = days[dow(e.date)];
    if (e.c) d.c = e.c; if (e.gf != null) d.gf = e.gf; if (e.skip != null) d.st = e.skip ? 'skip' : '';
    if (d.c === '?' && (e.gf || e.skip != null)) { done.push(`${H.DAYL[dow(e.date)]}: zeg eerst waar je die dag werkt.`); continue; }
    st.weeks[iso(mon)] = toLetters(days);
    done.push(e.date);
  }
  return done;
}
// ---- Vrije vragen via Claude (alleen als ANTHROPIC_API_KEY is ingesteld) ----
async function askClaude(st, now, text) {
  const KEY = process.env.ANTHROPIC_API_KEY; if (!KEY) return null;
  const ctx = [0, 1, 2, 3, 4, 5, 6, 7].map(n => dayMsg(st, addDays(now.date, n), n === 0 ? 'Vandaag' : n === 1 ? 'Morgen' : 'Over ' + n + ' dagen')).join('\n\n');
  const sys = `Je bent de persoonlijke sportcoach en planner van Michiel (Project Hulk). Antwoord in het Nederlands, kort (max 8 regels), concreet, zonder afkortingen. Doel: atleet worden (fitness, fietsen/Zwift, lopen, zwemmen alleen op thuisdagen), lean bulk, 60 kg, 179 cm. Eet klein ontbijt (op Brusseldagen worstenbroodje), lunch in de cafetaria, maakt 's ochtends en 's middags niets zelf, geen skyr of yoghurt 's ochtends. Hij traint altijd bij Jims (€${PROF.jimsPrice} per beurt), op Gentdagen bij Jims Gent. Zijn vriendin woont in ${PROF.gf}. Vandaag is ${H.DAYL[dow(now.date)].toLowerCase()} ${iso(now.date)}, ${H.fmt(now.min)}.\n\nZijn planning:\n${ctx}\n\nWil hij zijn planning aanpassen, zet dan op de laatste regel exact: EDITS: [{"date":"YYYY-MM-DD","c":"B|G|A|H|O","gf":true|false,"skip":true|false}] met alleen de velden die veranderen (c: B Brussel, G Gent, A Antwerpen, H thuis, O vrij; gf: avond bij vriendin; skip: gym overslaan). Anders geen EDITS-regel.`;
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5', max_tokens: 700, system: sys, messages: [{ role: 'user', content: text }] }) });
  const j = await r.json(); if (!r.ok) { console.error('Claude-antwoord mislukt: ' + r.status); return null; }
  let out = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n').trim(), edits = [];
  const m = out.match(/EDITS:\s*(\[[\s\S]*\])\s*$/); if (m) { out = out.slice(0, m.index).trim(); try { edits = JSON.parse(m[1]).filter(e => /^\d{4}-\d\d-\d\d$/.test(e.date)).map(e => ({ date: new Date(e.date + 'T00:00:00Z'), c: 'BGAHO'.includes(e.c) && e.c ? e.c : undefined, gf: typeof e.gf === 'boolean' ? e.gf : undefined, skip: typeof e.skip === 'boolean' ? e.skip : undefined })); } catch (e) { } }
  return { reply: out, edits };
}

const HELP = 'Wat ik begrijp:\n- Je week als letters: B* G H B A O O (B Brussel, G Gent, A Antwerpen, H thuis, O vrij, * avond bij je vriendin). Op zondag voor volgende week.\n- Wijzigingen: "vrijdag thuis", "morgen Gent", "zaterdag bij mijn vriendin", "donderdag geen vriendin", "morgen geen gym", "toch gym morgen"\n- Vragen: "wat eet ik morgen", "training morgen", "wanneer gym", "kosten Jims"\n- /morgen · /vandaag · /week';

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
    else if (/^[\sbgaho*:]+$|^(volgende|deze) week/i.test(t) && parseLetters(t.replace(/volgende week|deze week|:/gi, '')) && !/[^bgaho*\s:]/i.test(t.replace(/volgende week|deze week/gi, ''))) {
      const next = /volgende/.test(low) ? true : /deze/.test(low) ? false : dow(now.date) === 6;
      const days = parseLetters(t.replace(/volgende week|deze week|:/gi, ''));
      const mon = next ? addDays(monday(now.date), 7) : monday(now.date);
      st.weeks[iso(mon)] = toLetters(days); changed = true;
      if (next && dow(now.date) === 6) st.sent.week = iso(now.date);
      await send('Opgeslagen.\n\n' + weekMsg(st, mon));
    } else {
      const d = findDate(low, now) || addDays(now.date, now.min >= H.T(18) ? 1 : 0), lab = iso(d) === iso(now.date) ? 'Vandaag' : iso(d) === iso(addDays(now.date, 1)) ? 'Morgen' : H.DAYL[dow(d)];
      const edits = parseEdits(t, now);
      if (edits.length) {
        const res = applyEdits(st, edits); changed = true;
        await send('Aangepast.\n\n' + res.map(r => typeof r === 'string' ? r : dayMsg(st, r, iso(r) === iso(now.date) ? 'Vandaag' : iso(r) === iso(addDays(now.date, 1)) ? 'Morgen' : H.DAYL[dow(r)])).join('\n\n'));
      } else if (/\b(eet|eten|kcal|eiwit|maaltijd|ontbijt|lunch|avondeten)\b/.test(low)) await send(foodMsg(st, d, lab));
      else if (/wanneer.{0,15}(gym|train|sport)/.test(low)) { const L = []; for (let n = 0; n < 8 && L.length < 3; n++) { const dd = addDays(now.date, n), f = planFor(st, dd); if (f && f.pl[f.i].a && f.pl[f.i].a.kind === 'gym') L.push(`${H.DAYL[dow(dd)]} ${nice(dd)} om ${H.fmt(f.pl[f.i].a.at)}: ${f.pl[f.i].a.name}${' (' + f.pl[f.i].a.where + ')'}`); } await send(L.length ? 'Volgende gymsessies:\n' + L.join('\n') : 'Geen gymsessies gepland. Stuur eerst je week.'); }
      else if (/jims|kost|euro|€/.test(low)) { const mon = dow(now.date) === 6 ? addDays(monday(now.date), 7) : monday(now.date), f = planFor(st, mon); const j = f ? f.pl.filter(p => p.a && p.a.jims).length : 0; await send(`Jims deze week: ${j} ${j === 1 ? 'beurt' : 'beurten'}, €${j * PROF.jimsPrice} (€${PROF.jimsPrice} per beurt).`); }
      else if (/\b(training|trainen|workout|gym|oefeningen|sport)\b/.test(low)) await send(trainMsg(st, d, lab));
      else {
        let ai = null; try { ai = await askClaude(st, now, t); } catch (e) { console.error('Claude niet bereikbaar'); }
        if (ai) { let extra = ''; if (ai.edits.length) { const res = applyEdits(st, ai.edits); changed = true; extra = '\n\n' + res.map(r => typeof r === 'string' ? r : dayMsg(st, r, H.DAYL[dow(r)])).join('\n\n'); } await send((ai.reply || 'Oké.') + extra); }
        else await send('Dat begrijp ik niet.\n\n' + HELP);
      }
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
