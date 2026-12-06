/* Victor Volley — validazione e stato di invio condivisi dai form pubblici (contatti, unisciti a noi).
   Errori sotto ogni campo (role="alert", aria-invalid, aria-describedby), focus sul primo campo errato,
   pulsante disattivato con testo "Invio in corso…", invio con timeout. */
var VVForm = (function () {
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function errorEl(field) {
    var id = field.id + '-err';
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('p');
      el.id = id;
      el.className = 'form-error';
      el.setAttribute('role', 'alert');
      el.hidden = true;
      field.parentNode.appendChild(el);
      field.setAttribute('aria-describedby', id);
      var clear = function () { setError(field, ''); };
      field.addEventListener('input', clear);
      field.addEventListener('change', clear);
    }
    return el;
  }

  function setError(field, msg) {
    var el = errorEl(field);
    el.textContent = msg;
    el.hidden = !msg;
    field.classList.toggle('is-invalid', !!msg);
    if (msg) field.setAttribute('aria-invalid', 'true'); else field.removeAttribute('aria-invalid');
  }

  function messageFor(field) {
    if (field.type === 'checkbox') return field.required && !field.checked ? 'Per inviare devi spuntare questa casella.' : '';
    var v = (field.value || '').trim();
    if (field.required && !v) return field.tagName === 'SELECT' ? 'Scegli un’opzione.' : 'Campo obbligatorio.';
    if (v && field.type === 'email' && !EMAIL_RE.test(v)) return 'Inserisci un indirizzo email valido.';
    if (v && field.type === 'tel' && v.replace(/\D/g, '').length < 6) return 'Inserisci un numero di telefono valido.';
    return '';
  }

  /* Controlla tutti i campi; mostra gli errori sotto ciascuno e porta il focus sul primo. true se tutto ok. */
  function validate(form) {
    var first = null;
    Array.prototype.forEach.call(form.querySelectorAll('input, select, textarea'), function (f) {
      if (f.type === 'hidden' || f.type === 'submit') return;
      var msg = messageFor(f);
      setError(f, msg);
      if (msg && !first) first = f;
    });
    if (first) first.focus();
    return !first;
  }

  function setBusy(btn, busy, busyLabel) {
    if (!btn) return;
    if (busy) {
      btn.dataset.label = btn.textContent;
      btn.textContent = busyLabel || 'Invio in corso…';
    } else if (btn.dataset.label) {
      btn.textContent = btn.dataset.label;
    }
    btn.disabled = busy;
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  /* VVW-47: i moduli vanno al servizio del Victor su AWS (CloudFront), che registra IP, porta,
     data e ora di chi scrive (richiesta della Polizia Postale). Niente piu' Web3Forms. */
  var MODULI_URL = 'https://d12s2667iqzzbg.cloudfront.net/';

  /* Dati tecnici del browser allegati al messaggio (scritti nella Privacy). */
  function dispositivo() {
    var d = {};
    try {
      var n = navigator, s = window.screen || {};
      d.schermo = (s.width || '?') + 'x' + (s.height || '?') + ' @' + (window.devicePixelRatio || 1);
      d.finestra = window.innerWidth + 'x' + window.innerHeight;
      d.fuso_orario = (Intl.DateTimeFormat().resolvedOptions().timeZone) || '';
      d.ora_dispositivo = new Date().toString();
      d.lingue = (n.languages || [n.language]).join(', ');
      d.piattaforma = (n.userAgentData && n.userAgentData.platform) || n.platform || '';
      d.mobile = n.userAgentData ? String(n.userAgentData.mobile) : '';
      d.touch = String(n.maxTouchPoints || 0);
      d.memoria_gb = n.deviceMemory ? String(n.deviceMemory) : '';
      d.cpu = n.hardwareConcurrency ? String(n.hardwareConcurrency) : '';
      d.connessione = (n.connection && n.connection.effectiveType) || '';
      d.pagina = location.href;
      d.provenienza = document.referrer || '';
    } catch (e) { /* niente: il messaggio parte lo stesso */ }
    return d;
  }

  /* VVW-55: modello del telefono e versione del sistema, che Chrome/Edge/Samsung Internet danno solo se
     richiesti (Client Hints). Safari e Firefox non li hanno: si va avanti senza. Al massimo 1,5 secondi. */
  function dettagliDispositivo(d) {
    var uad = navigator.userAgentData;
    if (!uad || typeof uad.getHighEntropyValues !== 'function') return Promise.resolve(d);
    var richiesta = uad.getHighEntropyValues(['model', 'platformVersion', 'fullVersionList'])
      .then(function (h) {
        if (h.model) d.modello = h.model;
        if (h.platformVersion) d.versione_sistema = (h.platform || d.piattaforma || '') + ' ' + h.platformVersion;
        if (h.fullVersionList && h.fullVersionList.length) {
          d.browser_completo = h.fullVersionList.map(function (b) { return b.brand + ' ' + b.version; }).join(', ');
        }
        return d;
      }, function () { return d; });
    var attesa = new Promise(function (ok) { setTimeout(function () { ok(d); }, 1500); });
    return Promise.race([richiesta, attesa]).catch(function () { return d; });
  }

  /* POST JSON con timeout; risolve con l'oggetto risposta, rifiuta su errore di rete o timeout. */
  function send(url, payload, timeoutMs) {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 15000) : null;
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) { return res.json(); })
      .then(function (d) { if (timer) clearTimeout(timer); return d; },
            function (e) { if (timer) clearTimeout(timer); throw e; });
  }

  function show(box) {
    box.style.display = 'block';
    box.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    box.focus({ preventScroll: true });
  }

  /* Collega un form: opts = { success, error, busyLabel, payload: function () { return {...}; } } */
  function attach(form, opts) {
    var btn = form.querySelector('button[type="submit"]');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      opts.success.style.display = 'none';
      opts.error.style.display = 'none';
      if (!validate(form)) return;
      setBusy(btn, true, opts.busyLabel);
      var dati = opts.payload();
      dettagliDispositivo(dispositivo())
        .then(function (d) { dati._dispositivo = d; return send(MODULI_URL, dati); })
        .then(function (data) {
          setBusy(btn, false);
          if (data && data.success) { form.reset(); show(opts.success); } else { show(opts.error); }
        })
        .catch(function () { setBusy(btn, false); show(opts.error); });
    });
  }

  return { attach: attach, validate: validate };
})();
