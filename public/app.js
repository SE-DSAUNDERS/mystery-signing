// Mystery Signing: everything that runs on a phone.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get() { try { return JSON.parse(localStorage.ms || 'null'); } catch { return null; } }, set(v) { try { v ? localStorage.ms = JSON.stringify(v) : localStorage.removeItem('ms'); } catch {} } };
const IDEAS = ['Is he a forward?', 'Is he a defender?', 'Is he English?', 'Is he from Europe?', 'Is he still playing?', 'Has he won the Premier League?', 'Has he played for a London club?', 'Has he played for more than one Premier League club?', 'Is he over 30?', 'Is he left-footed?', 'Has he played at a World Cup?', 'Is he currently at a "big six" club?'];
let me = null, S = null, es = null, picked = null, guessed = null, endsAt = 0, waitTo = 0, ping = 0;

async function api(name, body = {}) {
  let r; try { r = await fetch('/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...me, ...body }) }); }
  catch { throw new Error('Can\u2019t reach the game. Check your connection.'); }
  const j = await r.json().catch(() => ({ error: 'Something went wrong. Try again.' }));
  if (j.error) throw new Error(j.error); return j;
}
const attempt = (errId, fn) => async e => { e?.preventDefault?.(); $(errId).textContent = ''; try { await fn(e); } catch (x) { $(errId).textContent = x.message; } };

/* ---------- start screen ---------- */
let peeked = '';
function enter(session) { me = session; store.set(me); $('home').hidden = true; $('game').hidden = false; connect(); }
function goHome(msg = '') {
  es?.close(); clearInterval(ping); me = S = null; picked = null; $('game').hidden = true; $('home').hidden = false;
  $('joinErr').textContent = msg; { const s = store.get(); $('resume').hidden = !s; if (s) $('resume').textContent = 'Go back to game ' + s.code; } peeked = ''; $('joinStep').hidden = true;
}
$('code').oninput = async () => {
  const c = $('code').value = $('code').value.toUpperCase().replace(/[^A-Z]/g, ''); $('joinErr').textContent = '';
  if (c.length < 4) { $('joinStep').hidden = true; peeked = ''; return; }
  try {
    const { teams } = await api('peek', { code: c }); if ($('code').value !== c) return;
    peeked = c; $('joinStep').hidden = false; $('teamLabel').textContent = teams.length ? 'Or start a new team' : 'Team name';
    $('existing').innerHTML = teams.length ? '<p>Join a team</p>' + teams.map(t => `<button type="button" data-team="${esc(t.id)}">${esc(t.name)}</button>`).join('') : '';
    if (!teams.length) $('teamName').focus();
  } catch (e) { $('joinErr').textContent = e.message; }
};
$('joinForm').onsubmit = attempt('joinErr', async () => {
  if ($('code').value.length < 4) throw new Error('Enter the four-letter code from your host.');
  if (peeked !== $('code').value) return $('code').oninput();
  enter(await api('join', { code: peeked, name: $('teamName').value }));
});
$('existing').onclick = attempt('joinErr', async e => { const t = e.target.dataset.team; if (t) enter(await api('join', { code: peeked, team: t })); });
$('hostBtn').onclick = attempt('joinErr', async () => enter(await api('create')));
$('resume').onclick = () => enter(store.get());
let leaving = 0;
$('leave').onclick = () => { // two taps, so nobody drops out by accident
  if (!leaving) { $('leave').textContent = 'Tap again to leave'; leaving = setTimeout(() => { leaving = 0; $('leave').textContent = 'Leave'; }, 3000); return; }
  clearTimeout(leaving); leaving = 0; $('leave').textContent = 'Leave'; goHome();
};

/* ---------- live connection ---------- */
function connect() {
  es?.close(); clearInterval(ping);
  es = new EventSource(`/events?code=${encodeURIComponent(me.code)}&token=${encodeURIComponent(me.token)}`);
  es.onopen = () => $('offline').hidden = true;
  es.onerror = () => { $('offline').hidden = false; if (es.readyState === 2) setTimeout(() => me && connect(), 2000); };
  es.onmessage = e => { $('offline').hidden = true; const old = S; S = JSON.parse(e.data); endsAt = S.left == null ? 0 : Date.now() + S.left; waitTo = Date.now() + (S.wait || 0); render(old); };
  es.addEventListener('gone', () => { store.set(null); goHome('That game has finished, or you were removed from it.'); });
  ping = setInterval(() => api('ping').catch(() => {}), 60000); // stops free hosting from falling asleep mid-game
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && me) connect(); });

/* ---------- drawing ---------- */
const show = id => ['hLobby', 'hLive', 'tLobby', 'tLive', 'over'].forEach(x => $(x).hidden = x !== id);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : (w.endsWith('s') ? 'es' : 's')}`;
const POS = { G: 'Goalkeeper', D: 'Defender', M: 'Midfielder', F: 'Forward' }, ORD = ['', '1st', '2nd', '3rd'], ord = n => ORD[n] || n + 'th';
function facts(p, host) {
  const rows = [];
  if (p.pos) rows.push(['Position', POS[p.pos]]);
  if (p.nat) rows.push(['Nationality', p.nat]);
  if (p.born) { const [y, m, d] = p.born.split('-').map(Number), n = new Date(), a = n.getFullYear() - y - (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d) ? 1 : 0); rows.push(['Age', a]); }
  if (p.club) rows.push(['Club', p.club]);
  if (p.clubs?.length && !(p.clubs.length === 1 && p.clubs[0] === p.club)) rows.push(['Premier League clubs', p.clubs.join(', ')]);
  if (p.goals != null) rows.push(['League goals since 2016', p.goals]);
  return `<dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>` + (host ? '<small>Positions follow fantasy football, so some wingers count as midfielders. Club lists can miss loans and half-season stays.</small>' : '');
}
function setHTML(id, h) { const el = $(id); if (el._h !== h) { el._h = h; el.innerHTML = h; } }

function render(old) {
  const live = S.phase === 'live', over = S.phase === 'over', mine = S.teams.find(t => t.id === S.me);
  $('title').textContent = S.round && !(S.host && S.phase === 'lobby') ? `Round ${S.round}` : `Game ${S.code}`;
  show(over ? 'over' : S.host ? (live ? 'hLive' : 'hLobby') : (live ? 'tLive' : 'tLobby'));
  if (old && old.phase !== S.phase) scrollTo(0, 0);

  if (S.host && S.phase === 'lobby') {
    $('bigCode').textContent = S.code; $('joinUrl').textContent = location.host + '/?c=' + S.code;
    setHTML('pool', S.pools.map(p => `<option value="${p.id}">${esc(p.name)} (${p.count})</option>`).join('')); $('pool').value = S.pool;
    $('picker').hidden = !!picked; $('picked').hidden = !picked;
    if (picked) { $('pickedName').textContent = picked.n; $('pickedSub').textContent = picked.sub; }
    $('start').disabled = !picked || !S.teams.length;
    $('start').textContent = !S.teams.length ? 'Waiting for a team to join' : !picked ? 'Pick a player to start' : 'Start the round';
  }
  if (S.host && live) {
    setHTML('facts', `<h2>${esc(S.player.n)}</h2>` + facts(S.player, true));
    const name = Object.fromEntries(S.teams.map(t => [t.id, t.name])), open = S.questions.filter(q => !q.answer), done = S.questions.filter(q => q.answer).reverse();
    $('queueTitle').textContent = open.length ? `${plural(open.length, 'question')} to answer` : 'No questions waiting';
    setHTML('queue', open.length ? open.map(q => `<div class="q"><span>${esc(name[q.team])}</span><p>${esc(q.text)}</p><div data-q="${esc(q.id)}"><button class="yes" data-a="yes">Yes</button><button class="no" data-a="no">No</button><button data-a="skip">Can\u2019t say</button></div></div>`).join('') : '<p class="empty">New questions land here, oldest first.</p>');
    $('doneBox').hidden = !done.length; setHTML('done', done.map(q => card(q, name[q.team])).join(''));
  }
  if (!S.host && S.phase === 'lobby') { $('waitTitle').textContent = `You\u2019re in, ${mine.name}`; $('waitText').textContent = `The host is picking from: ${S.poolName}. The round starts here by itself.`; }
  if (!S.host && live) {
    const r = mine.result, waiting = S.questions.some(q => !q.answer);
    $('worth').textContent = r ? r.points : S.worth;
    $('worthText').textContent = r ? 'points this round' : `points if you get him now${S.nextBonus ? `, plus ${S.nextBonus} for being ${ord(S.teams.filter(t => t.result).length + 1)}` : ''}. Each answer costs ${S.rules.perQuestion}, each wrong guess ${S.rules.perWrongGuess}.`;
    $('play').hidden = !!r; $('gotit').hidden = !r;
    if (r) setHTML('gotit', `<h2>You got him, ${ord(r.place)}</h2><p>${r.base} points plus ${r.bonus} for speed, in ${mmss(r.secs)}. The name stays hidden until the round ends, so keep it quiet.</p>`);
    $('askBtn').disabled = waiting; $('askBtn').textContent = waiting ? 'Waiting' : 'Ask';
    const used = new Set(S.questions.map(q => q.text)); setHTML('ideas', IDEAS.filter(i => !used.has(i)).slice(0, 4).map(i => `<button type="button">${esc(i)}</button>`).join(''));
    const items = [...S.questions].reverse().map(q => card(q)); setHTML('mine', items.concat(S.wrong.map(n => `<li><i class="no">No</i><span>${esc(n)}<small>Wrong guess</small></span></li>`)).join('') || '<li>Nothing yet. Ask your first question.</li>');
    const was = old?.questions?.find?.(q => !q.answer), now = was && S.questions.find(q => q.id === was.id && q.answer);
    if (now) $('live').textContent = `${now.text} ${WORD[now.answer]}`;
    if (!old || old.round !== S.round) { $('ask').value = $('guess').value = ''; $('gList').innerHTML = ''; $('confirm').hidden = true; $('tErr').textContent = ''; }
  }
  if (over) {
    picked = null; $('revealName').textContent = S.player.n;
    const last = S.player.n.replace(/ \(.*\)$/, '').split(' ').pop(); $('shirtText').textContent = last; $('shirtText').style.fontSize = Math.min(14, 100 / last.length) + 'cqw';
    setHTML('revealFacts', facts(S.player)); $('again').hidden = !S.host; $('waitNext').hidden = !!S.host;
  }
  const rows = [...S.teams].sort((a, b) => b.total - a.total); $('tableTitle').textContent = S.round ? 'Scores' : 'Teams';
  setHTML('table', rows.map(t => {
    const st = t.result && (live || over) ? `Got him ${ord(t.result.place)}, +${t.result.points}` : live ? `${plural(t.asked, 'question')}${t.wrong ? ', ' + plural(t.wrong, 'wrong guess') : ''}` : over ? 'Didn\u2019t get him' : t.id === S.me ? 'Your team' : 'Ready';
    return `<li class="${t.id === S.me ? 'me' : ''}"><div><b>${esc(t.name)}</b><span>${st}</span></div>${S.host && !live ? `<button class="link" data-rm="${esc(t.id)}">Remove</button>` : ''}<em>${t.total}</em></li>`;
  }).join('') || '<li><div>No teams yet. Share the code to get started.</div></li>');
  tick();
}
const WORD = { yes: 'Yes', no: 'No', skip: 'Can\u2019t say, no charge' };
const card = (q, who) => `<li><i class="${q.answer === 'skip' ? '' : q.answer || ''}">${{ yes: 'Yes', no: 'No', skip: '–' }[q.answer] || '…'}</i><span>${esc(q.text)}<small>${who ? esc(who) : q.answer === 'skip' ? WORD.skip : q.answer ? '' : 'Waiting for the host'}</small></span></li>`;
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function tick() {
  if (!S) return; const s = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  $('clock').textContent = S.phase === 'live' && endsAt ? mmss(s) : ''; $('clock').className = s <= 30 ? 'low' : '';
  const w = Math.ceil((waitTo - Date.now()) / 1000); $('guess').disabled = w > 0; $('guess').placeholder = w > 0 ? `Wrong guess. Try again in ${w}s` : 'Search for a player';
}
setInterval(tick, 250);

/* ---------- player search, shared by host and teams ---------- */
function searchBox(input, list, onPick, allowAdd) {
  let n = 0, found = [], t = 0; const inp = $(input), ul = $(list);
  const clear = () => { n++; clearTimeout(t); ul.innerHTML = ''; inp.setAttribute('aria-expanded', 'false'); };
  inp.oninput = () => {
    clearTimeout(t); const q = inp.value.trim(); if (q.length < 2) return clear();
    t = setTimeout(async () => {
      const mine = ++n; try { const r = await api('search', { q }); if (mine !== n) return; found = r.players; } catch { return; }
      ul.innerHTML = found.map((p, i) => `<li role="option"><button type="button" data-i="${i}">${esc(p.n)}<span>${esc(p.sub)}</span></button></li>`).join('')
        + (allowAdd ? `<li><button type="button" data-add>Not listed? Add “${esc(q)}”</button></li>` : found.length ? '' : '<li><p>No player by that name in this pool.</p></li>');
      inp.setAttribute('aria-expanded', 'true');
    }, 120);
  };
  inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ul.querySelector('button')?.focus(); } };
  ul.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    try { const p = 'add' in b.dataset ? (await api('custom', { name: inp.value })).player : found[b.dataset.i]; inp.value = ''; clear(); onPick(p); } catch (x) { $('hErr').textContent = x.message; }
  };
}
const setPick = p => { picked = p; $('hErr').textContent = ''; render(S); };
searchBox('hSearch', 'hList', setPick, true);
searchBox('guess', 'gList', p => { guessed = p; $('confirmName').textContent = p.n; $('confirm').hidden = false; $('yesGuess').focus(); });

/* ---------- host buttons ---------- */
$('random').onclick = attempt('hErr', async () => setPick((await api('random')).player));
$('unpick').onclick = () => setPick(null);
$('pool').onchange = attempt('hErr', async () => { picked = null; await api('lobby', { pool: $('pool').value }); });
$('start').onclick = attempt('hErr', () => api('start', { player: picked.id, minutes: $('mins').value }));
$('end').onclick = attempt('hErr', () => api('end'));
$('again').onclick = attempt('hErr', () => api('lobby'));
$('queue').onclick = async e => {
  const a = e.target.dataset.a; if (!a) return; const box = e.target.parentElement; box.querySelectorAll('button').forEach(b => b.disabled = true);
  try { await api('answer', { question: box.dataset.q, answer: a }); } catch { box.querySelectorAll('button').forEach(b => b.disabled = false); }
};
$('table').onclick = attempt('hErr', async e => { const b = e.target, t = b.dataset.rm; if (!t) return; if (b.textContent === 'Remove') { b.textContent = 'Tap to confirm'; setTimeout(() => b.textContent = 'Remove', 3000); return; } await api('remove', { team: t }); });
$('copy').onclick = async () => {
  const url = location.origin + '/?c=' + S.code; let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch { const i = document.createElement('textarea'); i.value = url; document.body.append(i); i.select(); try { ok = document.execCommand('copy'); } catch {} i.remove(); }
  $('copy').textContent = ok ? 'Copied' : 'Copy the link above'; setTimeout(() => $('copy').textContent = 'Copy invite link', 2000);
};

/* ---------- team buttons ---------- */
$('askForm').onsubmit = attempt('tErr', async () => { if ($('askBtn').disabled) return; await api('ask', { text: $('ask').value }); $('ask').value = ''; });
$('ideas').onclick = e => { if (e.target.tagName === 'BUTTON') { $('ask').value = e.target.textContent; $('ask').focus(); } };
$('guessForm').onsubmit = e => e.preventDefault();
$('noGuess').onclick = () => $('confirm').hidden = true;
$('yesGuess').onclick = attempt('tErr', async () => { $('confirm').hidden = true; const { right } = await api('guess', { player: guessed.id }); if (!right) $('tErr').textContent = `Not ${guessed.n}.`; });

/* ---------- open ---------- */
const invite = new URLSearchParams(location.search).get('c'), saved = store.get();
if (saved && (!invite || invite.toUpperCase() === saved.code)) enter(saved);
else if (invite) { $('code').value = invite.slice(0, 4); $('code').oninput(); }
