/* Raduno Volley S3 — telefono di chi segna (/raduno-segna).

   Letture: NIENTE ascolto continuo del documento. Con sei telefoni in ascolto ogni punto costerebbe sei letture (circa
   39.000 in una serata, su 50.000 al giorno). Il documento si legge solo quando si entra in un campo o quando il server
   rifiuta un punteggio; l'elenco dei campi e i subentri si vedono da /api/raduno, che e' in CDN.

   Scritture: un invio alla volta, sempre il punteggio completo e sempre l'ultimo. Finche' il server non conferma, il
   punteggio resta anche in localStorage: si puo' ricaricare la pagina senza perderlo. */
(function () {
  'use strict';
  var R = window.Raduno, S = window.RadunoSegna, auth = window.auth, doc = window.db.collection('raduni').doc('corrente');
  var CHIAVE = 'vv-raduno-segna', PAUSA = 600;      /* ms tra un invio e il successivo */
  var utente = null, nome = '', punti = null, info = null, avviato = false;
  var mio = null;            /* { uid, campo (0-5), formula, turni, nomi, c, sporco } : il campo che sto segnando io */
  var inVolo = false, lento = false, chiede = false, occupato = false, tImmediato = null, tLento = null;

  function $(id) { return document.getElementById(id); }
  function mostra(quale) { ['attesa', 'accesso', 'negato', 'elenco', 'segna'].forEach(function (id) { $(id).hidden = id !== quale; }); }
  function vietato(e) { return e && e.code === 'permission-denied'; }

  /* Una memoria per ogni accesso: se sullo stesso telefono entra un'altra persona, i punti in coda della prima restano. */
  function chiaveMia() { return CHIAVE + '-' + utente.uid; }
  function salva() {
    if (!utente) return;
    try { if (mio) localStorage.setItem(chiaveMia(), JSON.stringify(mio)); else localStorage.removeItem(chiaveMia()); } catch (e) { /* memoria piena o bloccata: si continua */ }
  }
  function ricorda() {
    try { var m = JSON.parse(localStorage.getItem(chiaveMia())); return m && m.uid === utente.uid && m.c && m.campo >= 0 && m.campo < 6 ? m : null; } catch (e) { return null; }
  }

  /* ---------------- accesso ---------------- */

  $('modulo').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var b = $('entra');
    b.disabled = true; R.scrivi($('errore'), '');
    auth.signInWithEmailAndPassword($('email').value.trim(), $('password').value).catch(function (e) {
      R.scrivi($('errore'), e.code === 'auth/network-request-failed' ? 'Manca la rete. Riprova.' :
        e.code === 'auth/too-many-requests' ? 'Troppi tentativi. Aspetta qualche minuto.' : 'Email o password non corrette.');
    }).then(function () { b.disabled = false; });
  });
  ['esci', 'esciNegato'].forEach(function (id) { $(id).addEventListener('click', function () { auth.signOut(); }); });
  $('riprova').addEventListener('click', function () { if (utente) abilitato(); });

  /* Chi entra dopo un altro accesso riparte da una pagina nuova: un invio rimasto in attesa del primo terrebbe fermi i
     punti del secondo. Si ricarica quando il nuovo accesso e' riuscito (quindi la rete c'e'), non all'uscita. */
  var entratoPrima = false;
  auth.onAuthStateChanged(function (u) {
    utente = u; mio = null; chiede = false;
    if (!u) return mostra('accesso');
    if (entratoPrima) { mostra('attesa'); return window.location.reload(); }
    entratoPrima = true;
    $('password').value = '';
    mio = ricorda();
    if (mio) { nome = mio.c.nome; apriMio(); avvia(); if (mio.sporco) invia(); else verifica(); return; }
    abilitato();
  });

  /* Chi puo' segnare: un documento per account in raduniSegnapunti, lo stesso che controllano le regole. */
  function abilitato() {
    mostra('attesa');
    R.scrivi($('attesaTesto'), 'Un momento');
    $('riprova').hidden = true;
    window.db.collection('raduniSegnapunti').doc(utente.uid).get({ source: 'server' }).then(function (s) {
      if (!s.exists || s.data().attivo !== true) return mostra('negato');
      nome = String(s.data().nome || 'Segnapunti').slice(0, 40);
      mostra('elenco'); avvia(); disegnaElenco();
    }).catch(function (e) {
      if (vietato(e)) return mostra('negato');
      R.scrivi($('attesaTesto'), 'Manca la rete.');
      $('riprova').hidden = false;
    });
  }

  /* ---------------- elenco dei campi (dalla CDN) ---------------- */

  var righe = [];
  for (var k = 0; k < 6; k++) (function (i) {
    var l = R.LIVELLI[i % 3], b = R.el('button', 'sg-riga');
    b.type = 'button';
    b.appendChild(R.el('span', 'sg-numero rd-' + l.classe, i + 1));
    var mezzo = R.el('span', 'sg-nomi'), r = { nodo: b, casa: R.el('span'), ospite: R.el('span'), risultato: R.el('span', 'sg-risultato'), sotto: R.el('span', 'sg-sotto') };
    mezzo.appendChild(r.casa); mezzo.appendChild(r.ospite); mezzo.appendChild(r.sotto);
    b.appendChild(mezzo); b.appendChild(r.risultato);
    b.addEventListener('click', function () { scegli(i); });
    $('campi').appendChild(b);
    righe[i] = r;
  })(k);

  function disegnaElenco() {
    if (!punti) return;
    for (var i = 0; i < 6; i++) {
      var c = R.campo(i, punti, info), r = righe[i];
      R.scrivi(r.casa, c.libero ? 'Campo libero' : c.casa); R.scrivi(r.ospite, c.ospite);
      R.scrivi(r.sotto, c.livello.nome + ' ' + c.livello.contro + ', ' + c.gioco + (c.finita ? ', finita' : c.aSet && !c.libero ? ', set ' + c.sa + '-' + c.sb : ''));
      R.scrivi(r.risultato, c.libero ? '' : c.a + '-' + c.b);
      r.nodo.disabled = c.libero;
    }
  }

  function avvia() {
    if (avviato) return;
    avviato = true;
    if (navigator.wakeLock) {
      var sveglio = function () { if (!document.hidden) navigator.wakeLock.request('screen').catch(function () {}); };
      sveglio(); document.addEventListener('visibilitychange', sveglio);
    }
    var caduta = false;
    window.RadunoDati.avvia({
      chi: 'segna', config: window.RADUNO_CONFIG,
      suDati: function (p, i) {
        var cambiati = punti && punti.v !== p.v;
        punti = p; info = i;
        disegnaElenco(); disegna();
        /* Subentrato un altro telefono (presa piu' alta della mia) o cambiati i turni: si rilegge il documento. */
        if (mio && !inVolo && !occupato && (cambiati || p.c[mio.campo][5] > mio.c.presa)) verifica();
        /* La rete e' tornata ma il database aspetta ancora: lo si fa ripartire subito. */
        if (caduta && inVolo && lento) window.db.disableNetwork().then(function () { return window.db.enableNetwork(); });
        caduta = false;
      },
      suStato: function (s) { if (s.fermo) caduta = true; }
    });
  }

  /* ---------------- prendere un campo ---------------- */

  /* Finestra di conferma nella pagina (elemento <dialog>). */
  function domanda(testo, si) {
    var d = $('domanda');
    R.scrivi($('domandaTesto'), testo);
    d.returnValue = '';
    d.onclose = function () { if (d.returnValue === 'si') si(); };
    d.showModal();
  }
  function avvisoElenco(t) { R.scrivi($('avvisoElenco'), t || ''); $('avvisoElenco').hidden = !t; }

  function leggi() {
    return doc.get({ source: 'server' }).then(function (s) {
      if (!s.exists) throw new Error('nessun raduno');
      return s.data();
    });
  }
  function finito() { occupato = false; $('campi').removeAttribute('aria-busy'); }

  function scegli(i) {
    if (occupato) return;
    occupato = true; avvisoElenco(''); $('campi').setAttribute('aria-busy', 'true');
    leggi().then(function (d) {
      var c = d['c' + (i + 1)];
      if (!d.aperto || !c) { finito(); return avvisoElenco('Il raduno non è aperto.'); }
      if (!c.p && !S.prossima(c, d['t' + (i + 1)])) { finito(); return avvisoElenco('Su questo campo non ci sono partite.'); }
      if (!c.chi) return prendi(i, c.presa);
      finito();
      domanda((c.chi === utente.uid ? 'Questo campo è già aperto con il tuo accesso, forse su un altro telefono.' : 'Lo segna già ' + c.nome + '.') + ' Vuoi segnare tu?',
        function () { occupato = true; prendi(i, c.presa); });
    }).catch(function () { finito(); avvisoElenco('Manca la rete. Riprova.'); });
  }

  /* Transazione: il punteggio si prende com'e' in quel momento, senza toccarlo. */
  function prendi(i, presa) {
    var chiave = 'c' + (i + 1), nuovo, formula, turni, nomi;
    window.db.runTransaction(function (t) {
      return t.get(doc).then(function (s) {
        var d = s.data(), c = d[chiave], cambi = {};
        if (c.presa !== presa) throw new Error('gia preso');
        turni = d['t' + (i + 1)] || []; formula = d.formula;
        nuovo = S.prendi(c, utente.uid, nome, turni); nomi = S.nomi(d, i + 1, nuovo.p);
        cambi[chiave] = nuovo;
        t.update(doc, cambi);
      });
    }).then(function () {
      finito();
      mio = { uid: utente.uid, campo: i, formula: formula, turni: turni, nomi: nomi, c: nuovo, sporco: false };
      salva(); apriMio();
    }).catch(function (e) {
      finito();
      if (e.message === 'gia preso') return scegli(i);
      avvisoElenco(vietato(e) ? 'Il raduno non è aperto.' : 'Manca la rete. Riprova.');
    });
  }

  /** Il campo non e' piu' mio: si torna all'elenco e si dice perche'. */
  function perso(testo) {
    mio = null; chiede = false; salva();
    mostra('elenco'); disegnaElenco(); avvisoElenco(testo);
  }

  /** Rilegge il documento e controlla che il campo sia ancora di questo telefono. */
  function verifica() {
    if (!mio || occupato) return;
    occupato = true;
    var m = mio;
    leggi().then(function (d) {
      finito();
      if (mio !== m) return;
      var c = d['c' + (m.campo + 1)];
      if (!d.aperto) return perso('Il raduno è chiuso.');
      if (c.presa !== m.c.presa) return perso('Il campo ' + (m.campo + 1) + ' adesso lo segna ' + (c.chi === utente.uid ? 'un altro telefono con il tuo accesso' : c.nome) + '.');
      m.formula = d.formula; m.turni = d['t' + (m.campo + 1)] || []; m.nomi = S.nomi(d, m.campo + 1, m.c.p);
      if (m.sporco) return m.rifiutato ? perso('Il server non ha accettato il punteggio del campo ' + (m.campo + 1) + '. Riapri il campo e controlla i punti.') : invia();
      if (!S.uguali(c, m.c)) m.c = c;
      salva(); disegna();
    }).catch(function (e) {
      finito();
      if (mio !== m) return;
      if (vietato(e)) { perso(''); return mostra('negato'); }
      if (m.rifiutato) setTimeout(function () { if (mio === m) verifica(); }, 3000);
    });
  }

  /* ---------------- segnare ---------------- */

  function cambia(c) {
    chiede = false;
    if (mio && c !== mio.c) { mio.c = c; mio.sporco = true; salva(); programma(); }
    disegna();
  }

  function programma() { if (!inVolo && !tImmediato) invia(); }

  function invia() {
    if (inVolo || !mio || !mio.sporco) return;
    var m = mio, inviato = m.c, cambi = {};
    cambi['c' + (m.campo + 1)] = inviato;
    inVolo = true;
    /* Senza rete l'invio resta in attesa e parte da solo al ritorno: l'avviso quindi va a tempo. */
    tLento = setTimeout(function () { lento = true; disegna(); }, 2500);
    var chiudi = function () { clearTimeout(tLento); inVolo = false; lento = false; };
    doc.update(cambi).then(function () {
      chiudi();
      if (mio !== m) return;
      if (S.uguali(m.c, inviato)) { m.sporco = false; salva(); }
      else tImmediato = setTimeout(function () { tImmediato = null; invia(); }, PAUSA);
      disegna();
    }, function (e) {
      chiudi();
      if (mio !== m) return;
      if (vietato(e)) { m.rifiutato = true; return verifica(); }
      lento = true; disegna();
      tImmediato = setTimeout(function () { tImmediato = null; invia(); }, 3000);
    });
  }

  function squadra(lato, id) {
    $('piu-' + id).addEventListener('click', function () { if (mio) cambia(S.punto(mio.c, lato, 1)); });
    $('meno-' + id).addEventListener('click', function () { if (mio) cambia(S.punto(mio.c, lato, -1)); });
    var set = R.setVinti();
    $('set-' + id).appendChild(set);
    return { nome: $('nome-' + id), punti: $('punti-' + id), boxSet: $('set-' + id), set: set, tasti: [$('piu-' + id), $('meno-' + id)] };
  }
  var casa = squadra('a', 'casa'), ospite = squadra('b', 'ospite');

  $('fine').addEventListener('click', function () {
    if (!mio) return;
    var f = S.fondo(mio.c, mio.formula, chiede);
    if (f.azione === 'chiedi') { chiede = true; return disegna(); }
    if (f.azione === 'fine') return cambia(S.fine(mio.c, mio.formula));
    if (f.azione === 'riapri') return cambia(S.riapri(mio.c));
    chiede = false; disegna();
  });
  $('annulla').addEventListener('click', function () { chiede = false; disegna(); });
  /* La partita dopo chiede la rete: l'elenco si rilegge, perche' dal pannello puo' essere appena cambiato. Prima di
     tutto i punti di quella finita devono essere arrivati. */
  $('prossima').addEventListener('click', function () {
    if (!mio || occupato) return;
    if (mio.sporco) return avvisaRete('Aspetta: ci sono punti non ancora inviati');
    var m = mio, chiave = 'c' + (m.campo + 1), nuovo, turni, nomi;
    occupato = true; $('prossima').disabled = true;
    window.db.runTransaction(function (t) {
      return t.get(doc).then(function (s) {
        var d = s.data(), c = d[chiave], cambi = {};
        if (!d.aperto || c.presa !== m.c.presa || !S.uguali(c, m.c)) throw new Error('cambiato');
        turni = d['t' + (m.campo + 1)] || [];
        nuovo = S.inizia(c, S.prossima(c, turni)); nomi = S.nomi(d, m.campo + 1, nuovo.p);
        if (nuovo === c) return;
        cambi[chiave] = nuovo;
        t.update(doc, cambi);
      });
    }).then(function () {
      finito();
      if (mio !== m) return;
      m.c = nuovo; m.turni = turni; m.nomi = nomi; salva(); disegna();
    }, function (e) {
      finito();
      if (mio !== m) return;
      if (e.message === 'cambiato' || vietato(e)) return verifica();
      disegna(); avvisaRete('Manca la rete. Riprova.');
    });
  });
  function avvisaRete(t) { R.scrivi($('rete'), t); $('rete').hidden = false; }
  $('cambia').addEventListener('click', function () {
    if (!mio) return;
    if (mio.sporco) return avvisaRete('Aspetta: ci sono punti non ancora inviati');
    mio = null; chiede = false; salva(); avvisoElenco(''); mostra('elenco'); disegnaElenco();
  });

  function apriMio() { mostra('segna'); disegna(); }


  function disegna() {
    if (!mio) return;
    var i = mio.campo, c = mio.c, l = R.LIVELLI[i % 3], n = mio.nomi && mio.nomi.p === c.p ? mio.nomi : null, tre = mio.formula === 3, finita = c.stato === 'finita';
    $('testa').className = 'sg-testa rd-' + l.classe;
    R.scrivi($('titolo'), 'Campo ' + (i + 1) + (tre && !finita ? ', set ' + Math.min(3, c.sa + c.sb + 1) : ''));
    R.scrivi($('sotto'), l.nome + ' ' + l.contro + ', ' + (i < 3 ? 'Volley' : 'Spike') + (finita ? ', finita' : ''));
    [[casa, n ? n.casa || 'Prima squadra' : 'Carico le squadre', c.a, c.sa], [ospite, n ? n.ospite || 'Seconda squadra' : 'Carico le squadre', c.b, c.sb]].forEach(function (x) {
      R.scrivi(x[0].nome, x[1]); R.scrivi(x[0].punti, x[2]);
      x[0].boxSet.hidden = !tre; R.segnaSet(x[0].set, x[3]);
      x[0].tasti.forEach(function (t) { t.disabled = finita || !n; }   /* senza i nomi veri non si segna: si darebbe il punto alla squadra sbagliata */);
    });
    $('rete').hidden = !lento;
    if (lento) R.scrivi($('rete'), 'Punti non ancora inviati. Continua pure, partono da soli');
    var f = S.fondo(c, mio.formula, chiede);
    R.scrivi($('avviso'), f.avviso);
    R.scrivi($('fine'), f.tasto); $('fine').hidden = !f.tasto; $('annulla').hidden = !f.annulla;
    $('prossima').hidden = !finita || !S.prossima(c, mio.turni); $('prossima').disabled = occupato;
    $('fine').classList.toggle('pieno', chiede && f.azione !== 'riapri');
  }
})();
