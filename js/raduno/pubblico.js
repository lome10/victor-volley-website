/* Raduno Volley S3 — telefono di chi segue (/raduno): tutti i campi, oppure uno solo (/raduno#campo-2, cosi' il tasto
   Indietro del telefono torna all'elenco). */
(function () {
  'use strict';
  var R = window.Raduno, el = R.el;
  var lista = document.getElementById('lista'), dettaglio = document.getElementById('dettaglio'), avviso = document.getElementById('avviso');
  var punti = null, info = null, righe = [], tasti = [];

  function coppia(classe) {
    var n = el('span', classe), a = el('span'), b = el('span');
    n.appendChild(a); n.appendChild(b);
    return { nodo: n, a: a, b: b };
  }

  R.LIVELLI.forEach(function (l, colonna) {
    var gruppo = el('section', 'tel-gruppo');
    gruppo.appendChild(el('h2', 'tel-livello rd-' + l.classe, l.nome + ' ' + l.contro));
    [colonna, colonna + 3].forEach(function (i) {
      var a = el('a', 'tel-riga'), dove = el('span', 'tel-dove');
      a.href = '#campo-' + (i + 1);
      var r = { nodo: a, stato: el('span', 'tel-stato'), nomi: coppia('tel-nomi'), punti: coppia('tel-punti') };
      dove.appendChild(el('span', '', 'Campo ' + (i + 1)));
      dove.appendChild(el('span', '', i < 3 ? 'Volley' : 'Spike'));
      dove.appendChild(r.stato);
      a.appendChild(dove); a.appendChild(r.nomi.nodo); a.appendChild(r.punti.nodo);
      gruppo.appendChild(a);
      righe[i] = r;
    });
    lista.appendChild(gruppo);
  });

  var testa = document.getElementById('ap-testa'), squadre = document.getElementById('ap-squadre');
  function squadra() {
    var n = el('div', 'tel-squadra'), r = { logo: el('div', 'tel-logo'), nome: el('span'), set: R.setVinti(), punti: el('div', 'tel-grande') };
    var mezzo = el('div', 'tel-nome');
    mezzo.appendChild(r.nome); mezzo.appendChild(r.set);
    n.appendChild(r.logo); n.appendChild(mezzo); n.appendChild(r.punti);
    squadre.appendChild(n);
    return r;
  }
  var ap = { nome: document.getElementById('ap-nome'), livello: document.getElementById('ap-livello'), casa: squadra(), ospite: squadra() };
  for (var k = 0; k < 6; k++) {
    var t = el('a', 'tel-tasto'); t.href = '#campo-' + (k + 1);
    tasti[k] = { nodo: t, risultato: el('span', 'tel-risultato') };
    t.appendChild(el('span', '', 'Campo ' + (k + 1))); t.appendChild(tasti[k].risultato);
    document.getElementById('tasti').appendChild(t);
  }
  R.nastro(document.getElementById('nastro'), false);

  function aperto() { var m = /^#campo-([1-6])$/.exec(location.hash); return m ? m[1] - 1 : -1; }

  function disegnaSquadra(r, c, nome, logo, n, set) {
    R.scrivi(r.nome, nome || (c.libero ? 'Campo libero' : ''));
    R.logo(r.logo, logo, nome);
    R.scrivi(r.punti, c.libero ? '' : n);
    r.set.hidden = !c.aSet || c.libero;
    R.segnaSet(r.set, set);
  }

  function disegna() {
    var quale = aperto();
    lista.hidden = quale >= 0; dettaglio.hidden = quale < 0;
    if (!punti) return;
    for (var i = 0; i < 6; i++) {
      var c = R.campo(i, punti, info), r = righe[i];
      R.scrivi(r.stato, c.libero ? '' : c.finita ? 'Finita' : c.aSet ? 'Set ' + c.sa + '-' + c.sb : '');
      R.scrivi(r.nomi.a, c.libero ? 'Campo libero' : c.casa); R.scrivi(r.nomi.b, c.ospite);
      R.scrivi(r.punti.a, c.libero ? '' : c.a); R.scrivi(r.punti.b, c.libero ? '' : c.b);
      R.scrivi(tasti[i].risultato, c.libero ? '' : c.a + '-' + c.b);
      if (i === quale) tasti[i].nodo.setAttribute('aria-current', 'true'); else tasti[i].nodo.removeAttribute('aria-current');
    }
    if (quale < 0) return;
    var d = R.campo(quale, punti, info);
    testa.className = 'tel-testa rd-' + d.livello.classe;
    R.scrivi(ap.nome, d.corto + (d.finita ? ', finita' : d.aSet && !d.libero ? ', set ' + d.numeroSet : ', ' + d.gioco));
    R.scrivi(ap.livello, d.livello.nome + ' ' + d.livello.contro);
    disegnaSquadra(ap.casa, d, d.casa, d.logoCasa, d.a, d.sa);
    disegnaSquadra(ap.ospite, d, d.libero ? ' ' : d.ospite, d.logoOspite, d.b, d.sb);
  }
  window.addEventListener('hashchange', function () { disegna(); window.scrollTo(0, 0); });
  disegna();

  window.RadunoDati.avvia({
    chi: 'p', config: window.RADUNO_CONFIG,
    suDati: function (p, i) { punti = p; info = i; disegna(); },
    suStato: function (s) {
      R.scrivi(avviso, !s.fermo ? 'Punteggi in diretta' : s.dalle ? 'Punteggi fermi alle ' + R.ora(s.dalle) : 'In attesa dei punteggi');
      avviso.classList.toggle('fermo', s.fermo);
    }
  });
})();
