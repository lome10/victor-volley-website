#!/usr/bin/env node
/**
 * Collaudo del raduno S3:  node scripts/check-raduno.js
 * Esegue api/sitemap.js (che smista /api/raduno) con una lettura finta: nessuna rete, nessun dato vero.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('../api/_raduno-logic');
const D = require('../js/raduno/dati');
const S = require('../js/raduno/segna-logica');
const handler = require('../api/sitemap');

const chiama = async (query, method) => {
  const r = { h: {} };
  const res = { setHeader: (k, v) => { r.h[k] = v; }, status: (n) => { r.stato = n; return res; }, json: (o) => { r.corpo = o; return res; } };
  await handler({ method: method || 'GET', headers: {}, query: Object.assign({ raduno: '1' }, query) }, res);
  return r;
};
const DOC = {
  versione: 7, formula: 3, titolo: 'Raduno Volley S3', quando: 'Domenica 27 dicembre, ore 18',
  segnapunti: 'SEGRETO-uid', c1: { a: 12, b: 9, sa: 1, sb: 0, stato: 'corso', chi: 'SEGRETO-uid', nome: 'SEGRETO', presa: 4, p: 'p9', f: { p1: [25, 1, 0, 0] } }, c2: { a: 25, b: 20, stato: 'finita' },
  c3: { a: -4, b: 'x', sa: 9, stato: 'SEGRETO' },
  squadre: {
    s1: { nome: ' Società 1 ', logo: 'https://res.cloudinary.com/x/a.png', nota: 'SEGRETO' }, s2: { nome: 'Società 2', logo: 'javascript:alert(1)' },
    s3: { nome: 'A', logo: 'assets/squadre/x.png' }, s4: { nome: 'B', logo: 'https://altro.example/x.png' }
  },
  t1: [{ id: 'p1', casa: 's3', ospite: 's4' }, { id: 'p9', casa: 's1', ospite: 's2' }], t2: [{ id: 'p2', casa: 's3', ospite: 's4' }],
  t3: [{ id: 'p3', casa: 'constructor', ospite: 's99' }], t4: 'x'
};

const V = '7-p9-p2-p3---';   /* versione e partita in corso: c2 non ha ancora p, vale la prima dell'elenco */
let n = 0;
const ok = async (nome, f) => { await f(); n++; };

(async () => {
  const zitto = console.error; console.error = () => {};
  const vero = Date.now; let adesso = 1e12; Date.now = () => adesso;
  let letture = 0, giu = false;
  const riparti = (doc) => { letture = 0; giu = false; adesso += 1e6; L.azzera(async () => { letture++; if (giu) throw new Error('giu'); return doc; }); };

  await ok('punteggi: solo numeri, piccoli, in CDN per pochi secondi', async () => {
    riparti(DOC);
    const r = await chiama({});
    assert.strictEqual(r.stato, 200);
    assert.deepStrictEqual(r.corpo, { v: V, set: 3, p: 15, tv: 2, c: [[12, 9, 1, 0, 1, 4], [25, 20, 0, 0, 2, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]] });
    assert(JSON.stringify(r.corpo).length < 300);
    assert.strictEqual(r.h['CDN-Cache-Control'], 'public, s-maxage=2, stale-while-revalidate=10');
    assert.strictEqual(r.h['Cache-Control'], 'public, max-age=0, must-revalidate');   /* il browser non tiene copie sue */
  });
  await ok('nomi e loghi: solo i campi previsti, solo loghi del sito o di Cloudinary', async () => {
    const r = await chiama({ info: V });
    assert(!JSON.stringify(r.corpo).includes('SEGRETO'));
    assert.deepStrictEqual(r.corpo.campi[0], { casa: 'Società 1', ospite: 'Società 2', logoCasa: 'https://res.cloudinary.com/x/a.png', logoOspite: '' });
    assert.deepStrictEqual([r.corpo.campi[1].logoCasa, r.corpo.campi[1].logoOspite], ['/assets/squadre/x.png', '']);
    assert.deepStrictEqual(r.corpo.campi[2], { casa: '', ospite: '', logoCasa: '', logoOspite: '' });
    assert.strictEqual(r.h['CDN-Cache-Control'], 'public, s-maxage=86400');
  });
  await ok('versione diversa da quella letta: risposta data ma non tenuta a lungo', async () => {
    assert((await chiama({ info: V.replace('7', '8') })).h['CDN-Cache-Control'].includes('s-maxage=2,'));
  });
  await ok('mille richieste insieme = una lettura', async () => {
    riparti(DOC);
    await Promise.all(Array.from({ length: 1000 }, () => chiama({})));
    assert.strictEqual(letture, 1);
    adesso += 2001; await chiama({});
    assert.strictEqual(letture, 2);
  });
  await ok('database giu\': si serve l\'ultima copia buona, senza insistere, e poi ci si riprende', async () => {
    riparti(DOC); await chiama({});
    giu = true; adesso += 5000;
    let r = await chiama({});
    assert.strictEqual(r.stato, 200); assert.strictEqual(r.corpo.fermo, 1); assert.strictEqual(r.corpo.c[0][0], 12);
    const prima = letture; await chiama({}); adesso += 1000; await chiama({});
    assert.strictEqual(letture, prima);
    giu = false; adesso += 5000;
    r = await chiama({});
    assert.strictEqual(r.corpo.fermo, undefined);
  });
  await ok('mai letto niente: errore breve e tenuto in CDN', async () => {
    riparti(DOC); giu = true;
    const r = await chiama({});
    assert.strictEqual(r.stato, 503); assert(r.h['CDN-Cache-Control'].includes('s-maxage=3'));
  });
  await ok('nessun raduno', async () => { riparti(null); assert.strictEqual((await chiama({})).stato, 404); });
  await ok('parametri inventati rifiutati senza leggere', async () => {
    riparti(DOC);
    for (const q of [{ x: '1' }, { info: 'abc' }, { info: '7' }, { info: '-1------' }, { info: '01------' }, { info: '1234567------' }, { info: '7-P------' }, { info: '7-123456789-----' }, { info: ['1', '2'] }, { raduno: '2' }]) assert.strictEqual((await chiama(q)).stato, 400);
    assert.strictEqual((await chiama({}, 'POST')).stato, 405);
    assert.strictEqual(letture, 0);
  });
  await ok('intervallo deciso dal documento, entro limiti sani', async () => {
    for (const [v, atteso] of [[60, 60], [1, 15], [9999, 15], ['30', 15], [undefined, 15]]) assert.strictEqual(L.punti({ prossima: v }).p, atteso);
  });
  Date.now = vero; console.error = zitto;

  await ok('attesa dei telefoni: intervallo della risposta, scarto casuale, riserva', async () => {
    assert.deepStrictEqual([D.attesa('p', { p: 15 }, 0, 0), D.attesa('p', { p: 15 }, 0, 1)], [15000, 18750]);
    assert.strictEqual(D.attesa('p', { p: 60 }, 0, 0), 60000);
    assert.strictEqual(D.attesa('p', null, 0, 0), 15000);
    assert.strictEqual(D.attesa('p', { p: 0 }, 0, 0), 15000);
    assert.strictEqual(D.attesa('tv', { tv: 2 }, 0, 1), 2000);
    assert.strictEqual(D.attesa('segna', { p: 15, tv: 2 }, 0, 1), 5000);
  });
  await ok('attesa dopo gli errori: cresce e si ferma, mai sotto l\'intervallo', async () => {
    const a = [1, 2, 3, 4, 9].map((e) => D.attesa('p', { p: 15 }, e, 0));
    assert.deepStrictEqual(a, [30000, 60000, 120000, 120000, 120000]);
    assert.strictEqual(D.attesa('p', { p: 300 }, 3, 0), 300000);
    assert.strictEqual(D.attesa('tv', { tv: 2 }, 9, 0), 15000);
  });
  await ok('una risposta strana non cancella i punteggi', async () => {
    assert(D.valida(L.punti(DOC)));
    for (const r of [null, {}, { c: [] }, { c: Array(6).fill([1, 2]) }, { c: Array(6).fill(['1', 0, 0, 0, 0]) }]) assert(!D.valida(r));
  });
  const vuoto = { a: 0, b: 0, sa: 0, sb: 0, stato: 'attesa', chi: '', nome: '', presa: 0, p: '', prima: null, f: {} };
  const T = [{ id: 'p1' }, { id: 'p2' }];
  await ok('segnapunti: punti tra 0 e 99, un campo nuovo a ogni azione', async () => {
    const c = S.prendi(vuoto, 'u', 'Uno', T);
    assert.deepStrictEqual([c.chi, c.presa, c.p, vuoto.presa], ['u', 1, 'p1', 0]);
    assert.strictEqual(S.punto(c, 'a', -1), c);
    assert.deepStrictEqual([S.punto(c, 'a', 1).a, S.punto(c, 'a', 1).stato, c.a], [1, 'corso', 0]);
    const pieno = Object.assign({}, c, { a: 99 }); assert.strictEqual(S.punto(pieno, 'a', 1), pieno);
  });
  await ok('set unico: fine, riapri, partita dopo', async () => {
    const c = Object.assign(S.prendi(vuoto, 'u', 'Uno', T), { a: 10, b: 10, stato: 'corso' });
    const f = S.fine(c, 1);
    assert.deepStrictEqual([f.stato, f.a, f.sa, f.sb], ['finita', 10, 0, 0]);
    assert.strictEqual(S.punto(f, 'a', 1), f);
    assert(S.uguali(S.riapri(f), c));
    const d = S.inizia(f, S.prossima(f, T));
    assert.deepStrictEqual([d.p, d.a, d.b, d.stato, d.prima, d.f], ['p2', 0, 0, 'attesa', null, { p1: [10, 10, 0, 0] }]);
    assert.strictEqual(S.prossima(d, T), ''); assert.strictEqual(S.inizia(c, 'p2'), c);
  });
  await ok('segnapunti: i nomi vengono dallo stesso documento del punteggio', async () => {
    assert.deepStrictEqual(S.nomi(DOC, 1, 'p9'), { p: 'p9', casa: ' Società 1 ', ospite: 'Società 2' });
    assert.deepStrictEqual(S.nomi(DOC, 1, 'zz'), { p: 'zz', casa: '', ospite: '' });
  });
  await ok('meglio dei 3: mai chiuso in parita\', a due set finisce, riapri rimette punti e set', async () => {
    let c = Object.assign(S.prendi(vuoto, 'u', 'Uno', T), { a: 15, b: 15, stato: 'corso' });
    assert.strictEqual(S.fine(c, 3), c); assert.strictEqual(S.fondo(c, 3, true).tasto, 'Ho capito');
    c = S.punto(c, 'b', 1);
    const s1 = S.fine(c, 3);
    assert.deepStrictEqual([s1.a, s1.b, s1.sa, s1.sb, s1.stato], [0, 0, 0, 1, 'corso']);
    assert.strictEqual(S.fondo(s1, 3, false).tasto, 'Riapri il set chiuso');
    assert.deepStrictEqual([S.riapri(s1).a, S.riapri(s1).b, S.riapri(s1).sb], [15, 16, 0]);
    const dopo = S.punto(s1, 'b', 1);
    assert.strictEqual(dopo.prima, null); assert.strictEqual(S.puoRiaprire(S.punto(dopo, 'b', -1)), false);
    const f = S.fine(dopo, 3);
    assert.deepStrictEqual([f.stato, f.sa, f.sb, f.b], ['finita', 0, 2, 1]);
    assert.strictEqual(S.fondo(f, 3, false).avviso, 'Partita finita, set 0-2');
    assert.deepStrictEqual([S.riapri(f).stato, S.riapri(f).sb, S.riapri(f).b], ['corso', 1, 1]);
  });
  await ok('la lettura vera passa da _firebase con un account di servizio (finto, nessuna rete)', async () => {
    const { privateKey } = require('crypto').generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    const prima = process.env.FIREBASE_SERVICE_ACCOUNT;
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: 'demo-vv', client_email: 'x@demo-vv.iam.gserviceaccount.com', private_key: privateKey });
    const { DocumentReference } = require('firebase-admin/firestore');
    const get = DocumentReference.prototype.get; let percorso = '';
    DocumentReference.prototype.get = async function () { percorso = this.path; return { exists: true, data: () => DOC }; };
    try {
      const via = require.resolve('../api/_raduno-logic'); delete require.cache[via];
      const res = { setHeader() {}, status(x) { res.stato = x; return res; }, json() { return res; } };
      await require(via).gestisci({ method: 'GET', headers: {}, query: { raduno: '1' } }, res);
      assert.deepStrictEqual([res.stato, percorso], [200, 'raduni/corrente']);
    } finally {
      DocumentReference.prototype.get = get;
      if (prima === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT; else process.env.FIREBASE_SERVICE_ACCOUNT = prima;
    }
  });
  await ok('le pagine pubbliche non caricano il database, e l\'indirizzo sta solo in config.js', async () => {
    const r = path.join(__dirname, '..');
    for (const f of ['raduno.html', 'raduno-tv.html']) assert(!/firebase|db\.js|data\.js/.test(fs.readFileSync(path.join(r, f), 'utf8')), f);
    for (const f of ['dati.js', 'comune.js', 'tv.js', 'pubblico.js', 'segna-logica.js']) assert(!/\/api\/|firestore/.test(fs.readFileSync(path.join(r, 'js/raduno', f), 'utf8')), f);
    for (const f of ['js/raduno/segna.js', 'raduno-segna.html', 'js/firebase-config.js']) assert(!/emulat|onSnapshot/i.test(fs.readFileSync(path.join(r, f), 'utf8')), f);
  });
  console.log('OK: ' + n + ' controlli sul raduno S3.');
})().catch((e) => { console.log('ERRORE raduno: ' + e.message + '\n' + e.stack); process.exit(1); });
