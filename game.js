// The rules of the game. No networking in here, so scoring and pools are easy to change.
const crypto = require('crypto');
const PLAYERS = require('./players.json');

const RULES = {
  start: 100,          // points a team begins each round with
  perQuestion: 5,      // lost for each yes/no answer
  perWrongGuess: 15,   // lost for each wrong guess
  floor: 10,           // the least a team can score if it gets the player
  order: [50, 30, 15], // bonus for solving 1st, 2nd, 3rd
  guessWait: 10,       // seconds a team waits after a wrong guess
  maxTeams: 12
};

const POOLS = {
  current: { name: 'Current squads', test: p => p.t.includes('c') },
  modern: { name: 'Everyone since 2016', test: p => p.t.includes('c') || p.t.includes('m') },
  legends: { name: 'Legends, 1992 to 2016', test: p => p.t.includes('l') },
  all: { name: 'Any era', test: () => true }
};

const norm = s => String(s).replace(/[øØ]/g, 'o').replace(/[đĐ]/g, 'd').replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/ı/g, 'i')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/-/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const id = () => crypto.randomBytes(16).toString('hex');
const fail = msg => { const e = new Error(msg); e.user = true; throw e; };

class Room {
  constructor(code, pool) {
    this.code = code; this.pool = POOLS[pool] ? pool : 'current';
    this.hostToken = id(); this.teams = []; this.members = new Map(); // token -> team id
    this.phase = 'lobby'; this.round = 0; this.custom = []; this.used = new Set();
    this.secret = null; this.minutes = 0; this.endsAt = 0; this.questions = []; this.solved = []; this.touched = Date.now();
  }
  role(token) {
    if (token && token === this.hostToken) return { host: true };
    const team = this.teams.find(t => t.id === this.members.get(token));
    return team ? { team } : null;
  }
  list() { return this.custom.concat(PLAYERS.filter(POOLS[this.pool].test)); }
  search(q) {
    const words = norm(q).split(' ').filter(Boolean);
    if (!words.length) return [];
    const full = words.join(' ');
    const rank = p => { const n = norm(p.n); return (n === full ? 0 : n.split(' ').some(w => w === full) ? 1 : n.startsWith(full) ? 2 : 3) * 2 + (p.k ? 0 : 1); };
    return this.list().filter(p => { const parts = (p.a + ' ' + norm(p.n)).split(' '); return words.every(w => parts.some(x => x.startsWith(w))); })
      .sort((a, b) => rank(a) - rank(b)).slice(0, 8);
  }
  random() {
    const l = this.list().filter(p => p.k && !this.used.has(p.id));
    return l.length ? l[crypto.randomInt(l.length)] : fail('Every well-known player in this pool has been used.');
  }
  addCustom(name) {
    name = clean(name, 40); if (norm(name).length < 2) fail('Type the player\u2019s name.');
    const same = this.list().find(p => norm(p.n) === norm(name)); if (same) return same;
    if (this.custom.length >= 40) fail('That\u2019s enough added players for one game.');
    const p = { id: 'x' + id().slice(0, 8), n: name, a: norm(name), clubs: [], t: 'x', k: 1 };
    this.custom.push(p); return p;
  }
  join(name, teamId) {
    let team;
    if (teamId) team = this.teams.find(t => t.id === teamId) || fail('That team has left. Pick another.');
    else {
      name = clean(name, 20); if (!name) fail('Give your team a name.');
      if (this.teams.some(t => t.name.toLowerCase() === name.toLowerCase())) fail('That name is taken. Tap the team to join it, or choose another name.');
      if (this.teams.length >= RULES.maxTeams) fail(`This game is full at ${RULES.maxTeams} teams.`);
      team = { id: id().slice(0, 8), name, total: 0, waitUntil: 0, wrong: [], history: [] };
      this.teams.push(team);
    }
    if (this.members.size >= 80) fail('This game is full.');
    const token = id(); this.members.set(token, team.id); return token;
  }
  removeTeam(teamId) {
    this.teams = this.teams.filter(t => t.id !== teamId);
    for (const [k, v] of this.members) if (v === teamId) this.members.delete(k);
    this.questions = this.questions.filter(q => q.team !== teamId); this.solved = this.solved.filter(s => s !== teamId);
    this.maybeEnd();
  }
  start(playerId, minutes) {
    if (this.phase === 'live') fail('A round is already running.');
    if (!this.teams.length) fail('Wait for at least one team to join.');
    const p = this.list().find(x => x.id === playerId) || fail('Pick a player first.');
    this.secret = p; this.used.add(p.id); this.round++; this.phase = 'live';
    this.minutes = [0, 3, 5, 10, 15].includes(+minutes) ? +minutes : 5;
    this.startedAt = Date.now(); this.endsAt = this.minutes ? this.startedAt + this.minutes * 60000 : 0;
    this.questions = []; this.solved = []; this.teams.forEach(t => { t.wrong = []; t.waitUntil = 0; t.result = null; });
  }
  live() { if (this.endsAt && Date.now() >= this.endsAt) this.end(); if (this.phase !== 'live') fail('This round is over.'); }
  ask(team, text) {
    this.live(); if (team.result) fail('You already got him.');
    text = clean(text, 120); if (text.length < 3) fail('Type a yes or no question.');
    if (this.questions.some(q => q.team === team.id && !q.answer)) fail('Wait for the host to answer your last question.');
    this.questions.push({ id: id().slice(0, 8), team: team.id, text, answer: null });
  }
  answer(qid, answer) {
    this.live(); if (!['yes', 'no', 'skip'].includes(answer)) fail('Answer yes, no or can\u2019t say.');
    const q = this.questions.find(x => x.id === qid) || fail('That question has gone.'); q.answer = answer;
  }
  asked(team) { return this.questions.filter(q => q.team === team.id && (q.answer === 'yes' || q.answer === 'no')).length; }
  worth(team) { return Math.max(RULES.floor, RULES.start - this.asked(team) * RULES.perQuestion - team.wrong.length * RULES.perWrongGuess); }
  guess(team, playerId) {
    this.live(); if (team.result) fail('You already got him.');
    const left = Math.ceil((team.waitUntil - Date.now()) / 1000); if (left > 0) fail(`Wait ${left}s before guessing again.`);
    const p = this.list().find(x => x.id === playerId) || fail('Pick a player from the list.');
    if (team.wrong.some(w => w.id === p.id)) fail(`You already tried ${p.n}.`);
    if (p.id !== this.secret.id) { team.wrong.push({ id: p.id, n: p.n }); team.waitUntil = Date.now() + RULES.guessWait * 1000; return false; }
    const place = this.solved.length, base = this.worth(team), bonus = RULES.order[place] || 0;
    this.solved.push(team.id);
    team.result = { place: place + 1, base, bonus, points: base + bonus, secs: Math.round((Date.now() - this.startedAt) / 1000) };
    team.total += base + bonus; this.maybeEnd(); return true;
  }
  maybeEnd() { if (this.phase === 'live' && this.teams.length && this.teams.every(t => t.result)) this.end(); }
  end() { if (this.phase === 'live') { this.phase = 'over'; this.endedAt = Date.now(); } }
  lobby(pool) { if (this.phase === 'live') fail('End the round first.'); this.phase = 'lobby'; this.secret = null; if (POOLS[pool]) this.pool = pool; }

  // What one phone is allowed to know. Teams never receive the player until the round is over.
  view(who) {
    const live = this.phase === 'live', over = this.phase === 'over';
    const v = {
      code: this.code, phase: this.phase, round: this.round, pool: this.pool, poolName: POOLS[this.pool].name, rules: RULES,
      left: live && this.endsAt ? Math.max(0, this.endsAt - Date.now()) : null,
      teams: this.teams.map(t => ({ id: t.id, name: t.name, total: t.total, asked: this.asked(t), wrong: t.wrong.length, result: t.result || null }))
    };
    const reveal = p => p && { n: p.n, pos: p.pos, nat: p.nat, born: p.born, clubs: p.clubs, club: p.club, goals: p.goals, span: p.span };
    if (over || (who.host && live)) v.player = reveal(this.secret);
    if (who.host) { v.host = true; v.questions = this.questions; v.pools = Object.entries(POOLS).map(([k, p]) => ({ id: k, name: p.name, count: PLAYERS.filter(p.test).length })); }
    else {
      const t = who.team; v.me = t.id; v.questions = this.questions.filter(q => q.team === t.id); v.wrong = t.wrong.map(w => w.n);
      v.worth = this.worth(t); v.wait = Math.max(0, t.waitUntil - Date.now()); v.nextBonus = RULES.order[this.solved.length] || 0;
    }
    return v;
  }
}
module.exports = { Room, RULES, POOLS, norm, clean, fail, count: PLAYERS.length };
