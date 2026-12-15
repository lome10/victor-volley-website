/* Raduno Volley S3 — le regole del segnapunti, senza pagina e senza rete (si provano in scripts/check-raduno.js).
   Un campo e' { a, b, sa, sb, stato, chi, nome, presa, p, prima, f }:
   - a, b punti; sa, sb set vinti; stato 'attesa' | 'corso' | 'finita';
   - chi, nome: chi lo sta segnando; presa sale di uno a ogni subentro;
   - p: id della partita in corso; f: risultati gia' chiusi, { id: [a, b, sa, sb] };
   - prima: punti e set prima dell'ultima chiusura, per "Riapri" (null se non c'e' niente da riaprire).
   Ogni azione restituisce un campo NUOVO completo: al database va sempre l'ultimo punteggio intero, mai un "+1". */
(function (fuori, fabbrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabbrica();
  else fuori.RadunoSegna = fabbrica();
})(this, function () {
  'use strict';

  function con(c, cambi) { return Object.assign({}, c, cambi); }

  /** lato: 'a' | 'b'; quanto: +1 | -1 */
  function punto(c, lato, quanto) {
    if (c.stato === 'finita') return c;
    var n = Math.max(0, Math.min(99, c[lato] + quanto));
    if (n === c[lato]) return c;
    var cambi = { stato: 'corso' };
    cambi[lato] = n;
    /* Cominciato il set dopo, quello chiuso non si riapre piu': i punti nuovi andrebbero persi. */
    if (quanto > 0) cambi.prima = null;
    return con(c, cambi);
  }

  /** Al meglio dei 3 un set in parita' non si chiude. Il set unico invece puo' finire pari (partite a tempo). */
  function puoFinire(c, formula) { return c.stato !== 'finita' && !(formula === 3 && c.a === c.b); }

  function fine(c, formula) {
    if (!puoFinire(c, formula)) return c;
    var prima = { a: c.a, b: c.b, sa: c.sa, sb: c.sb };
    if (formula !== 3) return con(c, { stato: 'finita', prima: prima });
    var sa = c.sa + (c.a > c.b ? 1 : 0), sb = c.sb + (c.b > c.a ? 1 : 0);
    if (sa === 2 || sb === 2) return con(c, { sa: sa, sb: sb, stato: 'finita', prima: prima });
    return con(c, { a: 0, b: 0, sa: sa, sb: sb, stato: 'corso', prima: prima });
  }

  function puoRiaprire(c) { return !!c.prima && (c.stato === 'finita' || c.a + c.b === 0); }

  function riapri(c) {
    if (!puoRiaprire(c)) return c;
    return con(c, { a: c.prima.a, b: c.prima.b, sa: c.prima.sa, sb: c.prima.sb, stato: 'corso', prima: null });
  }

  /** Id della prossima partita del campo: la prima dell'elenco non ancora giocata. '' se non ce ne sono. */
  function prossima(c, turni) {
    var t = (turni || []).filter(function (x) { return x && x.id && x.id !== c.p && !(c.f && c.f[x.id]); })[0];
    return t ? t.id : '';
  }

  /** Comincia la partita id e mette da parte il risultato di quella finita. */
  function inizia(c, id) {
    if (c.stato !== 'finita' || !id) return c;
    var f = Object.assign({}, c.f);
    f[c.p] = [c.a, c.b, c.sa, c.sb];
    return con(c, { a: 0, b: 0, sa: 0, sb: 0, stato: 'attesa', prima: null, p: id, f: f });
  }

  /** I nomi della partita in corso, presi dal documento (d) insieme al punteggio: cosi' non arrivano mai dopo. */
  function nomi(d, campo, p) {
    var t = (d['t' + campo] || []).filter(function (x) { return x && x.id === p; })[0] || {}, s = d.squadre || {};
    return { p: p, casa: (s[t.casa] || {}).nome || '', ospite: (s[t.ospite] || {}).nome || '' };
  }

  function uguali(x, y) {
    var p = x.prima, q = y.prima;
    return ['a', 'b', 'sa', 'sb', 'stato', 'presa', 'p'].every(function (k) { return x[k] === y[k]; }) &&
      (!p && !q || !!p && !!q && p.a === q.a && p.b === q.b && p.sa === q.sa && p.sb === q.sb);
  }

  /** Scritte e tasto in fondo, come nei disegni. chiede = si e' premuto "Fine" e si aspetta la conferma. */
  function fondo(c, formula, chiede) {
    var tre = formula === 3, pari = !puoFinire(c, formula), finita = c.stato === 'finita', ris = c.a + '-' + c.b;
    if (puoRiaprire(c)) {
      return {
        avviso: finita ? (tre ? 'Partita finita, set ' + c.sa + '-' + c.sb : 'Partita finita ' + ris) : 'Set chiuso ' + c.prima.a + '-' + c.prima.b,
        tasto: tre ? 'Riapri il set chiuso' : 'Riapri partita', azione: 'riapri', annulla: false
      };
    }
    if (finita) return { avviso: 'Partita finita', tasto: '', azione: '', annulla: false };
    if (!chiede) return { avviso: '', tasto: tre ? 'Fine set' : 'Fine partita', azione: 'chiedi', annulla: false };
    if (pari) return { avviso: 'Siete in parità: il set non può finire', tasto: 'Ho capito', azione: 'annulla', annulla: false };
    return { avviso: tre ? 'Il set finisce ' + ris + '?' : 'Finisce ' + ris + '?', tasto: tre ? 'Sì, set finito' : 'Sì, finita', azione: 'fine', annulla: true };
  }

  /** Il campo come lo prende chi comincia a segnare: punteggio invariato, presa piu' uno; se serve, la prima partita. */
  function prendi(c, uid, nome, turni) { return con(c, { chi: uid, nome: nome, presa: c.presa + 1, p: c.p || prossima(c, turni) }); }

  return { punto: punto, puoFinire: puoFinire, fine: fine, puoRiaprire: puoRiaprire, riapri: riapri, uguali: uguali, fondo: fondo, prendi: prendi, prossima: prossima, inizia: inizia, nomi: nomi };
});
