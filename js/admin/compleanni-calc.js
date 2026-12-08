/* Victor Volley — Admin: compleanni degli atleti (VVW-61).
   Funzioni pure, senza DOM né Firestore. Espone window.Admin.compleanniCalc.
   Le usa il riquadro «Prossimi compleanni» della Dashboard e, sul server, la mail del mattino
   (api/_compleanni.js carica questo stesso file: il conto dei giorni è uno solo).
   Collaudo: node scripts/check-compleanni.js

   Regole:
     - `oggi` è sempre un giorno di calendario italiano, AAAA-MM-GG (lo decide chi chiama);
     - chi è nato il 29 febbraio, negli anni non bisestili compie gli anni il 28 febbraio;
     - una data mancante, impossibile (31 febbraio), nel futuro, da meno di un anno o prima del 1920 non conta: l'atleta finisce
       tra i «senza data», che il riquadro mostra come numero. */
(function () {
  'use strict';
  var A = window.Admin = window.Admin || {};

  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function bisestile(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function giorniDelMese(y, m) { return m === 2 ? (bisestile(y) ? 29 : 28) : ([4, 6, 9, 11].indexOf(m) !== -1 ? 30 : 31); }

  /* AAAA-MM-GG → { y, m, d } solo se è un giorno che esiste; altrimenti null. */
  function leggi(iso) {
    var x = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof iso === 'string' ? iso.trim() : '');
    if (!x) return null;
    var y = +x[1], m = +x[2], d = +x[3];
    if (m < 1 || m > 12 || d < 1 || d > giorniDelMese(y, m)) return null;
    return { y: y, m: m, d: d };
  }
  function iso(y, m, d) { return y + '-' + p2(m) + '-' + p2(d); }
  function numero(g) { return Date.UTC(g.y, g.m - 1, g.d) / 86400000; }

  /* Data di nascita utilizzabile: esiste, non è prima del 1920 (come la scheda atleta) e a `oggi` la persona ha già
     compiuto almeno 1 anno. Una data di oggi, nel futuro o da meno di un anno è un errore di inserimento (il campo
     riempito con la data del giorno): non deve uscire «compie 0 anni», l'atleta va tra i «senza data». */
  function nascitaValida(dataNascita, oggi) {
    var n = leggi(dataNascita), o = leggi(oggi);
    if (!n || !o || n.y < 1920) return null;
    return numero(ricorrenza(n, n.y + 1)) <= numero(o) ? n : null;
  }

  /* Il compleanno nell'anno `anno` (29/02 → 28/02 se l'anno non è bisestile). */
  function ricorrenza(n, anno) {
    return (n.m === 2 && n.d === 29 && !bisestile(anno)) ? { y: anno, m: 2, d: 28 } : { y: anno, m: n.m, d: n.d };
  }

  /**
   * Il prossimo compleanno, oggi compreso.
   * @returns {{data:string, tra:number, anni:number}|null}  data = AAAA-MM-GG, tra = giorni da oggi (0 = oggi),
   *          anni = quanti ne compie quel giorno. null se la data di nascita non è utilizzabile.
   */
  function prossimo(dataNascita, oggi) {
    var n = nascitaValida(dataNascita, oggi);
    if (!n) return null;
    var o = leggi(oggi);
    var r = ricorrenza(n, o.y);
    if (numero(r) < numero(o)) r = ricorrenza(n, o.y + 1);
    return { data: iso(r.y, r.m, r.d), tra: numero(r) - numero(o), anni: r.y - n.y };
  }

  function nomeDi(a) { return ((a.nome || '') + ' ' + (a.cognome || '')).replace(/\s+/g, ' ').trim(); }

  /**
   * I compleanni da oggi a `giorni` giorni dopo (compresi), in ordine di data e poi di nome.
   * @param {Array} atleti  schede con nome, cognome, categoria, dataNascita (e id o uid)
   * @param {string} oggi   AAAA-MM-GG
   * @param {number} giorni quanti giorni dopo oggi guardare (7 per la mail, 30 per il riquadro)
   * @returns {{voci:Array<{id,nome,categoria,data,tra,anni}>, senzaData:number, totale:number}}
   */
  function elenco(atleti, oggi, giorni) {
    var voci = [], senza = 0, lista = Array.isArray(atleti) ? atleti : [];
    lista.forEach(function (a) {
      if (!a) return;
      var p = prossimo(a.dataNascita, oggi);
      if (!p) { senza++; return; }
      if (p.tra > giorni) return;
      voci.push({ id: a.id || a.uid || '', nome: nomeDi(a), categoria: typeof a.categoria === 'string' ? a.categoria.trim() : '', data: p.data, tra: p.tra, anni: p.anni });
    });
    voci.sort(function (x, y) { return x.tra - y.tra || x.nome.localeCompare(y.nome, 'it'); });
    return { voci: voci, senzaData: senza, totale: lista.length };
  }

  var MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  var GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  /* «sabato 12 dicembre» */
  function giornoEsteso(isoData) {
    var g = leggi(isoData);
    if (!g) return '';
    return GIORNI[new Date(Date.UTC(g.y, g.m - 1, g.d)).getUTCDay()] + ' ' + g.d + ' ' + MESI[g.m - 1];
  }
  /* «oggi», «domani», «tra 5 giorni» */
  function quando(tra) { return tra === 0 ? 'oggi' : tra === 1 ? 'domani' : 'tra ' + tra + ' giorni'; }
  function anniTesto(n) { return n === 1 ? '1 anno' : n + ' anni'; }

  /* Il giorno di oggi in Italia (AAAA-MM-GG), per il riquadro: il browser può essere in un altro fuso. */
  function oggiRoma(adesso) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(adesso || new Date());
  }

  A.compleanniCalc = { prossimo: prossimo, elenco: elenco, giornoEsteso: giornoEsteso, quando: quando, anniTesto: anniTesto, oggiRoma: oggiRoma, bisestile: bisestile };
})();
