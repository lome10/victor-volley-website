#!/usr/bin/env node
/**
 * Collaudo dell'avviso dei compleanni (VVW-61):  node scripts/check-compleanni.js
 * - js/admin/compleanni-calc.js (conto dei giorni, usato dal riquadro del pannello e dalla mail);
 * - api/_compleanni.js (mail, destinatario, niente doppio invio), con un Firestore finto in memoria e un invio finto.
 * Solo nomi inventati. Non tocca Firestore né invia email.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let passed = 0;
const attese = [];
function t(nome, fn) {
  const ko = (e) => { console.error('FALLITO: ' + nome + '\n  ' + (e.stack || e.message).split('\n').slice(0, 4).join('\n  ')); process.exitCode = 1; };
  try { const r = fn(); if (r && r.then) attese.push(r.then(() => { passed++; }, ko)); else passed++; } catch (e) { ko(e); }
}

const window = { Admin: {} };
new Function('window', fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'compleanni-calc.js'), 'utf8'))(window);
const C = window.Admin.compleanniCalc;
const K = require('../api/_compleanni');

const a = (id, nome, cognome, dataNascita, categoria) => ({ id, nome, cognome, dataNascita, categoria: categoria === undefined ? 'Under 14 F' : categoria });
const nomi = (voci) => voci.map((v) => v.nome);

/* ---- conto dei giorni ---- */
t('oggi: 0 giorni, anni = anno di oggi meno anno di nascita', () => {
  assert.deepStrictEqual(C.prossimo('2012-12-08', '2026-12-08'), { data: '2026-12-08', tra: 0, anni: 14 });
});
t('domani: 1 giorno', () => {
  assert.deepStrictEqual(C.prossimo('2012-12-09', '2026-12-08'), { data: '2026-12-09', tra: 1, anni: 14 });
});
t('ieri: il prossimo è tra un anno (364 giorni, 365 se in mezzo c’è il 29 febbraio)', () => {
  assert.deepStrictEqual(C.prossimo('2012-12-07', '2026-12-08'), { data: '2027-12-07', tra: 364, anni: 15 });
  assert.strictEqual(C.prossimo('2012-12-07', '2027-12-08').tra, 365);   // passa dal 29/02/2028
});
t('fine anno: dal 31 dicembre a gennaio, con gli anni dell’anno nuovo', () => {
  assert.deepStrictEqual(C.prossimo('2010-01-03', '2026-12-31'), { data: '2027-01-03', tra: 3, anni: 17 });
  assert.deepStrictEqual(C.prossimo('2010-12-31', '2026-12-31'), { data: '2026-12-31', tra: 0, anni: 16 });
  assert.deepStrictEqual(C.prossimo('2010-01-01', '2026-12-31'), { data: '2027-01-01', tra: 1, anni: 17 });
});
t('29 febbraio, anno NON bisestile: si avvisa il 28 febbraio', () => {
  assert.deepStrictEqual(C.prossimo('2012-02-29', '2027-02-28'), { data: '2027-02-28', tra: 0, anni: 15 });
  assert.deepStrictEqual(C.prossimo('2012-02-29', '2027-02-27'), { data: '2027-02-28', tra: 1, anni: 15 });
  assert.strictEqual(C.prossimo('2012-02-29', '2027-03-01').data, '2028-02-29');   // il giorno dopo: prossimo nel 2028, il 29
});
t('29 febbraio, anno bisestile: si avvisa il 29, il 28 NON scatta', () => {
  assert.deepStrictEqual(C.prossimo('2012-02-29', '2028-02-28'), { data: '2028-02-29', tra: 1, anni: 16 });
  assert.deepStrictEqual(C.prossimo('2012-02-29', '2028-02-29'), { data: '2028-02-29', tra: 0, anni: 16 });
});
t('29 febbraio visto da dicembre di un anno prima di un anno non bisestile', () => {
  assert.strictEqual(C.prossimo('2012-02-29', '2026-12-31').data, '2027-02-28');
});
t('nato il 28 febbraio: sempre il 28, anche nei bisestili', () => {
  assert.strictEqual(C.prossimo('2011-02-28', '2028-02-28').tra, 0);
  assert.strictEqual(C.prossimo('2011-02-28', '2028-02-29').data, '2029-02-28');
});
t('anni secolari: 2100 non è bisestile, 2000 sì', () => {
  assert.strictEqual(C.bisestile(2100), false);
  assert.strictEqual(C.bisestile(2000), true);
  assert.strictEqual(C.bisestile(2028), true);
  assert.strictEqual(C.bisestile(2027), false);
});
t('data mancante, sbagliata, impossibile, futura o troppo vecchia: non conta', () => {
  [undefined, null, '', '   ', '08/12/2012', '2012-12', '2012-13-01', '2012-00-10', '2012-02-31', '2011-02-29', '2012-04-31', 20121208, {}, '2012-12-08T00:00:00',
    '2027-01-01', '2026-12-09', '1919-12-31'].forEach((d) => assert.strictEqual(C.prossimo(d, '2026-12-08'), null, String(d)));
  assert.strictEqual(C.prossimo('2012-12-08', 'oggi'), null);
});
t('data di nascita di oggi o da meno di un anno (campo riempito per errore): non conta, mai «0 anni»', () => {
  ['2026-12-08', '2026-12-07', '2026-01-01', '2025-12-09', '2025-12-25'].forEach((d) => assert.strictEqual(C.prossimo(d, '2026-12-08'), null, d));
  const e = C.elenco([a('1', 'Nata', 'Oggi', '2026-12-08'), a('2', 'Nato', 'Ieri', '2025-12-09')], '2026-12-08', 30);
  assert.deepStrictEqual({ voci: e.voci.length, senzaData: e.senzaData, totale: e.totale }, { voci: 0, senzaData: 2, totale: 2 });
});
t('primo compleanno: chi compie 1 anno oggi conta; il 29 febbraio lo compie il 28 dell’anno dopo', () => {
  assert.deepStrictEqual(C.prossimo('2025-12-08', '2026-12-08'), { data: '2026-12-08', tra: 0, anni: 1 });
  assert.deepStrictEqual(C.prossimo('2025-12-01', '2026-12-08'), { data: '2027-12-01', tra: 358, anni: 2 });
  assert.deepStrictEqual(C.prossimo('2024-02-29', '2025-02-28'), { data: '2025-02-28', tra: 0, anni: 1 });
  assert.strictEqual(C.prossimo('2024-02-29', '2025-02-27'), null);
});

/* ---- elenco ---- */
const SQUADRA = [
  a('1', 'Bianca', 'Prova', '2012-12-08'), a('2', 'Aldo', 'Esempio', '2010-12-08', 'Under 17 M'), a('3', 'Carla', 'Finta', '2013-12-09'),
  a('4', 'Dora', 'Inventata', '2011-12-15'), a('5', 'Elia', 'Test', '2011-12-16'), a('6', 'Fabio', 'Lontano', '2011-01-07'),
  a('7', 'Gaia', 'Senzadata', ''), a('8', 'Ivo', 'Sbagliato', '2012-02-31'), a('9', 'Lia', 'Trenta', '2012-01-07')
];
t('elenco a 7 giorni: oggi e i 7 giorni dopo, estremo compreso; ordine per giorno e poi per nome', () => {
  const e = C.elenco(SQUADRA, '2026-12-08', 7);
  assert.deepStrictEqual(nomi(e.voci), ['Aldo Esempio', 'Bianca Prova', 'Carla Finta', 'Dora Inventata']);
  assert.deepStrictEqual(e.voci.map((v) => v.tra), [0, 0, 1, 7]);
});
t('elenco a 30 giorni: passa l’anno; chi è a 31 giorni resta fuori', () => {
  const e = C.elenco(SQUADRA, '2026-12-08', 30);
  assert.deepStrictEqual(nomi(e.voci), ['Aldo Esempio', 'Bianca Prova', 'Carla Finta', 'Dora Inventata', 'Elia Test', 'Fabio Lontano', 'Lia Trenta']);
  assert.strictEqual(C.elenco([a('x', 'A', 'B', '2012-01-08')], '2026-12-08', 30).voci.length, 0);
});
t('chi non ha la data (o ce l’ha sbagliata) non compare, ma viene contato', () => {
  const e = C.elenco(SQUADRA, '2026-12-08', 30);
  assert.strictEqual(e.senzaData, 2);
  assert.strictEqual(e.totale, 9);
});
t('elenco vuoto, senza atleti o con valori strani: nessun errore', () => {
  assert.deepStrictEqual(C.elenco([], '2026-12-08', 30), { voci: [], senzaData: 0, totale: 0 });
  assert.deepStrictEqual(C.elenco(undefined, '2026-12-08', 30), { voci: [], senzaData: 0, totale: 0 });
  assert.strictEqual(C.elenco([null, {}, { nome: 'Solo' }], '2026-12-08', 30).senzaData, 2);
});
t('categoria mancante o non testo: stringa vuota; spazi doppi nel nome tolti', () => {
  const v = C.elenco([{ uid: 'u1', nome: ' Anna  Maria ', cognome: ' Prova ', dataNascita: '2012-12-08', categoria: ['x'] }], '2026-12-08', 7).voci[0];
  assert.deepStrictEqual({ id: v.id, nome: v.nome, categoria: v.categoria }, { id: 'u1', nome: 'Anna Maria Prova', categoria: '' });
});
t('testi: giorno esteso, quando, anni', () => {
  assert.strictEqual(C.giornoEsteso('2026-12-08'), 'martedì 8 dicembre');
  assert.strictEqual(C.giornoEsteso('2027-01-03'), 'domenica 3 gennaio');
  assert.deepStrictEqual([0, 1, 5].map(C.quando), ['oggi', 'domani', 'tra 5 giorni']);
  assert.deepStrictEqual([1, 14].map(C.anniTesto), ['1 anno', '14 anni']);
});
t('oggi in Italia: alle 23:30 UTC del 7 dicembre a Roma è già l’8', () => {
  assert.strictEqual(C.oggiRoma(new Date('2026-12-07T23:30:00Z')), '2026-12-08');
  assert.strictEqual(C.oggiRoma(new Date('2026-06-30T22:30:00Z')), '2026-07-01');   // ora legale
  assert.strictEqual(C.oggiRoma(new Date('2026-12-08T06:00:00Z')), K.oggiRoma(new Date('2026-12-08T06:00:00Z')));
});

/* ---- destinatario ---- */
t('destinatario: un solo indirizzo valido, altrimenti niente', () => {
  assert.strictEqual(K.destinatario(' Societa@Example.com '), 'societa@example.com');
  [undefined, '', 'societa', 'a@b', 'a@b.it, c@d.it', 'a@b.it;c@d.it', 'a b@c.it'].forEach((x) => assert.strictEqual(K.destinatario(x), null, String(x)));
});

/* ---- unione delle due schede ---- */
t('la data di nascita arriva da atletiDati, nome e categoria da atleti (che vince)', () => {
  const s = K.unisci([{ id: '1', nome: 'Bianca', cognome: 'Prova', categoria: 'Under 14 F' }, { id: '2', nome: 'Senza', cognome: 'Dati' }],
    [{ id: '1', dataNascita: '2012-12-08', categoria: 'vecchia' }, { id: '99', dataNascita: '2012-12-08' }]);
  assert.strictEqual(s.length, 2);   // una scheda riservata senza atleta non crea un atleta
  assert.deepStrictEqual(s[0], { id: '1', dataNascita: '2012-12-08', categoria: 'Under 14 F', nome: 'Bianca', cognome: 'Prova' });
  assert.strictEqual(s[1].dataNascita, undefined);
});
t('due date diverse: vale quella dell’anagrafica riservata, non la vecchia rimasta in atleti', () => {
  const s = K.unisci([{ id: '1', nome: 'A', cognome: 'B', dataNascita: '2012-01-01' }], [{ id: '1', dataNascita: '2012-12-08' }]);
  assert.strictEqual(s[0].dataNascita, '2012-12-08');
  assert.strictEqual(K.unisci([{ id: '1', dataNascita: '2012-01-01' }], [{ id: '1', dataNascita: '' }])[0].dataNascita, '2012-01-01');
});

/* ---- mail ---- */
const calc = K.calcola(SQUADRA, '2026-12-08');
t('calcola: oggi e i 7 giorni dopo separati', () => {
  assert.deepStrictEqual(nomi(calc.oggi), ['Aldo Esempio', 'Bianca Prova']);
  assert.deepStrictEqual(nomi(calc.prossimi), ['Carla Finta', 'Dora Inventata']);
  assert.strictEqual(calc.senzaData, 2);
});
t('mail: nome, anni e categoria di chi compie gli anni oggi; sotto i 7 giorni dopo con il giorno', () => {
  const m = K.componiEmail(calc, 'https://www.victorvolley.it/');
  ['Aldo Esempio: 16 anni (Under 17 M)', 'Bianca Prova: 14 anni (Under 14 F)', 'Nei prossimi 7 giorni:', 'Carla Finta: 13 anni (Under 14 F), mercoledì 9 dicembre',
    'Dora Inventata: 15 anni (Under 14 F), martedì 15 dicembre', 'https://www.victorvolley.it/admin'].forEach((x) => assert.ok(m.text.includes(x), x));
  ['Aldo Esempio', 'compie 16 anni', 'Under 17 M', 'Nei prossimi 7 giorni', 'mercoledì 9 dicembre (domani)', 'tra 7 giorni'].forEach((x) => assert.ok(m.html.includes(x), x));
  assert.ok(m.text.indexOf('Bianca Prova') < m.text.indexOf('Nei prossimi'));
  assert.ok(!m.text.includes('Elia') && !m.html.includes('Elia'));   // a 8 giorni: fuori
});
t('mail: nessun nome nell’oggetto né nella riga di anteprima', () => {
  const m = K.componiEmail(calc, 'https://www.victorvolley.it');
  assert.strictEqual(m.subject, 'Victor Volley — oggi 2 compleanni');
  assert.strictEqual(K.componiEmail(K.calcola([SQUADRA[0]], '2026-12-08'), 'https://x.it').subject, 'Victor Volley — oggi 1 compleanno');
  const anteprima = /<div style="display:none[^>]*>([^<]*)<\/div>/.exec(m.html)[1];
  ['Aldo', 'Esempio', 'Bianca', 'Prova'].forEach((x) => { assert.ok(!m.subject.includes(x)); assert.ok(!anteprima.includes(x)); });
});
t('mail senza compleanni nei 7 giorni dopo: niente titolo vuoto', () => {
  const m = K.componiEmail(K.calcola([SQUADRA[0]], '2026-12-08'), 'https://x.it');
  assert.ok(!m.text.includes('Nei prossimi') && !m.html.includes('Nei prossimi'));
  assert.ok(m.text.includes('Oggi compie gli anni:'));
});
t('mail: nomi e categorie con caratteri HTML vengono neutralizzati', () => {
  const m = K.componiEmail(K.calcola([a('1', '<b>Bia</b>', 'O\'Prova & "Co"', '2012-12-08', '<script>x</script>'), a('2', '<i>Do</i>', 'P', '2012-12-10', '<u>c</u>')], '2026-12-08'), 'https://x.it');
  ['<b>Bia', '<script>', '<i>Do', '<u>c'].forEach((x) => assert.ok(!m.html.includes(x), x));
  assert.ok(m.html.includes('&lt;b&gt;Bia&lt;/b&gt; O&#39;Prova &amp; &quot;Co&quot;'));
  assert.ok(m.html.includes('&lt;script&gt;x&lt;/script&gt;'));
});

/* ---- il passo dentro il giro dei promemoria: Firestore finto, invio finto ---- */
function finto(atleti, riservati, iniziali) {
  const inviati = new Map(Object.entries(iniziali || {}));
  const scritture = [], campiChiesti = [];
  const snap = (arr) => ({ docs: arr.map((x) => { const { id, ...resto } = x; return { id, data: () => resto }; }) });
  return {
    inviati, scritture, campiChiesti,
    collection(nome) {
      if (nome === 'atleti') return { get: async () => snap(atleti) };
      /* solo select(): una get() dell'intera anagrafica riservata fa fallire le prove. Come Firestore, dà i soli campi chiesti. */
      if (nome === 'atletiDati') return { select: (...campi) => { campiChiesti.push(campi); return { get: async () => snap(riservati.map((r) => { const o = { id: r.id }; campi.forEach((c) => { if (c in r) o[c] = r[c]; }); return o; })) }; } };
      if (nome === 'promemoriaInviati') return { doc: (id) => ({ get: async () => ({ exists: inviati.has(id) }), set: async (v) => { inviati.set(id, v); scritture.push({ id, v }); } }) };
      throw new Error('collezione non prevista: ' + nome);
    }
  };
}
const PUB = SQUADRA.map(({ id, nome, cognome, categoria }) => ({ id, nome, cognome, categoria }));
const RIS = SQUADRA.map(({ id, dataNascita }) => ({ id, dataNascita }));
const CFG = { apiKey: 'k', from: 'da@example.com', fromName: 'ASD', site: 'https://www.victorvolley.it' };
const TO = 'societa@example.com';
function giro(db, oggi, extra) {
  const spedite = [];
  return K.eseguiCompleanni(Object.assign({ db, cfg: CFG, oggi, dry: false, to: TO, invia: async (cfg, dest, msg) => { spedite.push({ dest, msg }); } }, extra || {}))
    .then((r) => ({ r, spedite }));
}
const senzaNomi = (o) => { const s = JSON.stringify(o); SQUADRA.forEach((x) => { assert.ok(!s.includes(x.nome), x.nome); assert.ok(!s.includes(x.cognome), x.cognome); }); assert.ok(!s.includes(TO)); };

t('giorno con compleanni: una mail al destinatario e un documento senza nomi', async () => {
  const db = finto(PUB, RIS);
  const { r, spedite } = await giro(db, '2026-12-08');
  assert.deepStrictEqual(r, { oggi: 2, prossimi7: 2, senzaData: 2, atleti: 9, destinatario: 's***@e***.com', inviata: true, giaInviata: false });
  assert.strictEqual(spedite.length, 1);
  assert.deepStrictEqual(spedite[0].dest, { email: TO });
  assert.ok(spedite[0].msg.text.includes('Bianca Prova'));
  assert.strictEqual(db.scritture.length, 1);
  assert.ok(/^compleanni_2026-12-08__[0-9a-f]{12}$/.test(db.scritture[0].id));
  assert.deepStrictEqual(Object.keys(db.scritture[0].v).sort(), ['chiave', 'destinatario', 'giorno', 'inviatoIl', 'quanti', 'tipo']);
  senzaNomi(r); senzaNomi(db.scritture);
});
t('lo stesso giorno, secondo giro: nessuna seconda mail', async () => {
  const db = finto(PUB, RIS);
  await giro(db, '2026-12-08');
  const { r, spedite } = await giro(db, '2026-12-08');
  assert.strictEqual(spedite.length, 0);
  assert.strictEqual(r.inviata, false);
  assert.strictEqual(r.giaInviata, true);
  assert.strictEqual(db.scritture.length, 1);
});
t('il giorno dopo si riparte: mail nuova, chiave nuova', async () => {
  const db = finto(PUB, RIS);
  await giro(db, '2026-12-08');
  const { r, spedite } = await giro(db, '2026-12-09');
  assert.strictEqual(spedite.length, 1);
  assert.strictEqual(r.oggi, 1);
  assert.strictEqual(db.scritture.length, 2);
  assert.notStrictEqual(db.scritture[0].id, db.scritture[1].id);
});
t('giorno senza compleanni (anche se ce ne sono nei 7 dopo): niente mail, niente scrittura', async () => {
  const db = finto(PUB, RIS);
  const { r, spedite } = await giro(db, '2026-12-10');
  assert.deepStrictEqual([r.oggi, r.prossimi7, r.inviata, spedite.length, db.scritture.length], [0, 2, false, 0, 0]);
});
t('COMPLEANNI_TO mancante o sbagliata: skipped, e Firestore non viene nemmeno letto', async () => {
  const db = { collection() { throw new Error('non doveva leggere'); } };
  for (const to of [undefined, '', 'non-un-indirizzo', 'a@b.it, c@d.it']) {
    const { r, spedite } = await giro(db, '2026-12-08', { to });
    assert.deepStrictEqual(r, { skipped: 'COMPLEANNI_TO non configurata' });
    assert.strictEqual(spedite.length, 0);
  }
});
t('prova a secco (?dry=1): solo numeri, nessuna mail, nessuna scrittura, nessun nome', async () => {
  const db = finto(PUB, RIS);
  const { r, spedite } = await giro(db, '2026-12-08', { dry: true });
  assert.deepStrictEqual(r, { oggi: 2, prossimi7: 2, senzaData: 2, atleti: 9, destinatario: 's***@e***.com', inviata: false, giaInviata: false, dry: true });
  assert.strictEqual(spedite.length, 0);
  assert.strictEqual(db.scritture.length, 0);
  senzaNomi(r);
});
t('se l’invio fallisce: errore verso chi chiama e NESSUN documento (il giro dopo riprova)', async () => {
  const db = finto(PUB, RIS);
  await assert.rejects(K.eseguiCompleanni({ db, cfg: CFG, oggi: '2026-12-08', dry: false, to: TO, invia: async () => { throw new Error('Brevo 500'); } }), /Brevo 500/);
  assert.strictEqual(db.scritture.length, 0);
  const { spedite } = await giro(db, '2026-12-08');
  assert.strictEqual(spedite.length, 1);
});
t('29 febbraio dentro il giro: il 28/02/2027 parte la mail, il 28/02/2028 no e il 29 sì', async () => {
  const pub = [{ id: 'b', nome: 'Bisesto', cognome: 'Prova', categoria: 'Under 16 F' }], ris = [{ id: 'b', dataNascita: '2012-02-29' }];
  assert.strictEqual((await giro(finto(pub, ris), '2027-02-28')).spedite.length, 1);
  assert.strictEqual((await giro(finto(pub, ris), '2028-02-28')).spedite.length, 0);
  assert.strictEqual((await giro(finto(pub, ris), '2028-02-29')).spedite.length, 1);
  assert.strictEqual((await giro(finto(pub, ris), '2027-03-01')).spedite.length, 0);
});
t('atleta con la data solo nella scheda delle famiglie (dato vecchio): vale lo stesso', async () => {
  const { r } = await giro(finto([{ id: 'v', nome: 'Vecchio', cognome: 'Dato', dataNascita: '2012-12-08' }], []), '2026-12-08');
  assert.strictEqual(r.oggi, 1);
});
t('dall’anagrafica riservata il server chiede solo la data di nascita, e il resto non entra nelle schede', async () => {
  const db = finto([{ id: 'r', nome: 'Rita', cognome: 'Riservata', categoria: 'Under 14 F' }], [{ id: 'r', dataNascita: '2012-12-08', codiceFiscale: 'CFRISERVATO', note: 'nota medica' }]);
  const { r, spedite } = await giro(db, '2026-12-08');
  assert.deepStrictEqual(db.campiChiesti, [['dataNascita']]);
  assert.strictEqual(r.oggi, 1);
  assert.ok(!JSON.stringify(spedite).includes('CFRISERVATO') && !JSON.stringify(spedite).includes('nota medica'));
  const s = K.unisci([{ id: 'r', nome: 'Rita' }], [{ id: 'r', dataNascita: '2012-12-08', codiceFiscale: 'CFRISERVATO' }]);
  assert.deepStrictEqual(s, [{ id: 'r', nome: 'Rita', dataNascita: '2012-12-08' }]);
});
t('atleta senza nome né cognome: nella mail compare «Senza nome», mai un nome vuoto', async () => {
  const m = K.componiEmail(K.calcola([a('1', '', '', '2012-12-08'), a('2', '  ', undefined, '2012-12-10')], '2026-12-08'), 'https://x.it');
  assert.ok(m.text.includes('- Senza nome: 14 anni'), m.text);
  assert.ok(!m.text.includes('- : ') && !m.html.includes('<strong></strong>'));
  assert.strictEqual((m.html.match(/<strong>Senza nome<\/strong>/g) || []).length, 2);
});

/* ---- il prossimo compleanno oltre i 7 giorni (la catena delle mail) ---- */
t('nessuno nei 7 giorni ma uno fra 20: la mail dice chi è il prossimo, con giorno e distanza', () => {
  const c = K.calcola([a('1', 'Bianca', 'Prova', '2012-12-08', 'U14'), a('2', 'Elia', 'Test', '2011-12-28', 'U17'), a('3', 'Fabio', 'Dopo', '2010-01-15')], '2026-12-08');
  assert.deepStrictEqual([nomi(c.prossimi), nomi(c.successivo), c.successivo[0].tra], [[], ['Elia Test'], 20]);
  const m = K.componiEmail(c, 'https://x.it');
  assert.ok(m.text.includes('Prossimo compleanno:') && m.text.includes('- Elia Test: 15 anni (U17), lunedì 28 dicembre — tra 20 giorni'), m.text);
  assert.ok(m.html.includes('>Prossimo compleanno</h2>') && m.html.includes('lunedì 28 dicembre (tra 20 giorni)'));
  assert.ok(!m.text.includes('Fabio') && !m.html.includes('Fabio') && !m.text.includes('Nei prossimi 7'));
});
t('se nei 7 giorni c’è qualcuno, la riga del «prossimo» non compare (c’è già l’elenco)', () => {
  assert.deepStrictEqual(calc.successivo, []);
  const m = K.componiEmail(calc, 'https://x.it');
  assert.ok(!m.text.includes('Prossimo compleanno') && !m.html.includes('Prossimo compleanno') && !m.html.includes('Prossimi compleanni'));
});
t('più atleti lo stesso giorno: tutti, in ordine di nome', () => {
  const c = K.calcola([a('1', 'Bianca', 'Prova', '2012-12-08'), a('2', 'Zeno', 'Due', '2011-02-03'), a('3', 'Anna', 'Uno', '2013-02-03'), a('4', 'Tardi', 'Poi', '2012-03-01')], '2026-12-08');
  assert.deepStrictEqual(nomi(c.successivo), ['Anna Uno', 'Zeno Due']);
  const m = K.componiEmail(c, 'https://x.it');
  assert.ok(m.text.includes('Prossimi compleanni:') && m.html.includes('>Prossimi compleanni</h2>') && !m.text.includes('Tardi'));
});
t('nessun altro in tutto l’anno: niente riga (chi compie gli anni oggi non è il prossimo di se stesso)', () => {
  const c = K.calcola([a('1', 'Bianca', 'Prova', '2012-12-08'), a('2', 'Gaia', 'Senzadata', '')], '2026-12-08');
  assert.deepStrictEqual(c.successivo, []);
  const m = K.componiEmail(c, 'https://x.it');
  assert.ok(!m.text.includes('Prossim') && !m.html.includes('Prossim'));
  const due = K.calcola([a('1', 'Bianca', 'Prova', '2012-12-08'), a('2', 'Aldo', 'Esempio', '2010-12-08')], '2026-12-08');
  assert.deepStrictEqual([due.oggi.length, due.successivo.length], [2, 0]);
});
t('a cavallo di fine anno: il prossimo è a gennaio, con gli anni che compie nel nuovo anno', () => {
  const c = K.calcola([a('1', 'Bianca', 'Prova', '2012-12-20'), a('2', 'Carla', 'Finta', '2013-01-10', '')], '2026-12-20');
  assert.deepStrictEqual([nomi(c.successivo), c.successivo[0].data, c.successivo[0].tra, c.successivo[0].anni], [['Carla Finta'], '2027-01-10', 21, 14]);
  assert.ok(K.componiEmail(c, 'https://x.it').text.includes('- Carla Finta: 14 anni, domenica 10 gennaio — tra 21 giorni'));
  const lontano = K.calcola([a('1', 'Bianca', 'Prova', '2012-12-20'), a('2', 'Ieri', 'Nato', '2011-12-19')], '2026-12-20');
  assert.deepStrictEqual([nomi(lontano.successivo), lontano.successivo[0].tra], [['Ieri Nato'], 364]);
});
t('29 febbraio: in un anno non bisestile il prossimo è il 28 febbraio, in uno bisestile il 29', () => {
  const s = [a('1', 'Bianca', 'Prova', '2012-01-10'), a('2', 'Leo', 'Bisesto', '2012-02-29')];
  const n = K.calcola(s, '2027-01-10'), b = K.calcola(s, '2028-01-10');
  assert.deepStrictEqual([n.successivo[0].data, n.successivo[0].tra, n.successivo[0].anni], ['2027-02-28', 49, 15]);
  assert.deepStrictEqual([b.successivo[0].data, b.successivo[0].tra, b.successivo[0].anni], ['2028-02-29', 50, 16]);
});
t('il prossimo oltre i 7 giorni non cambia quando parte la mail né i numeri del riepilogo', async () => {
  const db = finto([a('1', 'Solo', 'Lontano', '2012-12-28')], []);
  const spedite = [];
  const r = await K.eseguiCompleanni({ db, cfg: CFG, oggi: '2026-12-08', dry: false, to: 'societa@example.com', invia: async (c, d, m) => { spedite.push(m); } });
  assert.deepStrictEqual([r.oggi, r.prossimi7, r.inviata, spedite.length, Object.keys(r).sort().join()], [0, 0, false, 0, 'atleti,destinatario,giaInviata,inviata,oggi,prossimi7,senzaData']);
});

/* ---- il giro dei promemoria non dipende dai compleanni ---- */
t('api/promemoria.js carica i compleanni solo dentro il suo try/catch e non scrive l’indirizzo nel codice', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'api', 'promemoria.js'), 'utf8');
  const testa = src.slice(0, src.indexOf('module.exports'));
  assert.ok(!/^const .*require\('\.\/_compleanni'\)/m.test(src), 'niente require in cima al file');
  assert.ok(/try \{\s*return await require\('\.\/_compleanni'\)/.test(testa));
  assert.ok(src.includes('process.env.COMPLEANNI_TO'));
  ['api/promemoria.js', 'api/_compleanni.js', 'js/admin/compleanni-calc.js'].forEach((f) => {
    /* ammessi solo gli indirizzi pubblici della società già presenti nei commenti e nel piè di pagina */
    const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/victorvolley@libero\.it|[a-z]+@victorvolley\.it/g, '');
    assert.ok(!/[a-z0-9._-]+@[a-z0-9-]+\.(com|it)/i.test(s), 'indirizzo scritto in ' + f);
  });
});
t('vercel.json: il file del conto è allegato alla funzione promemoria', () => {
  const v = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
  assert.ok(String((v.functions['api/promemoria.js'] || {}).includeFiles).includes('js/admin/compleanni-calc.js'));
});

Promise.all(attese).then(() => {
  if (process.exitCode) console.error('\nCollaudo compleanni: PROBLEMI (vedi sopra).');
  else console.log('OK: ' + passed + ' verifiche sui compleanni (giorni, 29 febbraio, fine anno, mail, doppio invio, prova a secco).');
});
