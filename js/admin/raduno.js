/* Victor Volley — Admin: Raduno S3 (VVW-63). Squadre, loghi, partite in ordine per campo, formula, chi può segnare.
   Dipende da window.Admin e da RadunoCalc (js/admin/raduno-calc.js); espone window.Admin.raduno.

   Letture: NIENTE ascolto continuo. Il documento si legge all'apertura, dentro ogni salvataggio (transazione) e quando
   /api/raduno dice che qualcosa è cambiato; i punteggi dal vivo arrivano da /api/raduno, che è in CDN.
   Scritture: solo i campi cambiati, sempre con «versione» più uno (lo chiedono le regole di Firestore). */
(function () {
  'use strict';
  var A = window.Admin, R = window.RadunoCalc, esc = A.esc;
  var OGNI = 10000;                    /* ms tra una richiesta dei punteggi e l'altra, solo a sezione aperta */
  var doc = db.collection('raduni').doc('corrente');
  var dati = null, coda = Promise.resolve(), orologio = null, leggendo = false;
  var nodi = {};                       /* riga di ogni partita: si sposta, non si ricrea (il fuoco resta sul tasto) */
  var partitaAperta = null, squadraAperta = null, logoScelto = '', caricamento = 0;

  function $(id) { return document.getElementById(id); }
  function visibile() { return !$('sectionRaduno').classList.contains('is-hidden'); }
  function annuncia(testo) { $('raStato').textContent = testo; }
  function errore(e) {
    if (e && e.code === 'permission-denied') return 'Il raduno lo può modificare solo il presidente.';
    return e && !e.code && e.message ? e.message : 'Non salvato: controlla la rete e riprova.';
  }

  /* ---------------- lettura ---------------- */

  function render() {
    clearTimeout(orologio);
    $('raCorpo').classList.add('is-hidden');
    $('raVuoto').classList.remove('is-hidden');
    $('raVuoto').innerHTML = '<p>Caricamento…</p>';
    $('raSegnapunti').innerHTML = '';
    $('raSegnapuntiMostra').classList.remove('is-hidden');
    carica().then(ascolta);
  }

  function carica() {
    leggendo = true;
    return doc.get({ source: 'server' }).then(function (s) {
      dati = s.exists ? s.data() : null;
      disegna();
    }).catch(function (e) {
      console.error('[raduno]', e);
      if (dati && !$('raCorpo').classList.contains('is-hidden')) return;      /* resta quello che si vedeva */
      $('raVuoto').innerHTML = '<p role="alert">' + (e.code === 'permission-denied' ? 'Il raduno lo può vedere solo il presidente.' : 'Non riesco a caricare il raduno.') + '</p>' +
        '<button type="button" class="btn-ghost" id="raRiprova" style="margin-top:12px">Riprova</button>';
      $('raRiprova').addEventListener('click', render);
    }).then(function () { leggendo = false; });
  }

  function ascolta() {
    clearTimeout(orologio);
    if (!visibile()) return;
    var poi = function () { clearTimeout(orologio); orologio = setTimeout(ascolta, OGNI); };
    if (document.hidden || !dati) return poi();
    fetch('/api/raduno').then(function (r) { return r.ok ? r.json() : null; }).then(function (p) {
      if (p && dati && !leggendo) return punteggi(p);
    }).catch(function () { /* senza rete restano gli ultimi */ }).then(poi);
  }

  function punteggi(p) {
    var nuovi = R.daApi(dati, p);
    if (nuovi === 'rileggi') return carica();
    if (!nuovi) return;
    dati = nuovi;
    disegnaCampi(); disegnaImpostazioni();
  }

  /* ---------------- salvataggio ---------------- */

  /* Una modifica alla volta, calcolata sul documento letto in quel momento: due dirigenti insieme non si cancellano. */
  function modifica(operazione, detto) {
    coda = coda.then(function () {
      var ris, letto;
      return db.runTransaction(function (t) {
        return t.get(doc).then(function (s) {
          if (!s.exists) throw new Error('Il raduno non c’è più: ricarica la pagina.');
          letto = s.data();
          ris = operazione(letto);
          ris.cambi.versione = (letto.versione || 0) + 1;
          var scrivi = {};
          Object.keys(ris.cambi).forEach(function (k) { scrivi[k] = ris.cambi[k] === R.TOGLI ? firebase.firestore.FieldValue.delete() : ris.cambi[k]; });
          t.update(doc, scrivi);
        });
      }).then(function () {
        dati = R.applica(letto, ris.cambi);
        disegna();
        annuncia(detto);
        A.logWrite('raduno', 'corrente', 'Raduno S3', 'update', ris.registro);
        return true;
      });
    }).catch(function (e) {
      console.error('[raduno] salva', e);
      A.avviso(errore(e), 'errore');
      if (dati) disegna();             /* rimette interruttori e menu com'erano */
      return false;
    });
    return coda;
  }

  function crea() {
    var b = this;
    b.disabled = true;
    db.runTransaction(function (t) {
      return t.get(doc).then(function (s) { if (!s.exists) t.set(doc, R.nuovo()); });
    }).then(function () {
      A.logWrite('raduno', 'corrente', 'Raduno S3', 'create', [{ campo: '(record)', prima: null, dopo: 'presente' }]);
      return carica();
    }).catch(function (e) { b.disabled = false; A.avviso(errore(e), 'errore'); });
  }

  /* ---------------- disegno ---------------- */

  function disegna() {
    $('raVuoto').classList.toggle('is-hidden', !!dati);
    $('raCorpo').classList.toggle('is-hidden', !dati);
    if (!dati) {
      $('raVuoto').innerHTML = '<p>Il raduno non è ancora stato preparato.</p><button type="button" class="btn-primary" id="raCrea" style="margin-top:12px">Prepara il raduno</button>';
      $('raCrea').addEventListener('click', crea);
      return;
    }
    disegnaImpostazioni(); disegnaSquadre(); disegnaCampi();
  }

  /* Titolo e data si riscrivono solo se nessuno li sta cambiando: i punteggi arrivano ogni pochi secondi. */
  function testoCampo(id, valore) {
    var c = $(id);
    valore = valore || '';
    if (c.value === (c.dataset.salvato || '')) c.value = valore;
    c.dataset.salvato = valore;
  }

  function disegnaImpostazioni() {
    testoCampo('raTitolo', dati.titolo); testoCampo('raQuando', dati.quando);
    var bloccata = R.cominciato(dati);
    $('raFormula1').checked = dati.formula !== 3; $('raFormula3').checked = dati.formula === 3;
    $('raFormula1').disabled = $('raFormula3').disabled = bloccata;
    $('raFormulaNota').textContent = bloccata ? 'Bloccata: c’è già una partita cominciata o finita.' : 'Si può cambiare finché non comincia la prima partita.';
    $('raAperto').textContent = dati.aperto ? 'Aperto: chi è abilitato può scrivere i punti.' : 'Chiuso: nessuno può segnare.';
    $('raApri').textContent = dati.aperto ? 'Chiudi ai segnapunti' : 'Apri ai segnapunti';
    $('raAzzera').classList.toggle('is-hidden', dati.aperto || !bloccata);
  }

  function elencoSquadre() {
    return Object.keys(dati.squadre || {}).map(function (id) { return { id: id, nome: dati.squadre[id].nome, logo: dati.squadre[id].logo }; })
      .sort(function (a, b) { return a.nome.localeCompare(b.nome, 'it', { numeric: true }); });
  }
  function immagine(logo) {
    return R.logoValido(logo) ? '<img class="ra-logo" alt="" src="' + esc(logo.replace(/^assets\//, '/assets/')) + '">' : '<span class="ra-logo ra-logo--vuoto" aria-hidden="true"></span>';
  }

  function disegnaSquadre() {
    var tutte = elencoSquadre();
    $('raSquadreConto').textContent = tutte.length === 1 ? '1 squadra' : tutte.length + ' squadre';
    $('raSquadre').innerHTML = tutte.map(function (s) {
      var q = R.partiteDi(dati, s.id);
      return '<li class="ra-squadra">' + immagine(s.logo) + '<span class="ra-squadra-nome">' + esc(s.nome) +
        '<small>' + (q === 1 ? '1 partita' : q + ' partite') + (s.logo ? '' : ', senza logo') + '</small></span>' +
        '<button type="button" class="btn-icon" data-squadra="' + esc(s.id) + '" aria-label="' + esc('Modifica ' + s.nome) + '">' + A.EDIT_ICON_SM + '</button></li>';
    }).join('') || '<li class="ra-niente">Nessuna squadra: scrivile qui sopra.</li>';
  }

  function opzioni(sel, vuota) {
    var html = '<option value="">' + vuota + '</option>' + elencoSquadre().map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.nome) + '</option>'; }).join('');
    if (sel.dataset.html === html) return;      /* riscriverlo chiuderebbe un menu aperto */
    var scelta = sel.value;
    sel.dataset.html = html; sel.innerHTML = html;
    sel.value = scelta;
    if (sel.selectedIndex < 0) sel.value = '';
  }

  var ETICHETTE = { giocata: ['Giocata', 'chip--gray'], finita: ['Finita', 'chip--gray'], corso: ['In corso', 'chip--green'], pronta: ['In campo', 'chip--blue'], dopo: ['', ''] };

  function rigaPartita(n, t, posto) {
    var s = R.stato(dati, n, t.id), e = ETICHETTE[s], nome = R.titoloPartita(dati, t), r = R.risultato(dati, n, t.id);
    var tasto = function (azione, attivo, etichetta, dentro) {
      return '<button type="button" class="btn-icon" data-azione="' + azione + '" aria-label="' + esc(etichetta + ' ' + nome) + '"' + (attivo ? '' : ' disabled') + '>' + dentro + '</button>';
    };
    return '<span class="ra-posto">' + posto + '</span><span class="ra-nomi"><span>' + esc(R.nomeSquadra(dati, t.casa)) + '</span><span>' + esc(R.nomeSquadra(dati, t.ospite)) + '</span>' +
      (e[0] ? '<span><span class="chip ' + e[1] + '">' + e[0] + (r ? ' ' + esc(r) : '') + '</span></span>' : '') + '</span><span class="ra-tasti">' +
      (s === 'dopo' ? tasto('su', R.puoSpostare(dati, n, t.id, -1), 'Anticipa', '<span aria-hidden="true">↑</span>') + tasto('giu', R.puoSpostare(dati, n, t.id, 1), 'Posticipa', '<span aria-hidden="true">↓</span>') : '') +
      tasto('cambia', true, 'Modifica', A.EDIT_ICON_SM) + '</span>';
  }

  function disegnaCampi() {
    var vivi = {}, fuoco = document.activeElement, riga = fuoco && fuoco.closest ? fuoco.closest('.ra-partita') : null, azione = riga && fuoco.dataset.azione;
    R.CAMPI.forEach(function (n) {
      var campo = $('raCampo' + n), lista = campo.querySelector('.ra-partite'), t = R.turni(dati, n);
      campo.querySelector('.ra-orfana').classList.toggle('is-hidden', !R.orfana(dati, n));
      campo.querySelector('.ra-conto').textContent = t.length === 1 ? '1 partita' : t.length + ' partite';
      t.forEach(function (x, i) {
        var li = nodi[x.id], html = rigaPartita(n, x, i + 1);
        vivi[x.id] = true;
        if (!li) { li = nodi[x.id] = document.createElement('li'); li.className = 'ra-partita'; li.dataset.id = x.id; }
        if (li._html !== html) { li._html = html; li.innerHTML = html; }
        if (lista.children[i] !== li) lista.insertBefore(li, lista.children[i] || null);
      });
      while (lista.children.length > t.length) lista.removeChild(lista.lastChild);
      opzioni($('raCasa' + n), 'Prima squadra'); opzioni($('raOspite' + n), 'Seconda squadra');
    });
    /* Il fuoco resta sul tasto premuto; se si è spento (prima o ultima riga) va al primo tasto della stessa partita. */
    if (azione && riga.isConnected && !riga.contains(document.activeElement)) {
      var b = riga.querySelector('[data-azione="' + azione + '"]:not([disabled])') || riga.querySelector('button:not([disabled])');
      if (b) b.focus();
    }
    Object.keys(nodi).forEach(function (id) { if (!vivi[id]) delete nodi[id]; });
  }

  /* I sei riquadri si costruiscono una volta sola: così un menu aperto non si richiude quando arrivano i punteggi. */
  $('raCampi').innerHTML = R.CAMPI.map(function (n) {
    return '<section class="ra-campo" id="raCampo' + n + '" data-campo="' + n + '" aria-labelledby="raCampoT' + n + '">' +
      '<header><h3 id="raCampoT' + n + '">' + R.nomeCampo(n) + '</h3><span>' + R.descrizione(n) + '</span><span class="ra-conto"></span></header>' +
      '<p class="ra-orfana is-hidden">La partita in campo non è più in elenco: in TV mancano i nomi. <button type="button" class="btn-ghost" data-azione="rimetti">Rimettila</button></p>' +
      '<ol class="ra-partite"></ol>' +
      '<form class="ra-nuova" aria-label="Nuova partita sul campo ' + n + '">' +
        '<label for="raCasa' + n + '" class="ra-nascosto">Prima squadra</label><select id="raCasa' + n + '" class="form-input"></select>' +
        '<label for="raOspite' + n + '" class="ra-nascosto">Seconda squadra</label><select id="raOspite' + n + '" class="form-input"></select>' +
        '<button type="submit" class="btn-ghost">Aggiungi partita</button></form>' +
      '<details class="ra-incolla"><summary>Incolla un elenco</summary><form aria-label="Elenco di partite per il campo ' + n + '">' +
        '<label for="raElenco' + n + '" class="form-label">Una partita per riga: Alfa - Beta</label>' +
        '<textarea id="raElenco' + n + '" class="form-input" rows="5" spellcheck="false"></textarea>' +
        '<button type="submit" class="btn-ghost">Aggiungi tutte</button></form></details></section>';
  }).join('');

  /* ---------------- partite ---------------- */

  $('raCampi').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var n = +ev.target.closest('.ra-campo').dataset.campo, casa = $('raCasa' + n), ospite = $('raOspite' + n), b = ev.target.querySelector('button');
    if (ev.target.closest('.ra-incolla')) return incolla(n, b);
    var c = casa.value, o = ospite.value;
    if (!c || !o || c === o) {
      (c ? ospite : casa).focus();
      A.avviso(c && c === o ? 'Le due squadre devono essere diverse.' : 'Scegli tutte e due le squadre.');
      return;
    }
    b.disabled = true;
    modifica(function (d) { return R.aggiungi(d, n, c, o); }, 'Partita aggiunta sul campo ' + n).then(function (ok) {
      b.disabled = false;
      if (ok) { casa.value = ''; ospite.value = ''; casa.focus(); }
    });
  });

  function incolla(n, b) {
    var testo = $('raElenco' + n);
    b.disabled = true;
    modifica(function (d) { return R.aggiungiElenco(d, n, testo.value); }, 'Partite aggiunte sul campo ' + n).then(function (ok) {
      b.disabled = false;
      if (ok) testo.value = '';
      testo.focus();
    });
  }

  $('raCampi').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-azione]');
    if (!b) return;
    var n = +b.closest('.ra-campo').dataset.campo, riga = b.closest('.ra-partita'), id = riga ? riga.dataset.id : R.orfana(dati, n), quale = b.dataset.azione;
    if (quale === 'su' || quale === 'giu') {
      var dir = quale === 'su' ? -1 : 1;
      modifica(function (d) { return R.sposta(d, n, id, dir); }, 'Partita ' + (dir < 0 ? 'anticipata' : 'posticipata') + ' sul campo ' + n);
    } else apriPartita(n, id, quale === 'rimetti');
  });

  function trova(n, id) { return R.turni(dati, n).filter(function (x) { return x.id === id; })[0]; }

  function apriPartita(n, id, rimetti) {
    var t = trova(n, id) || {}, libera = !rimetti && R.stato(dati, n, id) === 'dopo';
    partitaAperta = { n: n, id: id, rimetti: rimetti };
    $('raPartitaTitolo').textContent = rimetti ? 'Rimetti la partita in campo' : 'Modifica partita';
    $('raPartitaCampo').innerHTML = R.CAMPI.map(function (k) { return '<option value="' + k + '">' + R.nomeCampo(k) + ', ' + R.descrizione(k) + '</option>'; }).join('');
    $('raPartitaCampo').value = n; $('raPartitaCampo').disabled = !libera;
    opzioni($('raPartitaCasa'), 'Prima squadra'); opzioni($('raPartitaOspite'), 'Seconda squadra');
    $('raPartitaCasa').value = t.casa || ''; $('raPartitaOspite').value = t.ospite || '';
    $('raPartitaNota').textContent = libera ? '' : 'È già in campo o già giocata: si possono correggere solo le squadre, i punti restano.';
    $('raPartitaTogli').classList.toggle('is-hidden', !libera);
    A.openModal('raPartitaModal');
  }

  $('raPartitaForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var p = partitaAperta, casa = $('raPartitaCasa').value, ospite = $('raPartitaOspite').value, altro = +$('raPartitaCampo').value, b = $('raPartitaSalva');
    if (!p || b.disabled) return;
    b.disabled = true;
    modifica(function (d) { return p.rimetti ? R.rimetti(d, p.n, p.id, casa, ospite) : R.cambia(d, p.n, p.id, casa, ospite, altro); }, 'Partita salvata').then(function (ok) {
      b.disabled = false;
      if (ok) A.closeModal('raPartitaModal');
    });
  });
  $('raPartitaTogli').addEventListener('click', function () {
    var p = partitaAperta, t = trova(p.n, p.id);
    if (!t) return A.closeModal('raPartitaModal');
    A.confirm('Togliere ' + R.titoloPartita(dati, t) + ' dal campo ' + p.n + '?', function () {
      modifica(function (d) { return R.togli(d, p.n, p.id); }, 'Partita tolta').then(function (ok) { if (ok) A.closeModal('raPartitaModal'); });
    }, 'Togli');
  });

  /* ---------------- squadre e loghi ---------------- */

  /* Loghi già nel sito: le squadre del calendario, che il pannello ha già in memoria (nessuna lettura in più).
     logo_casa può essere quello di Set Point Pulse (VV.applyGironeLogos), che le pagine del raduno non caricano: in quel
     caso vale l'originale scritto sulla partita. */
  function loghiDelSito() {
    var visti = {};
    VV.getPartite().forEach(function (p) {
      [[p.squadra_casa, p.logo_casa], [p.squadra_casa, p.logo_casa_orig], [p.squadra_ospite, p.logo_ospite], [p.squadra_ospite, p.logo_ospite_orig]].forEach(function (x) {
        var nome = String(x[0] || '').trim(), k = nome.toLowerCase();
        if (k && !visti[k] && R.logoValido(x[1])) visti[k] = { nome: nome, logo: x[1] };
      });
    });
    return visti;
  }

  $('raSquadreForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var b = ev.target.querySelector('button'), righe = $('raSquadreNuove').value.split('\n'), sito = loghiDelSito(), loghi = {};
    Object.keys(sito).forEach(function (k) { loghi[k] = sito[k].logo; });
    b.disabled = true;
    modifica(function (d) { return R.aggiungiSquadre(d, righe, loghi); }, 'Squadre aggiunte').then(function (ok) {
      b.disabled = false;
      if (ok) $('raSquadreNuove').value = '';
      $('raSquadreNuove').focus();
    });
  });

  $('raSquadre').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-squadra]');
    if (!b) return;
    var s = dati.squadre[b.dataset.squadra], sito = loghiDelSito();
    squadraAperta = b.dataset.squadra; caricamento++;
    $('raSquadraNome').value = s.nome;
    $('raSquadraSito').innerHTML = '<option value="">Scegli…</option>' + Object.keys(sito).sort().map(function (k) { return '<option value="' + esc(sito[k].logo) + '">' + esc(sito[k].nome) + '</option>'; }).join('');
    $('raSquadraFile').value = '';
    $('raSquadraSalva').disabled = false;
    mostraLogo(s.logo, '');
    A.openModal('raSquadraModal');
  });

  function mostraLogo(logo, testo) {
    logoScelto = logo || '';
    $('raSquadraLogo').innerHTML = immagine(logoScelto);
    $('raSquadraLogoStato').textContent = testo || (logoScelto ? 'Logo pronto.' : 'Nessun logo: in TV si vede solo il nome.');
    $('raSquadraSenza').classList.toggle('is-hidden', !logoScelto);
  }
  /* Scelta fatta a mano: un caricamento ancora in corso non conta più. */
  function scegliLogo(logo) { caricamento++; $('raSquadraSalva').disabled = false; $('raSquadraFile').value = ''; mostraLogo(logo, ''); }
  $('raSquadraSito').addEventListener('change', function () { if (this.value) scegliLogo(this.value); });
  $('raSquadraSenza').addEventListener('click', function () { $('raSquadraSito').value = ''; scegliLogo(''); $('raSquadraSito').focus(); });

  /* Limiti del file: oltre, il browser resta bloccato a ridurre l'immagine. 25 milioni di punti = 5000 x 5000. */
  var LOGO_PESO = 10 * 1024 * 1024, LOGO_PUNTI = 25e6, LOGO_ATTESA = 30000;
  $('raSquadraFile').addEventListener('change', function () {
    var file = this.files[0], giro = ++caricamento, prima = logoScelto;
    if (!file) { $('raSquadraSalva').disabled = false; return; }
    var fallito = function (e, testo) {
      if (giro !== caricamento) return;
      caricamento++;      /* quello che arriva dopo non conta più */
      clearTimeout(attesa);
      console.error('[raduno] logo', e);
      $('raSquadraSalva').disabled = false;
      $('raSquadraFile').value = '';
      mostraLogo(prima, testo || 'Logo non caricato: riprova, meglio con un’immagine PNG o JPG.');
    };
    if (file.size > LOGO_PESO) return fallito(new Error('file di ' + file.size + ' byte'), 'Logo non caricato: il file pesa troppo, al massimo 10 MB.');
    var attesa = setTimeout(function () { fallito(new Error('tempo scaduto'), 'Logo non caricato: ci mette troppo. Controlla la rete e riprova.'); }, LOGO_ATTESA);
    $('raSquadraSalva').disabled = true;
    $('raSquadraLogoStato').textContent = 'Carico il logo…';
    /* logoPng non avvisa se il file non è un'immagine: lo si controlla prima (data: perché la CSP non ammette blob:). */
    var lettore = new FileReader(), prova = new Image();
    lettore.onerror = prova.onerror = function () { fallito(new Error('immagine non leggibile')); };
    lettore.onload = function () { prova.src = lettore.result; };
    prova.onload = function () {
      if (giro !== caricamento) return;
      if (prova.naturalWidth * prova.naturalHeight > LOGO_PUNTI) {
        return fallito(new Error(prova.naturalWidth + 'x' + prova.naturalHeight), 'Logo non caricato: l’immagine è troppo grande, al massimo 5000 × 5000 punti.');
      }
      A.cms.logoPng(file, 256, function (dataUrl, blob) {
        if (giro !== caricamento) return;
        if (!blob) return fallito(new Error('immagine non convertita'));
        window.PhotoDB.uploadImage(blob, 'raduno-' + Date.now() + '.png').then(function (j) {
          if (giro !== caricamento) return;
          clearTimeout(attesa);
          $('raSquadraSalva').disabled = false;
          $('raSquadraSito').value = '';
          mostraLogo(j.secure_url, 'Logo caricato: ora premi Salva.');
        }).catch(fallito);
      });
    };
    lettore.readAsDataURL(file);
  });

  $('raSquadraForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var id = squadraAperta, nome = $('raSquadraNome').value, logo = logoScelto, b = $('raSquadraSalva');
    if (!id || b.disabled) return;
    b.disabled = true;
    modifica(function (d) { return R.cambiaSquadra(d, id, nome, logo); }, 'Squadra salvata').then(function (ok) {
      b.disabled = false;
      if (ok) A.closeModal('raSquadraModal');
    });
  });
  $('raSquadraTogli').addEventListener('click', function () {
    var id = squadraAperta;
    A.confirm('Togliere ' + R.nomeSquadra(dati, id) + ' dal raduno?', function () {
      modifica(function (d) { return R.togliSquadra(d, id); }, 'Squadra tolta').then(function (ok) { if (ok) A.closeModal('raSquadraModal'); });
    }, 'Togli');
  });

  ['raPartitaModal', 'raSquadraModal'].forEach(function (id) {
    $(id).querySelectorAll('[data-chiudi]').forEach(function (b) { b.addEventListener('click', function () { caricamento++; A.closeModal(id); }); });
  });

  /* ---------------- impostazioni ---------------- */

  $('raTestiForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var titolo = $('raTitolo').value, quando = $('raQuando').value;
    modifica(function (d) { return R.testi(d, titolo, quando); }, 'Titolo e data salvati').then(function (ok) {
      if (!ok) return;
      $('raTitolo').value = $('raTitolo').dataset.salvato; $('raQuando').value = $('raQuando').dataset.salvato;
      A.avviso('Titolo e data salvati.', 'ok');
    });
  });
  [1, 3].forEach(function (f) {
    $('raFormula' + f).addEventListener('change', function () { modifica(function (d) { return R.formula(d, f); }, f === 3 ? 'Si gioca al meglio dei 3 set' : 'Si gioca a set unico'); });
  });
  $('raApri').addEventListener('click', function () {
    var si = !dati.aperto;
    A.confirm(si ? 'Aprire il raduno? Chi è abilitato potrà segnare i punti.' : 'Chiudere il raduno? Da quel momento nessuno potrà più segnare, nemmeno le partite in corso.', function () {
      modifica(function (d) { return R.apri(d, si); }, si ? 'Raduno aperto' : 'Raduno chiuso');
    }, si ? 'Apri' : 'Chiudi');
  });
  $('raAzzera').addEventListener('click', function () {
    A.confirm('Azzerare tutti i punteggi e i risultati dei 6 campi? Squadre e partite restano. Non si può annullare.', function () {
      modifica(R.azzera, 'Punteggi azzerati').then(function (ok) { if (ok) A.avviso('Punteggi azzerati: il raduno riparte dalla prima partita di ogni campo.', 'ok'); });
    }, 'Azzera');
  });

  /* ---------------- chi può segnare ---------------- */

  /* Si carica solo se serve: sono letture. L'elenco è di chi ha già un accesso (dirigenti e allenatori). */
  $('raSegnapuntiMostra').addEventListener('click', function () {
    var b = this;
    b.disabled = true;
    Promise.all(['raduniSegnapunti', 'dirigenti', 'allenatori'].map(function (c) { return db.collection(c).get(); })).then(function (r) {
      var gente = {}, attivi = {};
      r[0].forEach(function (s) { attivi[s.id] = s.data().attivo === true; gente[s.id] = { nome: s.data().nome || 'Senza nome', chi: 'Solo raduno' }; });
      [['Allenatore', r[2]], ['Dirigente', r[1]]].forEach(function (x) {
        x[1].forEach(function (s) {
          var p = s.data();
          if (p.senzaAccesso || !p.email) return;
          gente[s.id] = { nome: ((p.nome || '') + ' ' + (p.cognome || '')).trim() || p.email, chi: x[0] };
        });
      });
      $('raSegnapunti').innerHTML = Object.keys(gente).sort(function (a, z) { return gente[a].nome.localeCompare(gente[z].nome, 'it'); }).map(function (uid) {
        return '<li><label><input type="checkbox" value="' + esc(uid) + '" data-nome="' + esc(gente[uid].nome) + '"' + (attivi[uid] ? ' checked' : '') + '> ' + esc(gente[uid].nome) + ' <small>' + gente[uid].chi + '</small></label></li>';
      }).join('') || '<li class="ra-niente">Nessuno ha ancora un accesso.</li>';
      b.classList.add('is-hidden');
      var primo = $('raSegnapunti').querySelector('input');
      if (primo) primo.focus();
    }).catch(function (e) {
      console.error('[raduno] segnapunti', e);
      A.avviso(e.code === 'permission-denied' ? 'Questo elenco lo vede solo il presidente.' : 'Elenco non caricato: riprova.', 'errore');
    }).then(function () { b.disabled = false; });
  });
  $('raSegnapunti').addEventListener('change', function (ev) {
    var c = ev.target, si = c.checked, nome = c.dataset.nome;
    c.disabled = true;
    db.collection('raduniSegnapunti').doc(c.value).set({ nome: nome.slice(0, 40), attivo: si }).then(function () {
      annuncia(nome + (si ? ' può segnare' : ' non può più segnare'));
      A.logWrite('raduno', c.value, 'Raduno S3', 'update', [{ campo: 'Può segnare: ' + nome, prima: !si, dopo: si }]);
    }).catch(function (e) { c.checked = !si; A.avviso(errore(e), 'errore'); }).then(function () { c.disabled = false; c.focus(); });
  });

  /* ---- Interfaccia verso admin.js ---- */
  A.raduno = { render: render };
})();
