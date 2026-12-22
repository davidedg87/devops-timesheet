// Controlli sulla logica di index.html che non si vede a occhio: import da Azure DevOps, ore scoperte,
// unione del file in caso di conflitto, migrazioni, sprint da DevOps. Niente rete: le chiamate sono simulate.
// Uso: node checks.mjs   (esce con errore al primo controllo che fallisce)
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const src = html.split('<script>').pop().split('</script>')[0]; // lo script principale è l'ultimo (il primo applica solo il tema)

// DOM finto: basta che gli accessi della pagina al caricamento non esplodano
const stub = () => new Proxy(function () {}, {
  get: (t, k) => k === 'classList' ? {toggle() {}, add() {}, remove() {}} : k === 'querySelectorAll' ? () => [] : stub(),
  set: () => true, apply: () => stub(),
});
Object.assign(globalThis, {document: stub(), window: stub(), indexedDB: {open: stub}, localStorage: {getItem: () => null, setItem() {}},
  setInterval: () => 0, // i timer della pagina terrebbero vivo il processo all'infinito
  location: {hash: '', pathname: '/', search: '', origin: 'https://esempio'}, history: {replaceState() {}}});

let T;
(function () {
  eval(src + `;T = {applyUpdates, unlogged, merge, migrated, adoSprints, iterHours, syncSince, today, addDays, reindex, ghStore, b64enc, b64dec,
    setStore: (s, v, b) => { store = s; ver = v; base = b; }, flush, get data() { return data; }, get H() { return H; },
    linkCfg, savePatRemote, loadMine, mineTree, get mine() { return mine; }, orgName, splitProjects, setPat: p => { pat = p; },
    use: d => { data = migrated(d); reindex(); return data; }, setFetch: f => { adoFetch = f; }};`);
})();

const E = (date, task, hours, extra) => ({id: `${date}-${task}-${hours}`, date, activity: 'x', task, hours, ...extra});
const file = (entries, more) => ({version: 1, entries, ...more});
const item = (completed, iter) => ({title: 't', type: 'Task', parent: null, completed, remaining: null, rev: 1, state: 'Active', iter});
let n = 0;
const check = async (name, fn) => { await fn(); console.log('ok', ++n, name); };

// ---------- modifiche da DevOps ----------
// una modifica di Completed Work: task, revisione, giorno (alle 10 UTC), ore in più o in meno
const ev = (task, rev, day, delta) => ({task, rev, at: `${day}T10:00:00.000Z`, day, delta});
// applica e inserisce le righe nuove, come fa la sync
const apply = evs => { const r = T.applyUpdates(evs); T.data.entries.push(...r.added); return r; };
const tasks = () => T.data.entries.filter(e => e.task).map(e => [e.date, e.task, e.hours, !!e.ado]);
await check('ore nuove su un task: riga importata nel giorno della modifica', () => {
  T.use(file([]));
  apply([ev('1', 5, '2026-10-14', 6)]);
  assert.deepEqual(tasks(), [['2026-10-14', '1', 6, true]]);
});
await check('la stessa modifica letta in due sync: applicata una volta', () => {
  T.use(file([]));
  apply([ev('1', 5, '2026-10-14', 6)]); apply([ev('1', 5, '2026-10-14', 6)]);
  assert.deepEqual(tasks(), [['2026-10-14', '1', 6, true]]);
});
await check('dopo la sync aumento le ore su DevOps (anche a task chiuso): la riga importata cresce', () => {
  T.use(file([]));
  apply([ev('1', 5, '2026-10-14', 6)]);
  apply([ev('1', 5, '2026-10-14', 6), ev('1', 6, '2026-10-14', 2)]);
  assert.deepEqual(tasks(), [['2026-10-14', '1', 8, true]]);
});
await check('dopo la sync tolgo ore su DevOps, anche giorni dopo: la riga importata scende', () => {
  T.use(file([]));
  apply([ev('1', 5, '2026-10-14', 6)]);
  apply([ev('1', 6, '2026-10-16', -2)]);
  assert.deepEqual(tasks(), [['2026-10-14', '1', 4, true]]);
});
await check('tolgo tutte le ore su DevOps: la riga importata sparisce', () => {
  T.use(file([]));
  apply([ev('1', 5, '2026-10-14', 6)]); apply([ev('1', 6, '2026-10-14', -6)]);
  assert.deepEqual(tasks(), []);
});
await check('ore scritte prima nel diario e poi riportate su DevOps (anche il giorno dopo): nessun doppione', () => {
  T.use(file([E('2026-10-14', '1', 6)]));
  apply([ev('1', 5, '2026-10-15', 6)]);
  assert.deepEqual(tasks(), [['2026-10-14', '1', 6, false]]);
});
await check('su DevOps più ore di quelle scritte nel diario: arriva solo la differenza', () => {
  T.use(file([E('2026-10-14', '1', 2)]));
  apply([ev('1', 5, '2026-10-14', 6)]);
  assert.deepEqual(tasks(), [['2026-10-14', '1', 2, false], ['2026-10-14', '1', 4, true]]);
});
await check('le righe scritte a mano non vengono mai toccate, anche se tolgo ore su DevOps', () => {
  T.use(file([E('2026-10-14', '1', 6)]));
  apply([ev('1', 5, '2026-10-14', 6)]); apply([ev('1', 6, '2026-10-15', -2)]);
  assert.deepEqual(tasks(), [['2026-10-14', '1', 6, false]]);
});
await check('riga importata cancellata a mano: non torna, ma le ore aggiunte dopo sì', () => {
  const d = T.use(file([]));
  apply([ev('1', 5, '2026-10-14', 6)]);
  d.entries = [];
  apply([ev('1', 5, '2026-10-14', 6)]);
  assert.deepEqual(tasks(), []);
  apply([ev('1', 6, '2026-10-14', 2)]);
  assert.deepEqual(tasks(), [['2026-10-14', '1', 2, true]]);
});
await check('file del vecchio import: le modifiche fino all\'ultima sync non si riapplicano', () => {
  T.use(file([E('2026-10-14', '1', 6, {ado: true})], {ado: {items: {}, seen: [], syncedTo: '2026-10-14', syncedAt: '2026-10-14T12:00:00.000Z'}}));
  apply([ev('1', 5, '2026-10-14', 6), {...ev('1', 6, '2026-10-14', 3), at: '2026-10-14T15:00:00.000Z'}]);
  assert.deepEqual(tasks(), [['2026-10-14', '1', 9, true]]);
});
await check('file del vecchio import: righe a mano già su DevOps non assorbono le modifiche nuove', () => {
  const d = T.use(file([E('2026-10-14', '1', 6)], {ado: {items: {'1': item(6, 'P\\S')}, seen: [], syncedTo: '2026-10-14', syncedAt: '2026-10-14T12:00:00.000Z'}}));
  apply([{...ev('1', 7, '2026-10-15', 2), at: '2026-10-15T09:00:00.000Z'}]);
  assert.deepEqual(tasks(), [['2026-10-14', '1', 6, false], ['2026-10-15', '1', 2, true]]);
});

// ---------- ore non ancora su DevOps ----------
await check('ore scoperte attribuite alle righe più recenti del task', () => {
  const d = T.use(file([E('2026-10-13', '7', 3), E('2026-10-14', '7', 3)]));
  d.ado.items['7'] = item(4);
  assert.deepEqual([...T.unlogged()], [['2026-10-14-7-3', 2]]);
});
await check('task non ancora scaricato: nessun avviso', () => {
  T.use(file([E('2026-10-14', '8', 3)]));
  assert.equal(T.unlogged().size, 0);
});

// ---------- unione in caso di conflitto sul file ----------
await check('conflitto: unisce righe aggiunte/cancellate da entrambe le parti', () => {
  const a = E('2026-10-01', '1', 1), b = E('2026-10-02', '2', 2), c = E('2026-10-03', '3', 3);
  const base = T.migrated(file([a, b]));
  const local = T.migrated(file([a, {...b, hours: 5}, c]));        // qui: modifico b, aggiungo c
  const disk = T.migrated(file([b, E('2026-10-04', '4', 4)]));     // altrove: cancellano a, aggiungono d
  const m = T.merge(base, local, disk);
  assert.deepEqual(m.entries.map(e => [e.task, e.hours]), [['2', 5], ['3', 3], ['4', 4]]);
});
await check('conflitto: un campo cambiato solo altrove non viene perso', () => {
  const base = T.migrated(file([], {owner: 'A'})), local = T.migrated(file([], {owner: 'A'})), disk = T.migrated(file([], {owner: 'B'}));
  assert.equal(T.merge(base, local, disk).owner, 'B');
});

// ---------- migrazioni ----------
await check('flag allattamento → assenza ALL da 2 h solo nei giorni con ore lavorate', () => {
  const d = T.migrated(file([E('2026-10-01', '1', 6), E('2026-10-02', null, null, {activity: 'Ferie'})],
    {days: {'2026-10-01': {allattamento: true}, '2026-10-02': {allattamento: true}}}));
  assert.equal(d.days, undefined);
  assert.deepEqual(d.entries.filter(e => e.absence === 'ALL').map(e => [e.date, e.hours]), [['2026-10-01', 2]]);
  assert.equal(d.entries.find(e => e.date === '2026-10-02').absence, 'FER');
});

// ---------- sprint da DevOps ----------
const tree = {name: 'P', children: [
  {name: 'M2C R2', attributes: {startDate: '2026-07-01T00:00:00Z', finishDate: '2027-06-30T00:00:00Z'}, children: [
    {name: 'M2C-S7', attributes: {startDate: '2026-10-12T00:00:00Z', finishDate: '2026-10-23T00:00:00Z'}},
    {name: 'M2C-S8', attributes: {startDate: '2026-10-26T00:00:00Z', finishDate: '2026-11-06T00:00:00Z'}}]},
  {name: 'MDM R4', attributes: {startDate: '2026-07-01T00:00:00Z', finishDate: '2027-06-30T00:00:00Z'}, children: [
    {name: 'MDM-S2', attributes: {startDate: '2026-10-12T00:00:00Z', finishDate: '2026-10-23T00:00:00Z'}}]},
  {name: 'Altro', children: [{name: 'X-S1', attributes: {startDate: '2026-10-12T00:00:00Z', finishDate: '2026-10-23T00:00:00Z'}}]},
]};
T.setFetch(async () => tree);
await check('finestre sprint da DevOps: nome per date, una per periodo, release senza task ignorate', async () => {
  const d = T.use(file([E('2026-10-13', '1', 6), E('2026-10-14', '2', 2)], {devops: {org: 'o', projects: ['P']}}));
  d.ado.items['1'] = item(6, 'P\\M2C R2\\M2C-S7'); d.ado.items['2'] = item(2, 'P\\MDM R4\\MDM-S2');
  await T.adoSprints();
  assert.deepEqual(d.sprints.map(s => [s.name, s.start]), [['Sprint 12–23 ott', '2026-10-12'], ['Sprint 26 ott–6 nov', '2026-10-26']]);
});
await check('finestre sprint: quelle nascoste non tornano', async () => {
  const d = T.use(file([E('2026-10-13', '1', 6)], {sprintSkip: ['2026-10-26'], devops: {org: 'o', projects: ['P']}}));
  d.ado.items['1'] = item(6, 'P\\M2C R2\\M2C-S7');
  await T.adoSprints();
  assert.deepEqual(d.sprints.map(s => s.start), ['2026-10-12']);
});
await check('sprint da più progetti: si legge l\'albero delle iterazioni di ognuno', async () => {
  const asked = [];
  T.setFetch(async path => { asked.push(path); return path.startsWith('Q/') ? {name: 'Q', children: [{name: 'Q R1', children: [
    {name: 'Q-S1', attributes: {startDate: '2026-11-09T00:00:00Z', finishDate: '2026-11-20T00:00:00Z'}}]}]} : tree; });
  const d = T.use(file([E('2026-10-13', '1', 6), E('2026-11-10', '3', 4)], {devops: {org: 'o', projects: ['P', 'Q']}}));
  d.ado.items['1'] = item(6, 'P\\M2C R2\\M2C-S7'); d.ado.items['3'] = item(4, 'Q\\Q R1\\Q-S1');
  await T.adoSprints();
  assert.equal(asked.length, 2);
  assert.deepEqual(d.sprints.map(s => s.start), ['2026-10-12', '2026-10-26', '2026-11-09']);
  T.setFetch(async () => tree);
});
await check('organizzazione e progetti: nome dall\'URL, progetti senza doppioni; file vecchio senza configurazione', () => {
  assert.equal(T.orgName('https://dev.azure.com/Contoso/Progetto/_boards'), 'Contoso');
  assert.equal(T.orgName('contoso.visualstudio.com'), 'contoso');
  assert.equal(T.orgName('  Contoso '), 'Contoso');
  assert.deepEqual(T.splitProjects('A, B ,A,, C'), ['A', 'B', 'C']);
  assert.deepEqual(T.migrated(file([])).devops, {org: null, projects: []});
});
await check('ore al giorno: 8 di base, altrimenti quelle impostate', () => {
  T.use(file([])); assert.equal(T.H, 8);
  T.use(file([], {hoursPerDay: 7.5})); assert.equal(T.H, 7.5);
  T.use(file([])); assert.equal(T.H, 8);
});
await check('formato vecchio: sprint a mano eliminati una volta sola, quelli DevOps rinominati', () => {
  const d = T.migrated(file([], {sprintDays: 14, sprints: [{name: 'Sprint 7', start: '2026-10-12', end: '2026-10-23'},
    {name: 'M2C-S8', start: '2026-10-26', end: '2026-11-06', ado: true}]}));
  assert.deepEqual(d.sprints, [{name: 'Sprint 26 ott–6 nov', start: '2026-10-26', end: '2026-11-06'}]);
  assert.equal('sprintDays' in d, false);
  assert.equal(T.migrated(d).sprints.length, 1); // una seconda apertura non li cancella
});
await check('ore per iterazione: tutte quelle lavorate nel periodo, assenze escluse', () => {
  const d = T.use(file([E('2026-10-13', '1', 6), E('2026-10-14', '2', 2), E('2026-10-14', null, 2, {activity: 'GEN AI'}),
    E('2026-10-15', null, 2, {absence: 'ALL'})]));
  d.ado.items['1'] = item(6, 'P\\M2C R2\\M2C-S7'); d.ado.items['2'] = item(2, 'P\\MDM R4\\MDM-S2');
  assert.deepEqual(T.iterHours('2026-10-12', '2026-10-23'), [['M2C-S7', 6], ['MDM-S2', 2], ['senza task DevOps', 2]]);
  assert.deepEqual(T.iterHours('2026-10-14', '2026-10-14', false), [['MDM-S2', 2]]);
});
await check('conflitto: la data dell\'ultima sync non si perde se una parte non ha mai sincronizzato', () => {
  const b = T.migrated(file([])), local = T.migrated(file([])), disk = T.migrated(file([]));
  disk.ado.syncedAt = '2026-10-25T08:00:00.000Z';
  assert.equal(T.merge(b, local, disk).ado.syncedAt, '2026-10-25T08:00:00.000Z');
});

// ---------- file nuovo ----------
await check('file nuovo e vuoto: si apre e la prima sync parte dall\'inizio dell\'anno', () => {
  const d = T.use({version: 1, entries: []});
  assert.deepEqual([d.sprints, d.ado.seen], [[], []]);
  assert.equal(T.syncSince(), T.today().slice(0, 4) + '-01-01');
});
await check('prima sync con righe già scritte a mano: ultimo mese; poi dall\'ultima sync meno una settimana', () => {
  const d = T.use(file([E('2026-10-14', '1', 6)]));
  assert.equal(T.syncSince(), T.addDays(T.today(), -30));
  d.ado.syncedTo = '2026-10-20';
  assert.equal(T.syncSince(), '2026-10-13');
});

// ---------- archivio su GitHub (fetch simulata) ----------
// finto repo: un file con sha; una PUT con sha diverso da quello attuale risponde 409 come GitHub
function fakeGitHub(initial) {
  const repo = {text: initial, sha: initial == null ? null : 'v1', puts: 0};
  globalThis.fetch = async (url, {method = 'GET', body} = {}) => {
    const res = (status, json) => ({status, ok: status < 300, json: async () => json});
    if (method === 'GET') return repo.text == null ? res(404) : res(200, {content: T.b64enc(repo.text), sha: repo.sha});
    const b = JSON.parse(body);
    if ((b.sha ?? null) !== repo.sha) return res(repo.sha ? (b.sha ? 409 : 422) : 409);
    repo.text = T.b64dec(b.content); repo.sha = 'v' + (++repo.puts + 1);
    return res(200, {content: {sha: repo.sha}});
  };
  return repo;
}
await check('GitHub: testo con accenti ed emoji sopravvive alla codifica base64', () => {
  const s = 'Attività · perché ⚠ 😀 ' + 'x'.repeat(70000);
  assert.equal(T.b64dec(T.b64enc(s)), s);
});
await check('GitHub: file assente → null; scrittura e rilettura con lo sha', async () => {
  const repo = fakeGitHub(null), s = T.ghStore({repo: 'u/r', path: 'attivita.json', token: 't'});
  assert.equal(await s.read(), null);
  const v = await s.write('{"version":1,"entries":[]}', null);
  assert.deepEqual(await s.read(), {text: '{"version":1,"entries":[]}', ver: v});
  await assert.rejects(s.write('altro', 'sha-vecchio'), e => e.conflict === true);
  assert.equal(repo.puts, 1);
});
await check('GitHub: salvataggio con file cambiato da un altro PC → unisce invece di sovrascrivere', async () => {
  const a = E('2026-10-01', '1', 1), b = E('2026-10-02', '2', 2);
  const repo = fakeGitHub(JSON.stringify(file([a])));
  const s = T.ghStore({repo: 'u/r', path: 'attivita.json', token: 't'});
  const d = T.use(file([a, b]));                                   // qui ho aggiunto b partendo da [a] (sha v1)
  T.setStore(s, 'v1', JSON.stringify(T.migrated(file([a]))));
  repo.text = JSON.stringify(file([a, E('2026-10-03', '3', 3)])); repo.sha = 'v9'; // intanto un altro PC aggiunge una riga
  await T.flush();
  assert.deepEqual(JSON.parse(repo.text).entries.map(e => e.task), ['1', '2', '3']);
  assert.equal(T.data.entries.length, 3);
});

// ---------- altri dispositivi: link del QR e PAT nel repo ----------
await check('link del QR: la configurazione GitHub torna identica; link malformati ignorati', () => {
  const cfg = {repo: 'u/riepilogo-dati', path: 'attivita.json', token: 'github_pat_ABC123'};
  assert.deepEqual(T.linkCfg('#gh=' + encodeURIComponent(btoa(JSON.stringify(cfg)))), cfg);
  assert.equal(T.linkCfg('#gh=%%%'), null);
  assert.equal(T.linkCfg(''), null);
});
await check('PAT Azure DevOps salvato nel repo privato, e riscritto solo se cambia', async () => {
  const repo = fakeGitHub(null);
  T.setStore(T.ghStore({repo: 'u/r', path: 'attivita.json', token: 't'}), null, '{}');
  T.setPat('pat-1'); await T.savePatRemote();
  assert.deepEqual(JSON.parse(repo.text), {adoPat: 'pat-1'});
  await T.savePatRemote(); assert.equal(repo.puts, 1);       // stesso PAT: nessun commit in più
  T.setPat('pat-2'); await T.savePatRemote();
  assert.deepEqual([JSON.parse(repo.text).adoPat, repo.puts], ['pat-2', 2]);
});

// ---------- assegnati a me ----------
await check('assegnati: task → albero fino alla US (non oltre), US senza task, chiusi nascosti', async () => {
  const W = (id, type, parent, state = 'Active') => ({id, fields: {'System.Title': `t${id}`, 'System.WorkItemType': type, 'System.Parent': parent, 'System.State': state}});
  const all = Object.fromEntries([W(1, 'Feature'), W(2, 'User Story', 1), W(3, 'Task', 2), W(4, 'User Story', 1), W(5, 'Bug', 2), W(6, 'Task', 5),
    W(7, 'Task'), W(8, 'Task', 2, 'Closed')].map(w => [w.id, w]));
  const asked = [];
  T.use(file([], {devops: {org: 'o', projects: ['P']}})); T.setPat('p');
  T.setFetch(async path => {
    if (path.endsWith('wiql')) return {workItems: [3, 4, 6, 7, 8].map(id => ({id}))};
    const ids = path.match(/ids=([\d,]+)/)[1].split(','); asked.push(...ids);
    return {value: ids.map(id => all[id])};
  });
  await T.loadMine();
  const show = ns => ns.map(x => [+x.w.id, x.own, show(x.kids)]);
  assert.deepEqual(show(T.mineTree(T.mine, false)), [[2, false, [[3, true, []], [5, false, [[6, true, []]]]]], [4, true, []], [7, true, []]]);
  assert.deepEqual(show(T.mineTree(T.mine, true))[0][2].map(k => k[0]), [3, 5, 8]);
  assert.equal(asked.includes('1'), false); // la Feature sopra la US non serve
  assert.deepEqual(T.data.ado.items, {}); // niente finisce nel file
});

await check('assegnati: in cima il ramo con le ore più recenti nel diario, poi i modificati per ultimi', () => {
  const t = T.today(), W = (id, parent, changed) => ({id, type: parent ? 'Task' : 'User Story', parent, changed, state: 'Active'});
  const items = Object.fromEntries([W('1'), W('2', '1', '2026-01-01'), W('3'), W('4', '3', '2026-01-01'), W('5', '3', '2026-03-01'), W('6', null, '2026-02-01')].map(w => [w.id, w]));
  T.use(file([E(T.addDays(t, -5), '2', 1), E(T.addDays(t, -1), '4', 1), E(T.addDays(t, 3), '2', 1)])); // le ore future non contano
  const tree = T.mineTree({ids: ['2', '4', '5', '6'], items}, false);
  assert.deepEqual(tree.map(x => [x.w.id, x.kids.map(k => k.w.id)]), [['3', ['4', '5']], ['1', ['2']], ['6', []]]);
});

console.log(`\n${n} controlli superati`);
