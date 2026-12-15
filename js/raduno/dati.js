/* Raduno Volley S3 — chiede i punteggi e decide quando richiederli (usato dalla TV e dal telefono del pubblico; chi: 'segna' = elenco campi dei segnapunti).
   - L'intervallo lo dice la risposta ("p" telefoni, "tv" TV, in secondi); se manca vale quello di riserva.
   - Telefoni: uno scarto casuale, cosi' non chiedono tutti nello stesso istante.
   - A schermo spento o scheda nascosta nessuna richiesta; al ritorno si richiede subito, se e' ora.
   - Dopo un errore si aspetta sempre di piu' e restano a schermo gli ultimi punteggi buoni.
   - Nomi e loghi si scaricano solo quando cambia la versione. */
(function (fuori, fabbrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabbrica();
  else fuori.RadunoDati = fabbrica();
})(this, function () {
  'use strict';

  var RISERVA = { tv: 3, p: 15, segna: 5 };       /* secondi, se la risposta non lo dice */
  var MASSIMO = { tv: 15, p: 120, segna: 15 };     /* attesa massima dopo tanti errori */
  var SCADENZA = 8000;                  /* ms: oltre, la richiesta vale come errore */

  /** Millisecondi da aspettare. chi: 'tv' | 'p' | 'segna'; errori: quanti di fila; caso: numero da 0 a 1. */
  function attesa(chi, risposta, errori, caso) {
    var s = risposta && +risposta[chi];
    if (!(s >= 2 && s <= 300)) s = RISERVA[chi];
    if (errori > 0) s = Math.max(s, Math.min(MASSIMO[chi], s * Math.pow(2, errori)));
    /* Telefoni: da 0 a un quarto in piu' (15 s -> da 15 a 18,75), il doppio dopo un errore. La TV e' una sola. */
    var scarto = chi !== 'p' ? 0 : s * (errori > 0 ? 0.5 : 0.25) * caso;
    return Math.round((s + scarto) * 1000);
  }

  /** La risposta ha la forma prevista? Una pagina d'errore o un proxy del Wi-Fi non devono cancellare i punteggi. */
  function valida(r) {
    return !!r && Array.isArray(r.c) && r.c.length === 6 && r.c.every(function (c) {
      return Array.isArray(c) && c.length >= 5 && c.every(function (n) { return typeof n === 'number' && isFinite(n); });
    });
  }

  /**
   * avvia({ chi, config, suDati(punti, info), suStato({ fermo, dalle }) })
   * fermo = i punteggi a schermo potrebbero essere vecchi; dalle = quando sono arrivati gli ultimi buoni (Date o null).
   */
  function avvia(o) {
    var punti = null, info = null, errori = 0, ultimo = null, timer = null, inCorso = false, prossima = 0;

    function scarica(url) {
      var ctrl = new AbortController();
      var t = setTimeout(function () { ctrl.abort(); }, SCADENZA);
      return fetch(url, { signal: ctrl.signal, credentials: 'omit' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).finally(function () { clearTimeout(t); });
    }

    function programma() {
      clearTimeout(timer);
      var ms = attesa(o.chi, punti, errori, Math.random());
      prossima = Date.now() + ms;
      if (!document.hidden) timer = setTimeout(chiedi, ms);
    }

    function chiedi() {
      if (inCorso || document.hidden) return;
      inCorso = true;
      scarica(o.config.punti).then(function (r) {
        if (!valida(r)) throw new Error('risposta non valida');
        punti = r; errori = 0; ultimo = r.fermo ? ultimo : new Date();
        o.suDati(punti, info);
        o.suStato({ fermo: !!r.fermo, dalle: ultimo });
        if (info && info.v === r.v) return;
        /* I punteggi sono gia' a schermo: se i nomi non arrivano si riprova al giro dopo, senza bloccarli. */
        return scarica(o.config.info + r.v).then(function (i) {
          if (!i || !Array.isArray(i.campi) || i.campi.length !== 6) return;
          info = i;
          o.suDati(punti, info);
        }).catch(function () { /* al giro dopo */ });
      }).catch(function () {
        errori++;
        /* Un solo inciampo non si segnala: il giro dopo di solito va bene. */
        if (errori > 1 || !punti) o.suStato({ fermo: true, dalle: ultimo });
      }).then(function () { inCorso = false; programma(); });
    }

    document.addEventListener('visibilitychange', function () {
      clearTimeout(timer);
      if (document.hidden || inCorso) return;
      /* Chi accende e spegne lo schermo di continuo non fa piu' richieste degli altri. */
      timer = setTimeout(chiedi, Math.max(0, prossima - Date.now()));
    });
    window.addEventListener('online', function () { errori = 0; clearTimeout(timer); timer = setTimeout(chiedi, Math.random() * 1000); });
    chiedi();
  }

  return { avvia: avvia, attesa: attesa, valida: valida };
});
