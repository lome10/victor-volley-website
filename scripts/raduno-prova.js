#!/usr/bin/env node
/**
 * Prova in locale del raduno S3 con punteggi FINTI:  node scripts/raduno-prova.js [porta]
 * Serve il sito e /api/raduno con la stessa logica di Vercel, ma con un documento inventato: nessun accesso al database.
 *
 *   /prova?set=3&giu=1&ferma=1&libero=4&lunghi=1&finita=2   cambia lo scenario (formula, database giu', punteggi fermi...)
 *   /prova                                                   torna a quello iniziale
 *   /prova?conta=1                                           quante richieste e quante letture ci sono state
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const radice = path.join(__dirname, '..');
const L = require('../api/_raduno-logic');
const sitemap = require('../api/sitemap');

const PUNTI = [[7, 5], [11, 9], [14, 12], [6, 8], [10, 10], [13, 9]];
const SET = [[0, 0], [1, 0], [0, 1], [0, 0], [1, 1], [0, 0]];
const LUNGHI = ['A.S.D. Pallavolo Volley Calimera', 'Salento Best Volley Taviano', 'Scuola di Pallavolo Serra dei Giardini', 'Olimpia S.B.V. Galatina'];
let scenario = {}, punti, letture = 0, richieste = 0, versione = 1;
function da_capo(s) { scenario = s; punti = PUNTI.map((p) => p.slice()); versione++; }
da_capo({});

function documento() {
  const d = { versione, formula: scenario.set === '3' ? 3 : 1, quando: 'Domenica 27 dicembre, ore 18' };
  if (scenario.prossima) d.prossima = +scenario.prossima;
  for (let i = 0; i < 6; i++) {
    const n = i + 1, libero = +scenario.libero === n;
    d['c' + n] = { a: punti[i][0], b: punti[i][1], sa: scenario.set === '3' ? SET[i][0] : 0, sb: scenario.set === '3' ? SET[i][1] : 0, stato: +scenario.finita === n ? 'finita' : 'corso' };
    d['n' + n] = libero ? {} : {
      casa: scenario.lunghi ? LUNGHI[i % 4] : 'Società ' + (i * 2 + 1), ospite: scenario.lunghi ? LUNGHI[(i + 1) % 4] : 'Società ' + (i * 2 + 2),
      logoCasa: i % 2 ? '/assets/squadre/cutrofiano-volley.png' : '', logoOspite: i % 2 ? '/assets/logo.png' : '/assets/raduno/non-esiste.webp'
    };
  }
  return d;
}
L.azzera(async () => { letture++; if (scenario.giu) throw new Error('database giu\' (finto)'); return documento(); });
setInterval(() => { if (!scenario.ferma) punti[Math.floor(Math.random() * 6)][Math.random() < 0.5 ? 0 : 1]++; }, 1500).unref();

const TIPI = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const csp = JSON.parse(fs.readFileSync(path.join(radice, 'vercel.json'), 'utf8')).headers.find((h) => h.source === '/((?!admin).*)').headers[0].value;

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/prova') {
    if (!u.searchParams.has('conta')) { da_capo(Object.fromEntries(u.searchParams)); letture = richieste = 0; }
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ scenario, richieste, letture }));
  }
  if (u.pathname === '/api/raduno') {
    richieste++;
    res.status = (n) => { res.statusCode = n; return res; };
    res.json = (o) => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); };
    return sitemap({ method: req.method, headers: req.headers, query: Object.assign({ raduno: '1' }, Object.fromEntries(u.searchParams)) }, res);
  }
  let f = path.join(radice, decodeURIComponent(u.pathname));
  if (!path.extname(f)) f += '.html';
  if (!f.startsWith(radice + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.statusCode = 404; return res.end('404'); }
  res.setHeader('Content-Type', TIPI[path.extname(f)] || 'application/octet-stream');
  res.setHeader('Content-Security-Policy', csp);
  res.end(fs.readFileSync(f));
}).listen(+process.argv[2] || 4630, '127.0.0.1', function () { console.log('Prova con punteggi finti: http://127.0.0.1:' + this.address().port + '/raduno-tv e /raduno'); });
