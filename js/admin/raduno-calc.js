/* Victor Volley — Admin: Raduno S3, le modifiche al documento raduni/corrente (VVW-63).
   Solo calcoli, senza pagina e senza rete: si provano in scripts/check-raduno-pannello.js.
   Ogni operazione riceve il documento APPENA LETTO nella transazione e restituisce { cambi, registro }: i soli campi da
   scrivere (mai il documento intero) e la riga per il Log. Se non si può fare lancia un Error col testo da mostrare.

   Documento: squadre { id: { nome, logo } } · t1…t6 [{ id, casa, ospite }] in ordine · formula 1 | 3 · aperto · titolo ·
   quando · versione · c1…c6 (punteggi: li scrive il segnapunti; qui solo alla creazione e in «azzera»). */
(function (fuori, fabbrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabbrica();
  else fuori.RadunoCalc = fabbrica();
})(this, function () {
  'use strict';

  var CAMPI = [1, 2, 3, 4, 5, 6];
  var LIVELLI = ['White, 2 contro 2', 'Green, 3 contro 3', 'Red, 4 contro 4'];
  var TOGLI = { togli: true };     /* valore di «cambi» che vuol dire: cancella questo campo */

  function nomeCampo(n) { return 'Campo ' + n; }
  function descrizione(n) { return LIVELLI[(n - 1) % 3] + ', ' + (n <= 3 ? 'Volley' : 'Spike'); }
  function ha(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function no(testo) { throw new Error(testo); }
  function turni(d, n) { return Array.isArray(d['t' + n]) ? d['t' + n] : []; }
  function pulisci(s, max) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max); }
  function uguali(a, b) { return a.toLowerCase() === b.toLowerCase(); }
  function una(k, v) { var o = {}; o[k] = v; return o; }
  function esito(cambi, campo, prima, dopo) { return { cambi: cambi, registro: [{ campo: campo, prima: prima, dopo: dopo }] }; }

  /** Come nell'API: passano solo i file del sito e di Cloudinary, gli altri in TV resterebbero vuoti. */
  function logoValido(v) {
    return typeof v === 'string' && v.length <= 300 && (/^https:\/\/res\.cloudinary\.com\/[^\s"'<>]+$/.test(v) || /^\/?assets\/[\w./ -]+$/.test(v));
  }

  function campoVuoto(presa) { return { a: 0, b: 0, sa: 0, sb: 0, stato: 'attesa', chi: '', nome: '', presa: presa, p: '', prima: null, f: {} }; }

  function nuovo() {
    var d = { titolo: 'Raduno Volley S3', quando: 'Domenica 27 dicembre, ore 18', aperto: false, formula: 1, versione: 1, squadre: {} };
    CAMPI.forEach(function (n) { d['t' + n] = []; d['c' + n] = campoVuoto(0); });
    return d;
  }

  /* Un id già usato non torna mai: si guardano anche le partite giocate e quelle in campo. */
  function idLibero(d, lettera, caso) {
    var usati = {};
    Object.keys(d.squadre || {}).forEach(function (k) { usati[k] = 1; });
    CAMPI.forEach(function (n) {
      var c = d['c' + n] || {};
      turni(d, n).forEach(function (t) { usati[t.id] = 1; });
      Object.keys(c.f || {}).forEach(function (k) { usati[k] = 1; });
      if (c.p) usati[c.p] = 1;
    });
    var id;
    do { id = lettera + ('000000' + Math.floor((caso || Math.random)() * 78364164096).toString(36)).slice(-7); } while (usati[id]);
    return id;
  }

  /** 'giocata' risultato messo da parte · 'finita' e 'corso' · 'pronta' già in campo, 0-0 · 'dopo' ancora da giocare */
  function stato(d, n, id) {
    var c = d['c' + n] || {};
    if (ha(c.f, id)) return 'giocata';
    if (c.p !== id) return 'dopo';
    return c.stato === 'finita' ? 'finita' : c.stato === 'corso' ? 'corso' : 'pronta';
  }

  function risultato(d, n, id) {
    var c = d['c' + n] || {}, s = stato(d, n, id);
    if (s === 'dopo' || s === 'pronta') return '';
    var r = s === 'giocata' ? c.f[id] : [c.a, c.b, c.sa, c.sb];
    if (d.formula !== 3) return r[0] + '-' + r[1];
    return 'set ' + r[2] + '-' + r[3] + (s === 'corso' ? ', punti ' + r[0] + '-' + r[1] : '');
  }

  function posizione(d, n, id) {
    var t = turni(d, n);
    for (var i = 0; i < t.length; i++) if (t[i].id === id) return i;
    return no('Questa partita non c’è più: forse l’ha tolta qualcun altro.');
  }

  /** La partita che il campo sta giocando non è più in elenco: in TV mancherebbero i nomi. */
  function orfana(d, n) {
    var p = (d['c' + n] || {}).p;
    return p && !turni(d, n).some(function (t) { return t.id === p; }) ? p : '';
  }

  function nomeSquadra(d, id) { return ha(d.squadre, id) ? d.squadre[id].nome : 'squadra tolta'; }
  function titoloPartita(d, t) { return nomeSquadra(d, t.casa) + ' - ' + nomeSquadra(d, t.ospite); }

  function controllaSquadre(d, casa, ospite) {
    if (!casa || !ospite) no('Scegli tutte e due le squadre.');
    if (casa === ospite) no('Le due squadre devono essere diverse.');
    if (!ha(d.squadre, casa) || !ha(d.squadre, ospite)) no('Una delle due squadre non c’è più nell’elenco.');
  }

  /* ---------------- partite ---------------- */

  function aggiungi(d, n, casa, ospite, caso) {
    controllaSquadre(d, casa, ospite);
    var t = { id: idLibero(d, 'p', caso), casa: casa, ospite: ospite };
    return esito(una('t' + n, turni(d, n).concat([t])), nomeCampo(n), null, titoloPartita(d, t));
  }

  function conNome(d, nome) {
    nome = pulisci(nome, 60);
    return Object.keys(d.squadre || {}).filter(function (s) { return uguali(d.squadre[s].nome, nome); })[0];
  }
  /** Le due squadre di una riga. Il trattino può stare anche dentro un nome: vale il taglio che dà due squadre dell'elenco. */
  function taglia(d, riga) {
    if (/[\t;]/.test(riga)) { var p = riga.split(/[\t;]+/); return p.length === 2 ? p : null; }
    var segno = /\s+(?:[-–—]|vs\.?)(?=\s)/gi, tagli = [], m;
    while ((m = segno.exec(riga))) tagli.push([riga.slice(0, m.index), riga.slice(segno.lastIndex)]);
    if (tagli.length < 2) return tagli[0] || null;
    var buoni = tagli.filter(function (t) { return conNome(d, t[0]) && conNome(d, t[1]); });
    return buoni.length === 1 ? buoni[0] : null;
  }

  /** Tante partite insieme, una per riga: «Alfa - Beta» (va bene anche tabulazione, punto e virgola o «vs»).
      Se una riga non si capisce non si aggiunge niente: si dice quale, e si corregge. */
  function aggiungiElenco(d, n, testo, caso) {
    var copia = d, righe = String(testo || '').split('\n').map(function (r) { return r.trim(); }).filter(Boolean), nomi = [];
    if (!righe.length) no('Scrivi almeno una partita.');
    righe.forEach(function (riga) {
      var due = taglia(d, riga);
      if (!due) no('Non capisco «' + riga + '»: scrivi le due squadre separate da un trattino con gli spazi, oppure da un punto e virgola: Alfa; Beta.');
      var id = due.map(function (nome) {
        return conNome(d, nome) || no('La squadra «' + pulisci(nome, 60) + '» non è nell’elenco: prima aggiungila, oppure controlla come è scritta.');
      });
      if (id[0] === id[1]) no('In «' + riga + '» c’è due volte la stessa squadra.');
      var r = aggiungi(copia, n, id[0], id[1], caso);
      copia = applica(copia, r.cambi);
      nomi.push(r.registro[0].dopo);
    });
    return esito(una('t' + n, turni(copia, n)), nomeCampo(n), null, nomi.join(', '));
  }

  /** Cambia le squadre e, se la partita non è ancora in campo, anche il campo (va in fondo all'altro). */
  function cambia(d, n, id, casa, ospite, altro) {
    controllaSquadre(d, casa, ospite);
    var i = posizione(d, n, id), t = turni(d, n).slice(), prima = t[i], dopo = { id: id, casa: casa, ospite: ospite }, cambi = {};
    altro = altro || n;
    if (altro !== n) {
      if (stato(d, n, id) !== 'dopo') no('Questa partita è già in campo o già giocata: non si può spostare su un altro campo.');
      t.splice(i, 1);
      cambi['t' + altro] = turni(d, altro).concat([dopo]);
    } else t[i] = dopo;
    cambi['t' + n] = t;
    return esito(cambi, nomeCampo(altro), nomeCampo(n) + ': ' + titoloPartita(d, prima), titoloPartita(d, dopo));
  }

  /** dir: -1 prima, +1 dopo. Si scambiano solo le partite ancora da giocare. */
  function puoSpostare(d, n, id, dir) {
    var t = turni(d, n), x = t[posizione(d, n, id) + dir];
    return !!x && stato(d, n, id) === 'dopo' && stato(d, n, x.id) === 'dopo';
  }
  function sposta(d, n, id, dir) {
    if (!puoSpostare(d, n, id, dir)) no('Non si può spostare: lì c’è una partita già in campo o già giocata.');
    var i = posizione(d, n, id), t = turni(d, n).slice(), x = t[i];
    t[i] = t[i + dir]; t[i + dir] = x;
    return esito(una('t' + n, t), nomeCampo(n) + ', ordine di ' + titoloPartita(d, x), i + 1, i + dir + 1);
  }

  function togli(d, n, id) {
    var i = posizione(d, n, id), t = turni(d, n).slice(), x = t[i];
    if (stato(d, n, id) !== 'dopo') no('Questa partita è già in campo o già giocata: non si può togliere.');
    t.splice(i, 1);
    return esito(una('t' + n, t), nomeCampo(n), titoloPartita(d, x), null);
  }

  /** Rimette in elenco, con lo stesso id, la partita che il campo sta già giocando. */
  function rimetti(d, n, id, casa, ospite) {
    if (!id || orfana(d, n) !== id) no('La partita è già in elenco.');
    controllaSquadre(d, casa, ospite);
    var t = { id: id, casa: casa, ospite: ospite };
    return esito(una('t' + n, [t].concat(turni(d, n))), nomeCampo(n), null, titoloPartita(d, t));
  }

  /* ---------------- squadre ---------------- */

  /** Più nomi insieme; quelli già presenti si saltano. loghi: { nome minuscolo: indirizzo } */
  function aggiungiSquadre(d, nomi, loghi, caso) {
    var copia = Object.assign({}, d, { squadre: Object.assign({}, d.squadre) }), cambi = {}, fatti = [];
    var puliti = nomi.map(function (x) { return pulisci(x, 60); }).filter(Boolean);
    puliti.forEach(function (nome) {
      if (Object.keys(copia.squadre).some(function (k) { return uguali(copia.squadre[k].nome, nome); })) return;
      var id = idLibero(copia, 's', caso), chiave = nome.toLowerCase(), logo = ha(loghi, chiave) ? loghi[chiave] : '';
      copia.squadre[id] = cambi['squadre.' + id] = { nome: nome, logo: logoValido(logo) ? logo : '' };
      fatti.push(nome);
    });
    if (!fatti.length) no(puliti.length ? 'Queste squadre ci sono già.' : 'Scrivi almeno una squadra.');
    return esito(cambi, 'Squadre', null, fatti.join(', '));
  }

  function cambiaSquadra(d, id, nome, logo) {
    nome = pulisci(nome, 60); logo = logo || '';
    if (!ha(d.squadre, id)) no('Questa squadra non c’è più.');
    if (!nome) no('Scrivi il nome della squadra.');
    if (logo && !logoValido(logo)) no('Questo logo non si vedrebbe in TV: caricalo da file.');
    if (Object.keys(d.squadre).some(function (k) { return k !== id && uguali(d.squadre[k].nome, nome); })) no('C’è già una squadra con questo nome.');
    var testo = function (s) { return s.nome + (s.logo ? ' (con logo)' : ' (senza logo)'); }, dopo = { nome: nome, logo: logo };
    return esito(una('squadre.' + id, dopo), 'Squadra', testo(d.squadre[id]), testo(dopo));
  }

  function partiteDi(d, id) {
    var quante = 0;
    CAMPI.forEach(function (n) { turni(d, n).forEach(function (t) { if (t.casa === id || t.ospite === id) quante++; }); });
    return quante;
  }
  function togliSquadra(d, id) {
    if (!ha(d.squadre, id)) no('Questa squadra non c’è più.');
    var q = partiteDi(d, id);
    if (q) no(nomeSquadra(d, id) + ' ha ' + (q === 1 ? 'una partita' : q + ' partite') + ' in elenco: prima cambiale o toglile.');
    return esito(una('squadre.' + id, TOGLI), 'Squadra', nomeSquadra(d, id), null);
  }

  /* ---------------- impostazioni ---------------- */

  /** C'è almeno una partita cominciata, finita o già messa da parte. */
  function cominciato(d) {
    return CAMPI.some(function (n) { var c = d['c' + n] || {}; return c.stato === 'corso' || c.stato === 'finita' || Object.keys(c.f || {}).length > 0; });
  }
  /** A partite cominciate cambiare formula renderebbe quei numeri senza senso. */
  function formula(d, quale) {
    if (quale !== 1 && quale !== 3) no('Formula non prevista.');
    if (cominciato(d)) no('C’è già una partita cominciata o finita: la formula non si può più cambiare.');
    return esito({ formula: quale }, 'Formula', d.formula === 3 ? 'meglio dei 3' : 'set unico', quale === 3 ? 'meglio dei 3' : 'set unico');
  }
  function testi(d, titolo, quando) {
    titolo = pulisci(titolo, 40); quando = pulisci(quando, 60);
    if (!titolo) no('Scrivi il titolo.');
    return esito({ titolo: titolo, quando: quando }, 'Titolo e data', (d.titolo || '') + ', ' + (d.quando || ''), titolo + ', ' + quando);
  }
  function apri(d, si) { return esito({ aperto: !!si }, 'Segnapunti', d.aperto ? 'aperti' : 'chiusi', si ? 'aperti' : 'chiusi'); }

  /** Dopo la prova: punteggi e risultati a zero, partite e squadre restano. «presa» sale, così un telefono rimasto con
      dei punti in coda viene rifiutato dalle regole. */
  function azzera(d) {
    if (d.aperto) no('Prima chiudi il raduno ai segnapunti.');
    var cambi = {};
    CAMPI.forEach(function (n) { cambi['c' + n] = campoVuoto(((d['c' + n] || {}).presa || 0) + 1); });
    return esito(cambi, 'Punteggi e risultati', 'presenti', 'azzerati');
  }

  /** I punteggi dal vivo di /api/raduno (p.v = "versione-p1-…-p6") messi sul documento che ho. null: la copia è più
      vecchia dei miei dati, si ignora. 'rileggi': sono cambiati i turni o la partita di un campo, serve il documento. */
  function daApi(d, p) {
    var v = String(p.v).split('-'), versione = +v[0], x = Object.assign({}, d);
    if (versione < d.versione) return null;
    if (versione > d.versione) return 'rileggi';
    for (var n = 1; n <= 6; n++) {
      var mio = d['c' + n], c = p.c[n - 1], s = ['attesa', 'corso', 'finita'][c[4]];
      if (v[n] !== (mio.p || (turni(d, n)[0] || {}).id || '')) return 'rileggi';
      /* L'API dice la prima partita anche quando nessuno ha preso il campo: vale come «in campo» solo a punti cominciati. */
      x['c' + n] = Object.assign({}, mio, { a: c[0], b: c[1], sa: c[2], sb: c[3], stato: s, p: s === 'attesa' ? mio.p : v[n] });
    }
    return x;
  }

  /** Il documento dopo i cambi (per ridisegnare senza rileggerlo). */
  function applica(d, cambi) {
    var x = Object.assign({}, d, { squadre: Object.assign({}, d.squadre) });
    Object.keys(cambi).forEach(function (k) {
      if (k.indexOf('squadre.') !== 0) { x[k] = cambi[k]; return; }
      if (cambi[k] === TOGLI) delete x.squadre[k.slice(8)]; else x.squadre[k.slice(8)] = cambi[k];
    });
    return x;
  }

  return {
    CAMPI: CAMPI, TOGLI: TOGLI, nomeCampo: nomeCampo, descrizione: descrizione, logoValido: logoValido, nuovo: nuovo, turni: turni,
    stato: stato, risultato: risultato, orfana: orfana, nomeSquadra: nomeSquadra, titoloPartita: titoloPartita,
    aggiungi: aggiungi, aggiungiElenco: aggiungiElenco, cambia: cambia, puoSpostare: puoSpostare, sposta: sposta, togli: togli, rimetti: rimetti,
    aggiungiSquadre: aggiungiSquadre, cambiaSquadra: cambiaSquadra, partiteDi: partiteDi, togliSquadra: togliSquadra,
    cominciato: cominciato, formula: formula, testi: testi, apri: apri, azzera: azzera, daApi: daApi, applica: applica
  };
});
