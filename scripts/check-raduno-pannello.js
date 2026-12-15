#!/usr/bin/env node
/**
 * Raduno S3, pannello (js/admin/raduno-calc.js):  node scripts/check-raduno-pannello.js
 * Solo calcoli su un documento finto: nessun database, nessuna pagina.
 */
const assert = require('assert');
const R = require('../js/admin/raduno-calc');

let n = 0;
const prova = (nome, f) => { try { f(); n++; } catch (e) { console.error(' ✗ ' + nome + '\n   ' + e.message); process.exitCode = 1; } };
const fa = (d, r) => R.applica(d, r.cambi);
const ids = (d, c) => R.turni(d, c).map((t) => t.id);
const squadra = (d, nome) => Object.keys(d.squadre).find((k) => d.squadre[k].nome === nome);

/* Quattro squadre, tre partite sul campo 1 */
function base() {
  let d = fa(R.nuovo(), R.aggiungiSquadre(R.nuovo(), ['Alfa', 'Beta', 'Gamma', 'Delta'], {}));
  const [a, b, c, e] = ['Alfa', 'Beta', 'Gamma', 'Delta'].map((x) => squadra(d, x));
  d = fa(d, R.aggiungi(d, 1, a, b)); d = fa(d, R.aggiungi(d, 1, c, e)); d = fa(d, R.aggiungi(d, 1, a, c));
  return d;
}
const inCampo = (d, i, cambi) => Object.assign({}, d, { ['c' + i]: Object.assign({}, d['c' + i], cambi) });

prova('documento nuovo: sei campi a zero, chiuso, set unico', () => {
  const d = R.nuovo();
  assert.strictEqual(d.aperto, false); assert.strictEqual(d.formula, 1); assert.strictEqual(d.versione, 1);
  R.CAMPI.forEach((i) => {
    assert.deepStrictEqual(d['t' + i], []);
    assert.deepStrictEqual(d['c' + i], { a: 0, b: 0, sa: 0, sb: 0, stato: 'attesa', chi: '', nome: '', presa: 0, p: '', prima: null, f: {} });
  });
});
prova('id: forma accettata dall’API e dalle regole, mai uno già usato', () => {
  let d = base();
  ids(d, 1).concat(Object.keys(d.squadre)).forEach((id) => assert.match(id, /^[a-z0-9]{1,8}$/));
  const usato = ids(d, 1)[0], valori = [0, 0, 0.5];
  d = inCampo(d, 1, { f: { p0000000: [1, 2, 0, 0] } });
  assert.strictEqual(R.aggiungi(d, 2, squadra(d, 'Alfa'), squadra(d, 'Beta'), () => valori.shift()).cambi.t2[0].id.length, 8);
  assert.strictEqual(valori.length, 0, 'l’id di una partita già giocata andava scartato');
  assert.notStrictEqual(usato, 'p0000000');
});
prova('aggiungere: in fondo al campo giusto, scrive solo quel campo', () => {
  const d = base(), r = R.aggiungi(d, 4, squadra(d, 'Alfa'), squadra(d, 'Delta'));
  assert.deepStrictEqual(Object.keys(r.cambi), ['t4']);
  assert.strictEqual(r.registro[0].dopo, 'Alfa - Delta');
});
prova('elenco incollato: più separatori, tutto o niente, una sola scrittura', () => {
  const d = fa(base(), R.aggiungiSquadre(base(), ['Olimpia S.B.V. - A'], {}));
  const r = R.aggiungiElenco(base(), 2, ' alfa - Beta \r\n\nGamma\tDelta\nAlfa;Delta\nBeta vs Gamma');
  assert.deepStrictEqual(Object.keys(r.cambi), ['t2']); assert.strictEqual(r.cambi.t2.length, 4);
  assert.strictEqual(new Set(r.cambi.t2.map((t) => t.id)).size, 4);
  assert.strictEqual(r.registro[0].dopo, 'Alfa - Beta, Gamma - Delta, Alfa - Delta, Beta - Gamma');
  assert.throws(() => R.aggiungiElenco(d, 2, 'Alfa - Beta\nAlfa - Sconosciuta'), /Sconosciuta/);
  assert.throws(() => R.aggiungiElenco(d, 2, 'Alfa Beta'), /Non capisco/);
  const nome = (r) => r.registro[0].dopo;
  assert.strictEqual(nome(R.aggiungiElenco(d, 2, 'Alfa - Olimpia S.B.V. - A')), 'Alfa - Olimpia S.B.V. - A');
  assert.strictEqual(nome(R.aggiungiElenco(d, 2, 'olimpia s.b.v. - a - Alfa')), 'Olimpia S.B.V. - A - Alfa');
  assert.throws(() => R.aggiungiElenco(d, 2, 'Alfa - Olimpia - B'), /Non capisco/);
  const e = fa(d, R.aggiungiSquadre(d, ['A', 'Alfa - Olimpia S.B.V.'], {}));
  assert.throws(() => R.aggiungiElenco(e, 2, 'Alfa - Olimpia S.B.V. - A'), /Non capisco/);   /* due letture possibili: non si indovina */
  assert.strictEqual(R.aggiungiElenco(d, 2, 'Alfa;Olimpia S.B.V. - A').registro.length, 1);
  assert.throws(() => R.aggiungiElenco(d, 2, 'Alfa - alfa'), /due volte/); assert.throws(() => R.aggiungiElenco(d, 2, ' \n'), /almeno una/);
});
prova('squadre uguali, mancanti o tolte: rifiutate', () => {
  const d = base(), a = squadra(d, 'Alfa');
  assert.throws(() => R.aggiungi(d, 1, a, a), /diverse/);
  assert.throws(() => R.aggiungi(d, 1, a, ''), /tutte e due/);
  assert.throws(() => R.aggiungi(d, 1, a, 'sparita'), /non c’è più/);
  assert.throws(() => R.aggiungi(d, 1, a, 'constructor'), /non c’è più/);
});
prova('ordine: su e giù, mai oltre i bordi', () => {
  let d = base();
  const [x, y, z] = ids(d, 1);
  d = fa(d, R.sposta(d, 1, z, -1)); assert.deepStrictEqual(ids(d, 1), [x, z, y]);
  d = fa(d, R.sposta(d, 1, x, 1)); assert.deepStrictEqual(ids(d, 1), [z, x, y]);
  assert.throws(() => R.sposta(d, 1, z, -1)); assert.throws(() => R.sposta(d, 1, y, 1));
});
prova('partita in campo, finita o giocata: non si sposta, non si toglie, non cambia campo; le squadre si correggono', () => {
  const d0 = base(), [x, y, z] = ids(d0, 1), a = squadra(d0, 'Alfa'), e = squadra(d0, 'Delta');
  [['attesa', {}], ['corso', {}], ['finita', {}]].forEach(([stato]) => {
    const d = inCampo(d0, 1, { p: x, stato });
    assert.throws(() => R.togli(d, 1, x), /già/); assert.throws(() => R.sposta(d, 1, x, 1), /già/);
    assert.throws(() => R.sposta(d, 1, y, -1), /già/); assert.throws(() => R.cambia(d, 1, x, a, e, 2), /già/);
    assert.deepStrictEqual(fa(d, R.cambia(d, 1, x, a, e, 1)).t1[0], { id: x, casa: a, ospite: e });
  });
  const g = inCampo(d0, 1, { p: y, stato: 'corso', f: { [x]: [15, 9, 0, 0] } });
  assert.throws(() => R.togli(g, 1, x), /già/);
  assert.deepStrictEqual(ids(fa(g, R.togli(g, 1, z)), 1), [x, y]);
});
prova('cambio campo: esce da uno ed entra in fondo all’altro, nello stesso salvataggio', () => {
  const d = base(), y = ids(d, 1)[1], r = R.cambia(d, 1, y, squadra(d, 'Gamma'), squadra(d, 'Delta'), 5);
  assert.deepStrictEqual(Object.keys(r.cambi).sort(), ['t1', 't5']);
  const dopo = fa(d, r);
  assert.ok(!ids(dopo, 1).includes(y)); assert.deepStrictEqual(ids(dopo, 5), [y]);
});
prova('partita tolta da un altro nel frattempo: lo dice, non scrive', () => {
  const d = base(), x = ids(d, 1)[2], dopo = fa(d, R.togli(d, 1, x));
  assert.throws(() => R.sposta(dopo, 1, x, -1), /non c’è più/);
});
prova('partita in campo sparita dall’elenco: si vede e si rimette con lo stesso id', () => {
  const d = inCampo(base(), 1, { p: 'pvecchia', stato: 'corso' });
  assert.strictEqual(R.orfana(d, 1), 'pvecchia'); assert.strictEqual(R.orfana(d, 2), '');
  const dopo = fa(d, R.rimetti(d, 1, 'pvecchia', squadra(d, 'Alfa'), squadra(d, 'Beta')));
  assert.strictEqual(dopo.t1[0].id, 'pvecchia'); assert.strictEqual(R.orfana(dopo, 1), '');
  assert.throws(() => R.rimetti(dopo, 1, 'pvecchia', squadra(d, 'Alfa'), squadra(d, 'Beta')), /già in elenco/);
});
prova('più squadre insieme: spazi e doppioni via, logo preso dal sito se il nome coincide', () => {
  const d = base(), r = R.aggiungiSquadre(d, ['  Nuova   Uno ', '', 'ALFA', 'nuova uno', 'Due'], { 'nuova uno': 'assets/squadre/x.png', due: 'https://altro.it/x.png' });
  const nuove = Object.values(r.cambi);
  assert.deepStrictEqual(nuove, [{ nome: 'Nuova Uno', logo: 'assets/squadre/x.png' }, { nome: 'Due', logo: '' }]);
  assert.throws(() => R.aggiungiSquadre(d, ['alfa'], {}), /già/); assert.throws(() => R.aggiungiSquadre(d, ['', ' '], {}), /almeno una/);
});
prova('modifica squadra: nome obbligatorio e unico, logo solo se visibile in TV', () => {
  const d = base(), a = squadra(d, 'Alfa');
  assert.throws(() => R.cambiaSquadra(d, a, '  ', ''), /nome/); assert.throws(() => R.cambiaSquadra(d, a, 'beta', ''), /già/);
  assert.throws(() => R.cambiaSquadra(d, a, 'Alfa', 'data:image/png;base64,AAAA'), /TV/);
  assert.throws(() => R.cambiaSquadra(d, a, 'Alfa', 'http://res.cloudinary.com/x.png'), /TV/);
  assert.deepStrictEqual(R.cambiaSquadra(d, a, 'Alfa', 'https://res.cloudinary.com/v/x.png').cambi['squadre.' + a], { nome: 'Alfa', logo: 'https://res.cloudinary.com/v/x.png' });
});
prova('togliere una squadra: solo senza partite', () => {
  let d = base();
  assert.throws(() => R.togliSquadra(d, squadra(d, 'Alfa')), /2 partite/); assert.throws(() => R.togliSquadra(d, squadra(d, 'Beta')), /una partita/);
  d = fa(d, R.aggiungiSquadre(d, ['Libera'], {}));
  const id = squadra(d, 'Libera'), dopo = fa(d, R.togliSquadra(d, id));
  assert.ok(!(id in dopo.squadre)); assert.ok(id in d.squadre, 'il documento di partenza non si tocca');
});
prova('formula: libera prima, bloccata a partita in corso, finita o giocata', () => {
  const d = base();
  assert.deepStrictEqual(R.formula(d, 3).cambi, { formula: 3 });
  assert.throws(() => R.formula(inCampo(d, 6, { stato: 'corso' }), 3), /non si può più/);
  assert.throws(() => R.formula(inCampo(d, 6, { stato: 'finita' }), 3), /non si può più/);
  assert.throws(() => R.formula(inCampo(d, 6, { f: { x: [1, 0, 0, 0] } }), 3), /non si può più/);
  assert.throws(() => R.formula(d, 2), /prevista/);
});
prova('azzera: solo a raduno chiuso, «presa» sale, partite e squadre restano', () => {
  const d = inCampo(base(), 1, { a: 9, b: 3, presa: 4, chi: 'u', nome: 'U', p: 'x', stato: 'corso', f: { y: [1, 2, 0, 0] } });
  assert.throws(() => R.azzera(Object.assign({}, d, { aperto: true })), /chiudi/);
  const r = R.azzera(d), dopo = fa(d, r);
  assert.deepStrictEqual(Object.keys(r.cambi), ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
  assert.deepStrictEqual(dopo.c1, { a: 0, b: 0, sa: 0, sb: 0, stato: 'attesa', chi: '', nome: '', presa: 5, p: '', prima: null, f: {} });
  assert.strictEqual(dopo.c2.presa, 1); assert.deepStrictEqual(dopo.t1, d.t1); assert.deepStrictEqual(dopo.squadre, d.squadre);
});
prova('risultati: l’ultima finita dal campo, le altre da f', () => {
  const d0 = base(), [x, y, z] = ids(d0, 1), c = { p: y, stato: 'finita', a: 15, b: 12, sa: 2, sb: 1, f: { [x]: [9, 15, 0, 2] } };
  const uno = inCampo(d0, 1, c), tre = Object.assign({}, uno, { formula: 3 });
  assert.deepStrictEqual([x, y, z].map((i) => R.stato(uno, 1, i)), ['giocata', 'finita', 'dopo']);
  assert.deepStrictEqual([x, y, z].map((i) => R.risultato(uno, 1, i)), ['9-15', '15-12', '']);
  assert.deepStrictEqual([x, y, z].map((i) => R.risultato(tre, 1, i)), ['set 0-2', 'set 2-1', '']);
  assert.strictEqual(R.risultato(Object.assign({}, inCampo(tre, 1, { stato: 'corso' })), 1, y), 'set 2-1, punti 15-12');
});
prova('punteggi dal vivo: copia vecchia ignorata, turni cambiati = rileggere, prima partita riconosciuta', () => {
  const API = require('../api/_raduno-logic'), d = base(), [x, y] = ids(d, 1);
  assert.strictEqual(R.daApi(Object.assign({}, d, { versione: 5 }), API.punti(d)), null);
  assert.strictEqual(R.daApi(d, API.punti(Object.assign({}, d, { versione: 5 }))), 'rileggi');
  const ora = inCampo(d, 1, { p: x, stato: 'corso', a: 7, b: 3 }), visto = R.daApi(d, API.punti(ora));
  assert.strictEqual(R.stato(visto, 1, x), 'corso'); assert.strictEqual(R.risultato(visto, 1, x), '7-3');
  assert.strictEqual(R.stato(R.daApi(d, API.punti(d)), 1, x), 'dopo', 'nessuno ha ancora preso il campo');
  assert.strictEqual(R.daApi(ora, API.punti(inCampo(d, 1, { p: y, f: { [x]: [15, 3, 0, 0] } }))), 'rileggi');
});
prova('nessuna modifica normale tocca i punteggi', () => {
  const d = base(), a = squadra(d, 'Alfa'), b = squadra(d, 'Beta'), [x, y, z] = ids(d, 1);
  [R.aggiungi(d, 1, a, b), R.cambia(d, 1, x, a, b, 3), R.sposta(d, 1, y, 1), R.togli(d, 1, z), R.aggiungiSquadre(d, ['N'], {}),
    R.cambiaSquadra(d, a, 'N', ''), R.formula(d, 3), R.testi(d, 'T', 'Q'), R.apri(d, true)]
    .forEach((r) => Object.keys(r.cambi).forEach((k) => assert.ok(!/^c[1-6]$/.test(k), k)));
});

if (process.exitCode) console.error('\nRaduno, pannello: ci sono errori.');
else console.log('Raduno, pannello: ' + n + ' prove superate.');
