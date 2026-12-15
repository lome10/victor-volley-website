/* Raduno Volley S3 — quello che TV e telefono hanno in comune: livelli, nomi dei campi, set vinti, loghi, nastro sponsor. */
(function () {
  'use strict';

  var LIVELLI = [
    { nome: 'White', contro: '2 contro 2', classe: 'white' },
    { nome: 'Green', contro: '3 contro 3', classe: 'green' },
    { nome: 'Red', contro: '4 contro 4', classe: 'red' }
  ];

  /* file, nome, larghezza e altezza in TV, larghezza e altezza sul telefono (misure dei disegni approvati) */
  var SPONSOR = [
    ['vita', 'Studio dentistico Vita', 222, 68, 117, 36],
    ['puglia', 'Puglia in food', 157, 95, 83, 50],
    ['bper', 'BPER Banca', 251, 60, 130, 31],
    ['jaja', 'Jaja Ela', 172, 87, 91, 46],
    ['trisolino', 'Trisolino Impianti', 260, 36, 130, 18],
    ['comprovendo', 'ComproVendo Immobiliare', 245, 61, 130, 32],
    ['valsistem', 'Val Sistem srl', 131, 104, 73, 58],
    ['magiflex', 'Magiflex', 154, 97, 81, 52],
    ['saim', 'SAIM Costruzioni e bonifiche', 147, 102, 78, 54],
    ['lavorlegno', 'Lavorlegno', 169, 89, 89, 47],
    ['gesco', 'GESCO', 260, 53, 130, 27],
    ['unipol', 'Unipol Assicurazioni Lupo', 166, 91, 88, 48],
    ['ecometal', 'Ecometal', 106, 104, 61, 60],
    ['meta', 'Meta Medical, Centro Medico San Sebastiano', 230, 65, 122, 35]
  ];

  function el(tag, classe, testo) {
    var n = document.createElement(tag);
    if (classe) n.className = classe;
    if (testo !== undefined) n.textContent = testo;
    return n;
  }
  /* Si tocca la pagina solo se il testo cambia davvero. */
  function scrivi(nodo, testo) { testo = String(testo); if (nodo.textContent !== testo) nodo.textContent = testo; }

  function nastro(dove, tv) {
    var i = tv ? 2 : 4;
    [false, true].forEach(function (copia) {
      var gruppo = el('div', 'rd-nastro-gruppo');
      if (copia) gruppo.setAttribute('aria-hidden', 'true');
      SPONSOR.forEach(function (s) {
        var img = el('img');
        img.width = s[i]; img.height = s[i + 1]; img.alt = copia ? '' : s[1]; img.decoding = 'async';
        img.src = '/assets/raduno/' + s[0] + '.webp';
        gruppo.appendChild(img);
      });
      dove.appendChild(gruppo);
    });
  }

  /* Il logo non c'e' o non si carica: resta la prima lettera del nome. */
  function logo(dove, src, nome) {
    var chiave = src + '|' + nome;
    if (dove.getAttribute('data-logo') === chiave) return;
    dove.setAttribute('data-logo', chiave);
    dove.textContent = '';
    var iniziale = function () { dove.textContent = (nome || '').replace(/^(a\.?s\.?d\.?|s\.?s\.?d\.?)\s+/i, '').charAt(0).toUpperCase(); };
    if (!src) return iniziale();
    var img = el('img');
    /* Contorno chiaro sottile che segue la sagoma: un logo scuro si legge sul blu senza riquadro dietro. */
    img.className = 'rd-contorno'; img.alt = ''; img.decoding = 'async';
    img.addEventListener('error', function () { if (dove.getAttribute('data-logo') === chiave) { dove.textContent = ''; iniziale(); } });
    img.src = /^https:\/\/res\.cloudinary\.com\//.test(src) ? src.replace('/image/upload/', '/image/upload/f_auto,q_auto,c_limit,w_240/') : src;
    dove.appendChild(img);
  }

  function setVinti() {
    var n = el('span', 'rd-set'); n.setAttribute('role', 'img');
    n.appendChild(el('span')); n.appendChild(el('span'));
    return n;
  }
  function segnaSet(nodo, vinti) {
    nodo.setAttribute('aria-label', 'Set vinti ' + vinti);
    nodo.children[0].classList.toggle('vinto', vinti > 0);
    nodo.children[1].classList.toggle('vinto', vinti > 1);
  }

  /** Tutto quello che serve per disegnare il campo i (0-5). */
  function campo(i, punti, info) {
    var c = punti.c[i], n = (info && info.campi[i]) || {}, l = LIVELLI[i % 3];
    return {
      corto: 'Campo ' + (i + 1), gioco: i < 3 ? 'Volley' : 'Spike', livello: l,
      casa: n.casa || '', ospite: n.ospite || '', logoCasa: n.logoCasa || '', logoOspite: n.logoOspite || '',
      a: c[0], b: c[1], sa: c[2], sb: c[3], finita: c[4] === 2, aSet: punti.set === 3,
      numeroSet: Math.min(3, c[2] + c[3] + 1),
      /* Nomi arrivati e nessuna squadra: il campo e' libero, niente 0-0. */
      libero: !!info && !n.casa && !n.ospite
    };
  }

  function ora(d) { return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }

  window.Raduno = { LIVELLI: LIVELLI, el: el, scrivi: scrivi, nastro: nastro, logo: logo, setVinti: setVinti, segnaSet: segnaSet, campo: campo, ora: ora };
})();
