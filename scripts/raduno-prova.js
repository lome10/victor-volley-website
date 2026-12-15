#!/usr/bin/env node
/**
 * Prova in locale del raduno S3 con punteggi FINTI:  node scripts/raduno-prova.js [porta]
 * Serve il sito e /api/raduno con la stessa logica di Vercel, ma con un documento inventato: nessun accesso al database.
 *
 *   /prova?set=3&giu=1&ferma=1&libero=4&lunghi=1&finita=2   cambia lo scenario (formula, database giu', punteggi fermi...)
 *   /prova                                                   torna a quello iniziale
 *   /prova?conta=1                                           quante richieste e quante letture ci sono state
 *
 * Con il segnapunti (/raduno-segna):  node scripts/raduno-prova.js --emulatore [porta]
 * Usa gli emulatori ufficiali di Firestore e degli accessi (progetto finto demo-vv) con le regole di firestore.rules.
 * La configurazione vera di Firebase viene SOSTITUITA mentre si serve la pagina: nei file del sito non c'e' traccia
 * dell'emulatore. Accessi finti: uno, due, quattro, cinque, sei, sette @prova.test (abilitati), tre@prova.test (non abilitato), password
 * prova-raduno. /prova?set=3 riscrive il documento dell'emulatore; /prova?vuoto=1 lo toglie (pannello da zero).
 * Pannello (/admin/raduno): capo@prova.test (dirigente), stessa password. I loghi caricati restano in memoria: niente Cloudinary.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const radice = path.join(__dirname, '..');
const EMULATORE = process.argv.includes('--emulatore');
const porta = +process.argv.find((a) => /^\d+$/.test(a)) || 4630;

if (EMULATORE && !process.env.FIRESTORE_EMULATOR_HOST) {
  const r = require('child_process').spawnSync('firebase emulators:exec --only firestore,auth --project demo-vv "node scripts/raduno-prova.js --emulatore ' + porta + '"', { stdio: 'inherit', shell: true, cwd: radice });
  process.exit(r.status === null ? 1 : r.status);
}

const L = require('../api/_raduno-logic');
const sitemap = require('../api/sitemap');

const PUNTI = [[7, 5], [11, 9], [14, 12], [6, 8], [10, 10], [13, 9]];
const SET = [[0, 0], [1, 0], [0, 1], [0, 0], [1, 1], [0, 0]];
const LUNGHI = ['Polisportiva Volley Santa Maria di Leuca', 'A.S.D. Pallavolo Volley Calimera', 'Salento Best Volley Taviano', 'Scuola di Pallavolo Serra dei Giardini', 'Olimpia S.B.V. Galatina'];
const caricati = [];      /* loghi caricati dal pannello durante la prova */
let scenario = {}, punti, letture = 0, richieste = 0, versione = 1, salva = async () => {};
async function da_capo(s) { scenario = s; punti = PUNTI.map((p) => p.slice()); versione++; await salva(); }

function documento() {
  const tre = scenario.set === '3';
  const d = { aperto: true, versione, formula: tre ? 3 : 1, titolo: 'Raduno Volley S3', quando: 'Domenica 27 dicembre, ore 18', squadre: {} };
  if (scenario.prossima) d.prossima = +scenario.prossima;
  for (let i = 0; i < 12; i++) {
    d.squadre['s' + (i + 1)] = {
      nome: scenario.lunghi ? LUNGHI[(Math.floor(i / 2) + i % 2) % LUNGHI.length] : 'Società ' + (i + 1),
      logo: ['', '/assets/raduno/non-esiste.webp', '/assets/squadre/cutrofiano-volley.png', '/assets/logo.png'][i % 4]
    };
  }
  for (let i = 0; i < 6; i++) {
    const n = i + 1, finita = +scenario.finita === n;
    /* A partita finita i set devono tornare: chi ha vinto ne ha 2. */
    const vinti = !tre ? [0, 0] : finita ? [2, SET[i][1]] : SET[i];
    d['c' + n] = { a: punti[i][0], b: punti[i][1], sa: vinti[0], sb: vinti[1], stato: finita ? 'finita' : 'corso', chi: '', nome: '', presa: 0, p: '', prima: null, f: {} };
    d['t' + n] = +scenario.libero === n ? [] : [
      { id: 'p' + n, casa: 's' + (i * 2 + 1), ospite: 's' + (i * 2 + 2) },
      { id: 'q' + n, casa: 's' + (i * 2 + 2), ospite: 's' + ((i * 2 + 2) % 12 + 1) }
    ];
  }
  return d;
}

/* Configurazione finta servita al posto di js/firebase-config.js quando si usano gli emulatori. */
let configFinta = '';
async function emulatori() {
  process.env.GCLOUD_PROJECT = 'demo-vv';
  const { initializeApp } = require('firebase-admin/app');
  const db = require('firebase-admin/firestore').getFirestore(initializeApp({ projectId: 'demo-vv' }));
  const fire = process.env.FIRESTORE_EMULATOR_HOST, accessi = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const accesso = async (nome) => (await fetch('http://' + accessi + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=finta', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: nome + '@prova.test', password: 'prova-raduno', returnSecureToken: true })
  }).then((x) => x.json())).localId;
  for (const [nome, attivo] of [['uno', true], ['due', true], ['tre', false], ['quattro', true], ['cinque', true], ['sei', true], ['sette', true]]) {
    await db.doc('raduniSegnapunti/' + await accesso(nome)).set({ nome: nome[0].toUpperCase() + nome.slice(1), attivo });
  }
  await db.doc('dirigenti/' + await accesso('capo')).set({ nome: 'Capo', cognome: 'Finto', email: 'capo@prova.test' });
  /* Una partita in calendario: da qui il pannello prende i loghi delle squadre che conosce gia'. */
  await db.doc('partite/m1').set({ id: 'm1', squadra_casa: 'Victor Volley', squadra_ospite: 'Cutrofiano Volley', logo_casa: 'assets/logo.png', logo_ospite: 'assets/squadre/cutrofiano-volley.png', data: '2026-11-01', ora: '18:30', stato: 'programmata', categoria: 'U14', stagione: '2026/2027' });
  const ref = db.doc('raduni/corrente');
  salva = () => scenario.vuoto ? ref.delete() : ref.set(documento());
  L.azzera(async () => { letture++; if (scenario.giu) throw new Error('database giu\' (finto)'); const s = await ref.get(); return s.exists ? s.data() : null; });
  configFinta = "firebase.initializeApp({apiKey:'finta',projectId:'demo-vv',authDomain:'demo-vv.test'});window.db=firebase.firestore();window.db.useEmulator('127.0.0.1'," + fire.split(':')[1] +
    ");if(typeof firebase.auth==='function'){window.auth=firebase.auth();window.auth.useEmulator('http://127.0.0.1:" + accessi.split(':')[1] + "',{disableWarnings:true});}";
  return ' http://127.0.0.1:' + fire.split(':')[1] + ' http://127.0.0.1:' + accessi.split(':')[1];
}

if (!EMULATORE) {
  L.azzera(async () => { letture++; if (scenario.giu) throw new Error('database giu\' (finto)'); return documento(); });
  setInterval(() => { if (!scenario.ferma) punti[Math.floor(Math.random() * 6)][Math.random() < 0.5 ? 0 : 1]++; }, 1500).unref();
}

const TIPI = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const regole = JSON.parse(fs.readFileSync(path.join(radice, 'vercel.json'), 'utf8')).headers;
const cspDi = (fonte) => regole.find((h) => h.source === fonte).headers.find((h) => h.key === 'Content-Security-Policy').value;
let csp = cspDi('/((?!admin).*)'), cspAdmin = cspDi('/admin/:path*');
/* Aggiunto in fondo a js/photodb.js: il caricamento va a questa prova e non a Cloudinary. */
const CARICA = "\n;window.PhotoDB.uploadImage=function(b){return fetch('/prova-logo',{method:'POST',body:b}).then(function(r){return r.text();}).then(function(u){return {secure_url:u};});};";

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/prova') {
    if (!u.searchParams.has('conta')) { await da_capo(Object.fromEntries(u.searchParams)); letture = richieste = 0; }
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ scenario, richieste, letture }));
  }
  if (u.pathname === '/api/raduno') {
    richieste++;
    res.status = (n) => { res.statusCode = n; return res; };
    res.json = (o) => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); };
    return sitemap({ method: req.method, headers: req.headers, query: Object.assign({ raduno: '1' }, Object.fromEntries(u.searchParams)) }, res);
  }
  if (configFinta && u.pathname === '/js/firebase-config.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(configFinta); }
  if (configFinta && u.pathname === '/prova-logo' && req.method === 'POST') {
    const pezzi = [];
    for await (const x of req) pezzi.push(x);
    return res.end('/assets/prova/' + caricati.push(Buffer.concat(pezzi)) + '.png');
  }
  const logo = /^\/assets\/prova\/(\d+)\.png$/.exec(u.pathname);
  if (logo && caricati[logo[1] - 1]) { res.setHeader('Content-Type', 'image/png'); return res.end(caricati[logo[1] - 1]); }
  if (configFinta && u.pathname === '/js/photodb.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(fs.readFileSync(path.join(radice, 'js/photodb.js'), 'utf8') + CARICA); }
  /* /admin/... e' una pagina sola, come su Vercel. Solo con gli emulatori: senza, userebbe il database vero. */
  const admin = /^\/admin(\/[a-z0-9-]+)*\/?$/.test(u.pathname);
  if (admin && !configFinta) { res.statusCode = 404; return res.end('Il pannello si prova solo con --emulatore'); }
  let f = path.join(radice, admin ? 'admin' : decodeURIComponent(u.pathname));
  if (!path.extname(f)) f += '.html';
  if (f === path.join(radice, 'admin.html') && !configFinta) { res.statusCode = 404; return res.end('404'); }
  if (!f.startsWith(radice + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.statusCode = 404; return res.end('404'); }
  res.setHeader('Content-Type', TIPI[path.extname(f)] || 'application/octet-stream');
  res.setHeader('Content-Security-Policy', admin ? cspAdmin : csp);
  res.end(fs.readFileSync(f));
});
(async () => {
  if (EMULATORE) {
    const finti = await emulatori();
    const chiudi = (c) => c.replace("connect-src 'self'", "connect-src 'self'" + finti).replace(/ https:\/\/\*\.(googleapis|firebaseio)\.com/g, '');
    csp = chiudi(csp); cspAdmin = chiudi(cspAdmin);
  }
  await da_capo({});
  server.listen(porta, '127.0.0.1', () => console.log('Prova con punteggi finti: http://127.0.0.1:' + porta + '/raduno-tv, /raduno' + (EMULATORE ? ', /raduno-segna, /admin/raduno' : '')));
})();
