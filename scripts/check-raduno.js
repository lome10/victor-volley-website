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
const handler = require('../api/sitemap');

const chiama = async (query, method) => {
  const r = { h: {} };
  const res = { setHeader: (k, v) => { r.h[k] = v; }, status: (n) => { r.stato = n; return res; }, json: (o) => { r.corpo = o; return res; } };
  await handler({ method: method || 'GET', headers: {}, query: Object.assign({ raduno: '1' }, query) }, res);
  return r;
};
const DOC = {
  versione: 7, formula: 3, titolo: 'Raduno Volley S3', quando: 'Domenica 27 dicembre, ore 18',
  segnapunti: 'SEGRETO-uid', c1: { a: 12, b: 9, sa: 1, sb: 0, stato: 'corso', chi: 'SEGRETO-uid' }, c2: { a: 25, b: 20, stato: 'finita' },
  c3: { a: -4, b: 'x', sa: 9, stato: 'SEGRETO' },
  n1: { casa: ' Società 1 ', ospite: 'Società 2', logoCasa: 'https://res.cloudinary.com/x/a.png', logoOspite: 'javascript:alert(1)', nota: 'SEGRETO' },
  n2: { casa: 'A', ospite: 'B', logoCasa: 'assets/squadre/x.png', logoOspite: 'https://altro.example/x.png' }
};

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
    assert.deepStrictEqual(r.corpo, { v: 7, set: 3, p: 15, tv: 2, c: [[12, 9, 1, 0, 1], [25, 20, 0, 0, 2], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]] });
    assert(JSON.stringify(r.corpo).length < 300);
    assert.strictEqual(r.h['CDN-Cache-Control'], 'public, s-maxage=2, stale-while-revalidate=10');
    assert.strictEqual(r.h['Cache-Control'], 'public, max-age=0, must-revalidate');   /* il browser non tiene copie sue */
  });
  await ok('nomi e loghi: solo i campi previsti, solo loghi del sito o di Cloudinary', async () => {
    const r = await chiama({ info: '7' });
    assert(!JSON.stringify(r.corpo).includes('SEGRETO'));
    assert.deepStrictEqual(r.corpo.campi[0], { casa: 'Società 1', ospite: 'Società 2', logoCasa: 'https://res.cloudinary.com/x/a.png', logoOspite: '' });
    assert.deepStrictEqual([r.corpo.campi[1].logoCasa, r.corpo.campi[1].logoOspite], ['/assets/squadre/x.png', '']);
    assert.strictEqual(r.h['CDN-Cache-Control'], 'public, s-maxage=86400');
  });
  await ok('versione diversa da quella letta: risposta data ma non tenuta a lungo', async () => {
    assert((await chiama({ info: '8' })).h['CDN-Cache-Control'].includes('s-maxage=2,'));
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
    for (const q of [{ x: '1' }, { info: 'abc' }, { info: '-1' }, { info: '01' }, { info: '1234567' }, { info: ['1', '2'] }, { raduno: '2' }]) assert.strictEqual((await chiama(q)).stato, 400);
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
  await ok('le pagine pubbliche non caricano il database, e l\'indirizzo sta solo in config.js', async () => {
    const r = path.join(__dirname, '..');
    for (const f of ['raduno.html', 'raduno-tv.html']) assert(!/firebase|db\.js|data\.js/.test(fs.readFileSync(path.join(r, f), 'utf8')), f);
    for (const f of ['dati.js', 'comune.js', 'tv.js', 'pubblico.js']) assert(!/\/api\/|firestore/.test(fs.readFileSync(path.join(r, 'js/raduno', f), 'utf8')), f);
  });
  console.log('OK: ' + n + ' controlli sul raduno S3.');
})().catch((e) => { console.log('ERRORE raduno: ' + e.message + '\n' + e.stack); process.exit(1); });
