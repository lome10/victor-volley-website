/* Raduno Volley S3 — pagina della TV (/raduno-tv): 6 campi insieme, sempre 1920x1080, ingranditi o rimpiccioliti per
   riempire lo schermo. */
(function () {
  'use strict';
  var R = window.Raduno, el = R.el;
  var palco = document.getElementById('palco'), avviso = document.getElementById('avviso');

  function adatta() {
    var k = Math.min(innerWidth / 1920, innerHeight / 1080);
    palco.style.transform = 'translate(' + (innerWidth - 1920 * k) / 2 + 'px,' + (innerHeight - 1080 * k) / 2 + 'px) scale(' + k + ')';
  }
  adatta();
  window.addEventListener('resize', adatta);

  function orologio() { R.scrivi(document.getElementById('ora'), R.ora(new Date())); }
  orologio();
  setInterval(orologio, 1000);

  /* Lo schermo non si deve spegnere; il blocco si perde quando la scheda si nasconde e va richiesto di nuovo. */
  function sveglio() { if (navigator.wakeLock && !document.hidden) navigator.wakeLock.request('screen').catch(function () {}); }
  sveglio();
  document.addEventListener('visibilitychange', sveglio);

  function riga() {
    var n = el('div', 'tv-riga'), r = { nodo: n, logo: el('div', 'tv-logo'), nome: el('span', 'tv-nome'), set: R.setVinti(), punti: el('div', 'tv-punti') };
    var mezzo = el('div', 'tv-mezzo');
    mezzo.appendChild(r.nome); mezzo.appendChild(r.set);
    n.appendChild(r.logo); n.appendChild(mezzo); n.appendChild(r.punti);
    return r;
  }

  var campi = [];
  var griglia = document.getElementById('campi');
  R.LIVELLI.forEach(function (l, colonna) {
    var col = el('section', 'tv-colonna'), testa = el('h2', 'tv-livello rd-' + l.classe);
    testa.appendChild(el('span', '', l.nome.toUpperCase()));
    testa.appendChild(el('span', 'tv-contro', l.contro));
    col.appendChild(testa);
    [colonna, colonna + 3].forEach(function (i) {
      var box = el('div', 'tv-campo'), cima = el('div', 'tv-cima');
      var c = { box: box, nome: el('span'), stato: el('span', 'tv-stato'), casa: riga(), ospite: riga() };
      cima.appendChild(c.nome); cima.appendChild(c.stato);
      box.appendChild(cima); box.appendChild(c.casa.nodo); box.appendChild(c.ospite.nodo);
      col.appendChild(box);
      campi[i] = c;
    });
    griglia.appendChild(col);
  });
  R.nastro(document.getElementById('nastro'), true);

  /* Un nome lungo si rimpicciolisce finche' sta nel suo spazio (al massimo due righe). */
  function nome(nodo, testo, aSet) {
    var chiave = testo + '|' + aSet;
    if (nodo.getAttribute('data-nome') === chiave) return;
    nodo.setAttribute('data-nome', chiave);
    nodo.textContent = testo;
    for (var px = 46; px >= 26; px -= 2) {
      nodo.style.fontSize = nodo.style.lineHeight = px + 'px';
      if (nodo.scrollHeight <= px * 2 + 4 && nodo.scrollWidth <= nodo.clientWidth) break;
    }
  }

  function squadra(r, c, testo, logo, punti, set) {
    r.nodo.classList.toggle('vuota', c.libero);
    nome(r.nome, testo, c.aSet);
    R.logo(r.logo, logo, testo);
    R.scrivi(r.punti, c.libero ? '' : punti);
    r.set.hidden = !c.aSet || c.libero;
    R.segnaSet(r.set, set);
  }

  /* I nomi sono misurati col carattere che c'e' in quel momento: quando arriva Barlow Condensed si rimisurano. */
  var ultimi = null;
  if (document.fonts) document.fonts.addEventListener('loadingdone', function () {
    document.querySelectorAll('.tv-nome').forEach(function (n) { n.removeAttribute('data-nome'); });
    if (ultimi) disegna(ultimi[0], ultimi[1]);
  });

  function disegna(punti, info) {
    ultimi = [punti, info];
    for (var i = 0; i < 6; i++) {
      var c = R.campo(i, punti, info), n = campi[i];
      R.scrivi(n.nome, c.corto + ', ' + c.gioco);
      R.scrivi(n.stato, c.libero ? '' : c.finita ? 'Finita' : c.aSet ? 'Set ' + c.numeroSet : '');
      squadra(n.casa, c, c.casa, c.logoCasa, c.a, c.sa);
      squadra(n.ospite, c, c.ospite, c.logoOspite, c.b, c.sb);
    }
    if (info && info.quando) R.scrivi(document.getElementById('quando'), info.quando);
  }

  window.RadunoDati.avvia({
    chi: 'tv', config: window.RADUNO_CONFIG, suDati: disegna,
    suStato: function (s) {
      /* Prende il posto della data: sopra i campi coprirebbe i punteggi. */
      avviso.hidden = !s.fermo;
      document.getElementById('quando').hidden = s.fermo;
      if (s.fermo) R.scrivi(avviso, s.dalle ? 'Punteggi fermi alle ' + R.ora(s.dalle) : 'In attesa dei punteggi');
    }
  });
})();
