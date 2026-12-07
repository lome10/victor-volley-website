/* Victor Volley — Admin / Budget: sottospese, spese, forecasting e categorie di spesa.
   Estratto da js/admin/budget.js. Dipende da window.Admin e window.Admin.budgetShared. */
(function () {
  'use strict';
  var A = window.Admin, B = A.budgetShared;
  var DG = window.AdminActions;
  var esc = A.esc, cap = A.cap, confirm = A.confirm, goTo = A.goTo, val = A.val,
      _mapDoc = A.mapDoc, _diff = A.diff, _logWrite = A.logWrite,
      _openBudgetModal = A.openModal, _closeBudgetModal = A.closeModal,
      _daysDiff = A.daysDiff, _fmtDate = A.fmtDate, _fmtDateLong = A.fmtDateLong,
      _renderAtletiRows = A.renderAtletiRows, _renderRateAdmin = A.renderRateAdmin,
      _stagioneCorrenteNome = A.stagioneCorrenteNome, EDIT_ICON_SM = A.EDIT_ICON_SM;
  /* ---- SOTTOSPESE — dettaglio reale dentro una singola voce di spesa ----
     Due tipi, stesso oggetto: "spesa" (default, storico) e "credito" — per gli
     eventi che generano anche un incasso (es. biglietti, quote di partecipazione),
     da non confondere con gli incassi già tracciati altrove (sponsor, rette): qui
     è solo un dettaglio informativo dentro la voce, non tocca Sostenuto/Preventivato
     né i totali di Bilancio, per evitare di contare lo stesso incasso due volte. */
  function _sottospeseOf(voceId) {
    return B._sottospese.filter(function (x) { return x.voceSpesaId === voceId; });
  }
  function _isSottospesaCredito(s) { return s.tipo === 'credito'; }
  function _sottospeseSpesaOf(voceId) {
    return _sottospeseOf(voceId).filter(function (x) { return !_isSottospesaCredito(x); });
  }
  function _sottospeseCreditoOf(voceId) {
    return _sottospeseOf(voceId).filter(_isSottospesaCredito);
  }
  /* Ogni sottospesa ha due importi: `importoPreventivato` (quanto era previsto)
     e `importo` (quanto è stato pagato/incassato davvero — nome storico del campo,
     invariato così le sottospese già inserite restano "pagate"). */
  function _sommaSottospese(voceId) {
    return _sottospeseSpesaOf(voceId).reduce(function (s, x) { return s + (+x.importo || 0); }, 0);
  }
  function _sommaSottospesePreventivate(voceId) {
    return _sottospeseSpesaOf(voceId).reduce(function (s, x) { return s + (+x.importoPreventivato || 0); }, 0);
  }
  function _sommaSottospeseIncassato(voceId) {
    return _sottospeseCreditoOf(voceId).reduce(function (s, x) { return s + (+x.importo || 0); }, 0);
  }
  function _sommaSottospeseIncassoPrevisto(voceId) {
    return _sottospeseCreditoOf(voceId).reduce(function (s, x) { return s + (+x.importoPreventivato || 0); }, 0);
  }
  /* Il Preventivato della voce segue le sottospese di spesa solo se almeno una ne ha uno
     (i crediti non c'entrano: tracciare un incasso previsto non deve azzerare il budget). */
  function _voceHaPreventivatoDaSottospese(voceId) {
    return _sottospeseSpesaOf(voceId).some(function (x) { return (+x.importoPreventivato || 0) > 0; });
  }
  /* VVW-27 (Lorenzo, 18/11): torna dinamico. Se almeno una rata di spesa ha un preventivato, il Preventivato della voce è la somma
     dei preventivati delle rate (come prima di VVW-22, che lo aveva reso un totale a mano); senza rate con preventivato resta a mano.
     Tesseramenti segue sempre le squadre. */
  /* Lorenzo 07/12: il Preventivato generale si deve poter scrivere a mano anche con i pagamenti sotto. Scritto a mano
     (preventivatoManuale) i pagamenti non lo cambiano piu', finche' non si preme «Torna alla somma dei pagamenti».
     La voce Tesseramenti resta sempre calcolata. */
  function _preventivatoSegueRate(voceId) {
    var v = B._vociSpesa.find(function (x) { return x.id === voceId; });
    if (v && v.preventivatoManuale && !v.tesseramenti) return false;
    return _voceHaPreventivatoDaSottospese(voceId);
  }
  /* Stato di una sottospesa, ricavato dai due importi — vocabolario diverso per i crediti. */
  function _statoSottospesa(s) {
    var prev = +s.importoPreventivato || 0, pagato = +s.importo || 0;
    var credito = _isSottospesaCredito(s);
    if (pagato <= 0) return credito ? { key: 'da_incassare', label: 'Da incassare', badge: 'in_trattativa' } : { key: 'da_pagare', label: 'Da pagare', badge: 'in_trattativa' };
    if (prev > 0 && pagato < prev) return { key: 'parziale', label: 'Parziale', badge: 'contattato' };
    return credito ? { key: 'incassato', label: 'Incassato', badge: 'chiuso' } : { key: 'pagata', label: 'Pagata', badge: 'chiuso' };
  }
  /* Finché una voce ha almeno una sottospesa DI SPESA, il suo "Sostenuto" è la somma dei
     pagati e non è più modificabile a mano (i crediti non contano: vedi nota sopra). Lo
     stesso vale per il "Preventivato", ma solo se almeno una sottospesa di spesa ha un
     importo preventivato (altrimenti resta manuale, come per le voci create prima di
     questa distinzione). Se le sottospese di spesa vengono azzerate, i campi tornano
     modificabili mantenendo l'ultimo valore noto. */
  function _syncVoceDaSottospese(voceId) {
    var v = B._vociSpesa.find(function (x) { return x.id === voceId; });
    if (!v) return Promise.resolve();
    if (!_sottospeseSpesaOf(voceId).length) return Promise.resolve();
    var patch = {}, old = {}, fields = [];
    /* Voce «lordo» (IVA inclusa): i pagamenti sono scritti IVA compresa; la voce conta il netto e conserva il lordo inserito. */
    var lordo = v.ivaModo === 'lordo' && (+v.ivaAliquota || 0) > 0, al = +v.ivaAliquota || 0;
    var sostenuto = _sommaSottospese(voceId), sostLordo = sostenuto;
    if (lordo) sostenuto = _dividiIva(sostLordo, al, 'lordo').netto;
    if (+v.importoSostenuto !== sostenuto) {
      old.importoSostenuto = v.importoSostenuto || 0; patch.importoSostenuto = sostenuto; fields.push('importoSostenuto');
    }
    if (lordo && (+v.importoSostenutoLordo || 0) !== sostLordo) {
      old.importoSostenutoLordo = v.importoSostenutoLordo || 0; patch.importoSostenutoLordo = sostLordo; fields.push('importoSostenutoLordo');
    }
    if (_preventivatoSegueRate(voceId)) {
      var preventivato = _sommaSottospesePreventivate(voceId), prevLordo = preventivato;
      if (lordo) preventivato = _dividiIva(prevLordo, al, 'lordo').netto;
      if (+v.importoPreventivato !== preventivato) {
        old.importoPreventivato = v.importoPreventivato || 0; patch.importoPreventivato = preventivato; fields.push('importoPreventivato');
      }
      if (lordo && (+v.importoPreventivatoLordo || 0) !== prevLordo) {
        old.importoPreventivatoLordo = v.importoPreventivatoLordo || 0; patch.importoPreventivatoLordo = prevLordo; fields.push('importoPreventivatoLordo');
      }
    }
    if (!fields.length) return Promise.resolve();
    Object.assign(v, patch);
    return db.collection('vociSpesa').doc(voceId).update(patch)
      .then(function () { return _logWrite('voceSpesa', voceId, 'Spesa — ' + v.categoria, 'update', _diff(old, patch, fields)); })
      .then(function () { return _syncSpesaIva(v); });
  }

  /* Il registro (300 letture) si carica solo quando serve (scheda Log), una volta per sessione. */
  var _auditLogCaricato = false;
  function _loadAuditLog() {
    return db.collection('auditLog').orderBy('timestamp', 'desc').limit(300).get().then(function (snap) {
      A.setAuditLog(snap.docs.map(_mapDoc));
      _auditLogCaricato = true;
    }).catch(function (err) {
      console.error('[budget] log', err);
    });
  }
  function _ensureAuditLog() {
    return _auditLogCaricato ? Promise.resolve() : _loadAuditLog();
  }

  /* ---- SPESE ---- */
  function _categoriaSpesaById(id) { return B._categorieSpesa.find(function (c) { return c.id === id; }); }

  function _categorieSpesaOptionsHtml(selectedId) {
    return '<option value="">— Nessuna —</option>' + B._categorieSpesa.map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === selectedId ? ' selected' : '') + '>' + esc(c.nome) + '</option>';
    }).join('');
  }

  /* ---- FORECASTING SPESE — preventivato vs sostenuto, per categoria ----
     Un'unica funzione di calcolo/rendering condivisa tra Spese, Bilancio e
     Dashboard: quando la sezione Budget verrà riorganizzata, questo blocco
     resta il punto unico da spostare/estendere. */
  function _calcSpeseForecast() {
    var totPreventivato = 0, totSostenuto = 0;
    var perCategoria = {};
    B._vociSpesa.forEach(function (v) {
      var prev = +v.importoPreventivato || 0, sost = +v.importoSostenuto || 0;
      totPreventivato += prev; totSostenuto += sost;
      var key = v.categoriaSpesaId || '__none__';
      perCategoria[key] = perCategoria[key] || { preventivato: 0, sostenuto: 0 };
      perCategoria[key].preventivato += prev;
      perCategoria[key].sostenuto += sost;
    });
    var righe = Object.keys(perCategoria).map(function (key) {
      var c = key === '__none__' ? null : _categoriaSpesaById(key);
      var p = perCategoria[key];
      return { nome: c ? c.nome : 'Senza categoria', preventivato: p.preventivato, sostenuto: p.sostenuto, scostamento: p.sostenuto - p.preventivato };
    }).sort(function (a, b) {   /* ordine alfabetico, «Senza categoria» in fondo */
      if (a.nome === 'Senza categoria' || b.nome === 'Senza categoria') return a.nome === b.nome ? 0 : (a.nome === 'Senza categoria' ? 1 : -1);
      return a.nome.localeCompare(b.nome, 'it', { sensitivity: 'base', numeric: true });
    });
    var bufferPreventivato = totPreventivato * 0.1;
    return {
      totPreventivato: totPreventivato, totSostenuto: totSostenuto, scostamento: totSostenuto - totPreventivato,
      bufferPreventivato: bufferPreventivato, totPreventivatoConBuffer: totPreventivato + bufferPreventivato,
      righe: righe
    };
  }

  /* Scostamento: positivo = speso più del previsto (rosso), negativo/zero = entro il preventivo (verde) — segno opposto a un normale "saldo".
     Il preventivo + margine 10% è un margine di sicurezza consigliato, non una spesa reale: non entra nel bilancio, è solo un riferimento visivo. */
  function _speseForecastStatsHtml(r) {
    return B._budgetStatCard('Preventivato', r.totPreventivato, '') +
      B._budgetStatCard('Sostenuto', r.totSostenuto, '') +
      B._budgetStatCard('Scostamento dal preventivo', r.scostamento, r.scostamento > 0 ? '--red' : '--green') +
      B._budgetStatCard('Preventivato + margine 10%', r.totPreventivatoConBuffer, '--orange');
  }

  function _speseForecastTableHtml(r) {
    if (!r.righe.length) return '<p class="dg-muted">Nessuna voce di spesa per questa stagione.</p>';
    var rows = r.righe.map(function (x) {
      return '<tr>' +
        '<td>' + esc(x.nome) + '</td>' +
        '<td>' + B._eur(x.preventivato) + '</td>' +
        '<td>' + B._eur(x.sostenuto) + '</td>' +
        '<td style="color:' + (x.scostamento > 0 ? 'var(--dg-red)' : 'var(--dg-green)') + '">' + (x.scostamento > 0 ? '+' : '') + B._eurSigned(x.scostamento) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="dg-table-wrap"><table class="dg-table"><thead><tr><th>Categoria</th><th>Preventivato</th><th>Sostenuto</th><th>Scostamento</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  /* Riempie ogni istanza presente nel DOM (Spese e Bilancio condividono lo stesso widget). */
  function _renderSpeseForecast() {
    var r = _calcSpeseForecast();
    var statsHtml = _speseForecastStatsHtml(r);
    var tableHtml = _speseForecastTableHtml(r);
    ['speseForecastStats', 'bilancioForecastStats'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.innerHTML = statsHtml;
    });
    ['speseForecastTable', 'bilancioForecastTable'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.innerHTML = tableHtml;
    });
  }

  function _renderDashSpeseWidget() {
    var r = _calcSpeseForecast();
    var season = B._seasons.find(function (s) { return s.id === B._currentSeasonId; }) || {};
    var pct = r.totPreventivato > 0 ? Math.round(r.totSostenuto / r.totPreventivato * 100) : 0;

    document.getElementById('dashSpeseSeasonName').textContent = season.nome ? '· ' + season.nome : '';
    document.getElementById('dashSpeseSostenuto').textContent =
      '€' + Math.round(r.totSostenuto).toLocaleString('it-IT') + ' / €' + Math.round(r.totPreventivato).toLocaleString('it-IT');
    document.getElementById('dashSpesePct').textContent = pct + '%';
    document.getElementById('dashSpeseBarFill').style.width = Math.max(0, Math.min(100, pct)) + '%';
    var scostEl = document.getElementById('dashSpeseScostamento');
    scostEl.textContent = (r.scostamento > 0 ? '+' : '') + '€' + Math.round(r.scostamento).toLocaleString('it-IT') + ' rispetto al preventivo';
    scostEl.className = 'dash-budget-obiettivo ' + (r.scostamento > 0 ? 'dash-budget-saldo--neg' : 'dash-budget-saldo--pos');
  }

  B._speseFilterCategoriaId = '';

  function _populateSpeseFilterCategoria() {
    var sel = document.getElementById('speseFilterCategoria');
    if (!sel) return;
    sel.innerHTML = '<option value="">Tutte le categorie</option>' +
      '<option value="__none__">Senza categoria</option>' +
      B._categorieSpesa.map(function (c) { return '<option value="' + c.id + '">' + esc(c.nome) + '</option>'; }).join('');
    sel.value = B._speseFilterCategoriaId;
  }

  /* ---- NUOVA INTERFACCIA SPESE ----
     Elenco raggruppato per categoria con lo stato di ogni voce, indicatori in alto e pannello laterale per modificare.
     Le voci IVA generate (isIva) non stanno nell'elenco: sono nella sotto-scheda IVA e compaiono come badge sulla voce
     madre. Il nome della voce è il campo `categoria` (nome storico); la categoria vera è `categoriaSpesaId`. */
  B._speseQ = '';
  B._speseStato = 'tutti';
  B._speseGruppiChiusi = {};
  B._speseDrawerId = null;

  /* data di oggi nel fuso del browser (toISOString darebbe quella UTC: ieri tra mezzanotte e le 2 in Italia) */
  function _oggiIso() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function _giorniA(dataIso, oggiIso) { return Math.round((new Date(dataIso + 'T00:00:00') - new Date(oggiIso + 'T00:00:00')) / 864e5); }

  /* Stato ricavato dai due importi: pagata solo se c'è un preventivo e il sostenuto lo raggiunge. */
  function _statoVoce(v) {
    var p = +v.importoPreventivato || 0, s = +v.importoSostenuto || 0;
    if (p > 0 && s >= p) return 'pagata';
    return s > 0 ? 'parziale' : 'da-pagare';
  }
  function _residuoVoce(v) { return Math.max(0, (+v.importoPreventivato || 0) - (+v.importoSostenuto || 0)); }
  /* '' | 'in-scadenza' (entro 30 giorni) | 'scaduta': solo se c'è ancora qualcosa da pagare e una data. */
  function _urgenzaVoce(v, oggi) {
    if (!v.dataSpesa || _residuoVoce(v) <= 0) return '';
    var g = _giorniA(v.dataSpesa, oggi);
    return g < 0 ? 'scaduta' : (g <= 30 ? 'in-scadenza' : '');
  }
  function _etichettaVoce(v, oggi) {
    var u = _urgenzaVoce(v, oggi);
    if (u === 'scaduta') return { k: 'scaduta', t: 'Scaduta' };
    if (u === 'in-scadenza') return { k: 'in-scadenza', t: 'In scadenza' };
    if (!(+v.importoPreventivato) && (+v.importoSostenuto) > 0) return { k: 'in-scadenza', t: 'Senza preventivo' };
    var s = _statoVoce(v);
    return { k: s, t: s === 'pagata' ? 'Pagata' : s === 'parziale' ? 'Parziale' : 'Da pagare' };
  }

  /* Totali della scheda (stessi numeri del Bilancio e della dashboard: comprendono anche le voci IVA). */
  function _calcSpeseKpi(oggi) {
    var k = { prev: 0, speso: 0, daPagare: 0, ivaPrev: 0, entro30n: 0, entro30eur: 0, senzaData: 0, anomalie: 0 };
    B._vociSpesa.forEach(function (v) {
      var p = +v.importoPreventivato || 0, s = +v.importoSostenuto || 0;
      k.prev += p;
      /* IVA per cassa: finché non è «versata» non è speso, ed esce per intero. */
      if (B._ivaDaVersare(v) && !v.pagata) { k.daPagare += Math.max(p, s); } else { k.speso += s; k.daPagare += Math.max(0, p - s); }
      if (v.isIva) { if (B._ivaDaVersare(v)) k.ivaPrev += p; return; }
      if (_urgenzaVoce(v, oggi)) { k.entro30n++; k.entro30eur += Math.max(0, p - s); }
      if (!v.dataSpesa && _statoVoce(v) !== 'pagata') k.senzaData++;
      if (p === 0 && s > 0) k.anomalie++;
    });
    return k;
  }

  function _vociFiltrate(oggi) {
    var q = B._speseQ.trim().toLowerCase(), f = B._speseFilterCategoriaId, st = B._speseStato;
    return B._vociSpesa.filter(function (v) {
      if (v.isIva) return false;
      if (f === '__none__' ? !!v.categoriaSpesaId : (f && v.categoriaSpesaId !== f)) return false;
      if (q && ((v.categoria || '') + ' ' + (v.note || '')).toLowerCase().indexOf(q) === -1) return false;
      var pagata = _statoVoce(v) === 'pagata';
      if (st === 'pagata') return pagata;
      if (st === 'da-pagare') return !pagata;
      if (st === 'in-scadenza') return !!_urgenzaVoce(v, oggi);
      if (st === 'senza-data') return !v.dataSpesa && !pagata;
      if (st === 'anomalia') return !(+v.importoPreventivato) && (+v.importoSostenuto) > 0;
      return true;
    });
  }

  function _seasonCorrente() { return B._seasons.find(function (s) { return s.id === B._currentSeasonId; }) || null; }

  function _kpiCard(label, valore, sub, cls, barPct, barCls) {
    return '<div class="sp-kpi' + (cls ? ' sp-kpi--' + cls : '') + '"><span class="sp-kpi-l">' + label + '</span><span class="sp-kpi-v">' + valore + '</span>' +
      (barPct != null ? '<div class="sp-bar' + (barCls ? ' sp-bar--' + barCls : '') + '"><i style="width:' + Math.max(0, Math.min(100, barPct)) + '%"></i></div>' : '') +
      '<span class="sp-kpi-s">' + sub + '</span></div>';
  }

  function _speseKpiHtml(k, season) {
    var budget = season && +season.budgetSpese > 0 ? +season.budgetSpese : 0;
    var pcSp = k.prev > 0 ? Math.round(k.speso / k.prev * 100) : 0;
    var prevSub = (k.ivaPrev ? 'di cui IVA ' + B._eur(k.ivaPrev) + ' · ' : '') + 'con margine 10%: ' + B._eur(k.prev * 1.1);
    var quarta = budget
      ? _kpiCard('Margine sul budget', B._eurSigned(budget - k.prev), 'budget di spesa ' + B._eur(budget) + ' · <button type="button" class="sp-link" onclick="DG.spesaBudgetModifica()">modifica</button>', budget - k.prev < 0 ? 'neg' : 'pos')
      : '<div class="sp-kpi"><span class="sp-kpi-l">Budget di spesa</span><span class="sp-kpi-s">Imposta un tetto per vedere quanto margine resta.</span>' +
        '<div class="sp-inline"><input type="number" id="speseBudgetInput" min="0" step="100" placeholder="es. 30000" aria-label="Budget di spesa in euro"><button type="button" class="dg-btn-primary dg-btn-sm" onclick="DG.salvaBudgetSpese()">Salva</button></div></div>';
    return _kpiCard('Preventivato', B._eur(k.prev), prevSub, '', budget ? k.prev / budget * 100 : null, budget && k.prev > budget ? 'bad' : '') +
      _kpiCard('Speso finora', B._eur(k.speso), pcSp + '% del preventivato', '', pcSp, 'ok') +
      _kpiCard('Ancora da pagare', B._eur(k.daPagare), k.entro30n ? 'di cui ' + B._eur(k.entro30eur) + ' scaduti o in scadenza entro 30 giorni' : 'nessuna scadenza nei prossimi 30 giorni', k.entro30n ? 'warn' : '') +
      quarta;
  }

  function _speseAlertsHtml(k) {
    var h = '';
    if (k.entro30n) h += '<button type="button" class="sp-chip" data-ss="in-scadenza"><span class="sp-dot"></span>' + k.entro30n + (k.entro30n === 1 ? ' scadenza' : ' scadenze') + ' entro 30 giorni</button>';
    if (k.senzaData) h += '<button type="button" class="sp-chip sp-chip--info" data-ss="senza-data"><span class="sp-dot"></span>' + k.senzaData + (k.senzaData === 1 ? ' voce senza data' : ' voci senza data') + ': non entrano nel Saldo mensile</button>';
    if (k.anomalie) h += '<button type="button" class="sp-chip sp-chip--bad" data-ss="anomalia"><span class="sp-dot"></span>' + k.anomalie + (k.anomalie === 1 ? ' voce con speso ma senza preventivo' : ' voci con speso ma senza preventivo') + '</button>';
    return h;
  }

  function _renderSpese() {
    if (!document.getElementById('speseList')) return;
    var oggi = _oggiIso(), k = _calcSpeseKpi(oggi);
    _populateSpeseFilterCategoria();
    document.getElementById('speseKpis').innerHTML = _speseKpiHtml(k, _seasonCorrente());
    document.getElementById('speseAlerts').innerHTML = _speseAlertsHtml(k);
    document.querySelectorAll('#speseFilterStato [data-ss]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-ss') === B._speseStato)); });

    var items = _vociFiltrate(oggi), per = {}, html = '';
    items.forEach(function (v) { var key = v.categoriaSpesaId || '__none__'; (per[key] = per[key] || []).push(v); });
    function sommaPrev(arr) { return arr.reduce(function (t, v) { return t + (+v.importoPreventivato || 0); }, 0); }
    /* ordine alfabetico: categorie ("Senza categoria" in fondo) e, dentro ciascuna, le voci per nome */
    function nomeGruppo(key) { var cc = key === '__none__' ? null : _categoriaSpesaById(key); return cc ? (cc.nome || '') : ''; }
    function perNome(x, y) { return (x || '').localeCompare(y || '', 'it', { sensitivity: 'base', numeric: true }); }
    Object.keys(per).sort(function (a, b) {
      if (a === '__none__' || b === '__none__') return a === '__none__' ? (b === '__none__' ? 0 : 1) : -1;
      return perNome(nomeGruppo(a), nomeGruppo(b));
    }).forEach(function (key) {
      var arr = per[key].slice().sort(function (a, b) { return perNome(a.categoria, b.categoria); });
      var c = key === '__none__' ? null : _categoriaSpesaById(key);
      var p = sommaPrev(arr), s = arr.reduce(function (t, v) { return t + (+v.importoSostenuto || 0); }, 0), pc = p ? Math.round(s / p * 100) : 0;
      var aperto = !B._speseGruppiChiusi[key];
      html += '<button type="button" class="sp-group" data-g="' + esc(key) + '" aria-expanded="' + aperto + '"><span class="sp-chev">▶</span>' +
        '<span class="sp-gname">' + esc(c ? c.nome : 'Senza categoria') + ' <small>' + arr.length + (arr.length === 1 ? ' voce' : ' voci') + '</small></span>' +
        '<span class="sp-gtot">previsto <b>' + B._eur(p) + '</b> · speso <b>' + B._eur(s) + '</b></span>' +
        '<span class="sp-gbar"><div class="sp-bar' + (pc > 100 ? ' sp-bar--bad' : pc > 80 ? ' sp-bar--warn' : '') + '"><i style="width:' + Math.min(100, pc) + '%"></i></div></span><span class="sp-gpc">' + pc + '%</span></button>';
      if (aperto) arr.forEach(function (v) { html += _rigaVoceHtml(v, oggi); });
    });
    document.getElementById('speseList').innerHTML = html || '<div class="sp-empty">' + (B._vociSpesa.length ? 'Nessuna voce con questi filtri.' : 'Nessuna voce di spesa per questa stagione.') + '</div>';

    /* totali IVA compresa: l'IVA di una spesa e' parte del suo prezzo */
    var tp = items.reduce(function (t, v) { return t + _lordoRiga(v).p; }, 0), ts = items.reduce(function (t, v) { return t + _lordoRiga(v).s; }, 0);
    var ivaTot = B._vociSpesa.reduce(function (t, v) { return t + (B._ivaDaVersare(v) ? (+v.importoPreventivato || 0) : 0); }, 0);
    document.getElementById('speseFoot').innerHTML = '<span>Totale' + (items.length !== B._vociSpesa.filter(function (v) { return !v.isIva; }).length ? ' (filtrato)' : '') + '</span>' +
      '<span>Previsto ' + B._eur(tp) + ' · Speso ' + B._eur(ts) + ' · Da pagare ' + B._eur(items.reduce(function (t, v) { var l = _lordoRiga(v); return t + Math.max(0, l.p - l.s); }, 0)) + ' (IVA compresa)</span>' +
      (ivaTot ? '<span class="sp-foot-note">IVA degli sponsor da versare (preventivata): ' + B._eur(ivaTot) + ' · si versa dal Bilancio, sezione IVA</span>' : '');
    if (B._speseDrawerId) _renderDrawer();
  }

  /* Importi della riga IVA compresa: netto della voce + la sua voce IVA figlia (che e' parte del prezzo). */
  function _lordoRiga(v) {
    var figlia = v.ivaVoceSpesaId ? B._vociSpesa.find(function (x) { return x.id === v.ivaVoceSpesaId; }) : null;
    return { p: (+v.importoPreventivato || 0) + (figlia ? +figlia.importoPreventivato || 0 : 0), s: (+v.importoSostenuto || 0) + (figlia ? +figlia.importoSostenuto || 0 : 0), figlia: figlia };
  }
  B._lordoRiga = _lordoRiga;

  function _rigaVoceHtml(v, oggi) {
    var l = _lordoRiga(v), figlia = l.figlia;
    var e = _etichettaVoce(v, oggi), p = l.p, s = l.s, pcv = p ? Math.round(s / p * 100) : 0;
    var iva = figlia ? (+figlia.importoPreventivato || 0) : (+v.ivaAliquota > 0 ? _dividiIva(v.ivaModo === 'lordo' ? _lordoDi(v, 'Preventivato') : p, v.ivaAliquota, v.ivaModo).iva : 0);
    var netto = +v.importoPreventivato || 0;
    var nSub = _sottospeseOf(v.id).length, gestitaDaSub = _sottospeseSpesaOf(v.id).length > 0;
    var badge = (iva ? '<span class="sp-b" title="Importi della riga IVA compresa: IVA pagata al fornitore col prezzo">' + B._eur(netto) + ' + IVA ' + ((+v.ivaAliquota || 0).toLocaleString('it-IT') || '') + (+v.ivaAliquota ? '% ' : ' ') + B._eur(iva) + ' = ' + B._eur(netto + iva) + '</span>' : '') + (_linkValido(v.documentoUrl) ? '<a class="sp-tag" href="' + esc(v.documentoUrl) + '" target="_blank" rel="noopener noreferrer" title="Apri la cartella o il documento su Drive">Documenti ↗</a>' : '') + (nSub ? '<span class="sp-tag">' + nSub + (nSub === 1 ? ' pagamento' : ' pagamenti') + '</span>' : '');
    return '<div class="sp-row" tabindex="0" role="button" data-id="' + v.id + '" aria-label="Apri ' + esc(v.categoria) + '">' +
      '<div class="sp-name"><div class="sp-t">' + esc(v.categoria) + '</div>' + (badge ? '<div class="sp-m">' + badge + '</div>' : '') +
        '<div class="sp-m sp-m-mobile"><span>' + B._eur(s) + ' / ' + B._eur(p) + '</span><span>' + (v.dataSpesa ? esc(_fmtDate(v.dataSpesa)) : 'senza data') + '</span></div></div>' +
      '<div class="sp-d">' + (v.dataSpesa ? esc(_fmtDate(v.dataSpesa)) : '<span title="Senza data">—</span>') + '</div>' +
      '<div class="sp-c">' + B._eur(p) + '</div>' +
      '<div class="sp-s">' + B._eur(s) + '<div class="sp-bar' + (pcv > 100 ? ' sp-bar--bad' : '') + '"><i style="width:' + Math.min(100, pcv) + '%"></i></div></div>' +
      '<div class="sp-st"><span class="sp-pill sp-pill--' + e.k + '">' + e.t + '</span></div>' +
      '<div class="sp-act">' + (_statoVoce(v) === 'pagata' || !p || gestitaDaSub ? '' : '<button type="button" class="dg-btn-ghost dg-btn-sm" data-pay="' + v.id + '">Segna pagata</button>') + '</div></div>';
  }

  /* Una delle due tabelle (spese o crediti) dentro il dettaglio di una voce: stessa
     struttura, vocabolario diverso — "Preventivato/Pagato" per le spese, "Incasso
     previsto/Incassato" per i crediti. Il tipo è deciso da QUALE tabella si aggiunge
     la riga (nessun campo "tipo" da cambiare dopo: per correggere un errore si elimina
     e si reinserisce nella tabella giusta). */
  /* Ordine delle sottovoci: data di pagamento crescente, quelle senza data in fondo, poi per descrizione. */
  function _cmpSottospese(a, b) {
    var da = a.data || '', db_ = b.data || '';
    if (da !== db_) { if (!da) return 1; if (!db_) return -1; return da < db_ ? -1 : 1; }
    return (a.descrizione || '').localeCompare(b.descrizione || '', 'it', { sensitivity: 'base', numeric: true });
  }
  function _sottospesaTableHtml(v, rows, tipo) {
    var isCredito = tipo === 'credito';
    var labelPrev = isCredito ? 'Incasso previsto' : 'Preventivato';
    var labelEff  = isCredito ? 'Incassato' : 'Pagato';
    var righe = rows.length ? rows.map(function (s) {
      var st = _statoSottospesa(s);
      return '<tr>' +
        '<td><input type="text" class="dg-table-input" value="' + esc(s.descrizione) + '" data-sid="' + s.id + '" data-field="descrizione" onchange="DG.saveSottospesaField(this)"></td>' +
        '<td><input type="number" class="dg-table-input" value="' + (s.importoPreventivato || 0) + '" data-sid="' + s.id + '" data-field="importoPreventivato" onchange="DG.saveSottospesaField(this)"></td>' +
        '<td><input type="number" class="dg-table-input" value="' + (s.importo || 0) + '" data-sid="' + s.id + '" data-field="importo" onchange="DG.saveSottospesaField(this)"></td>' +
        '<td><span class="dg-badge dg-badge--' + st.badge + '">' + st.label + '</span></td>' +
        '<td><input type="date" class="dg-table-input" value="' + esc(s.data || '') + '" data-sid="' + s.id + '" data-field="data" onblur="DG.saveSottospesaField(this)"></td>' +
        '<td><input type="text" class="dg-table-input" value="' + esc(s.nota || '') + '" data-sid="' + s.id + '" data-field="nota" onchange="DG.saveSottospesaField(this)"></td>' +
        '<td><button class="dg-btn-icon-only" title="Elimina" onclick="DG.deleteSottospesa(\'' + s.id + '\')">' + B._delIconSm() + '</button></td>' +
        '</tr>';
    }).join('') : '<tr><td colspan="7" class="dg-empty">' + (isCredito ? 'Nessun credito inserito.' : 'Nessuna spesa inserita.') + '</td></tr>';

    return '<div style="font-size:12px;font-weight:700;color:var(--dg-muted);margin:14px 0 6px">' + (isCredito ? 'Crediti / incassi' : 'Spese') + '</div>' +
      '<table class="dg-table" style="margin-bottom:8px"><thead><tr><th>Descrizione</th><th>' + labelPrev + '</th><th>' + labelEff + '</th><th>Stato</th><th>Data</th><th>Nota</th><th></th></tr></thead><tbody>' + righe + '</tbody></table>' +
      '<div class="dg-toolbar">' +
        '<input type="text" class="dg-table-input" id="newSottospesaDesc-' + tipo + '-' + v.id + '" placeholder="Descrizione" style="width:180px">' +
        '<input type="number" class="dg-table-input" id="newSottospesaPrev-' + tipo + '-' + v.id + '" placeholder="' + labelPrev + '" style="width:130px">' +
        '<input type="number" class="dg-table-input" id="newSottospesaImporto-' + tipo + '-' + v.id + '" placeholder="' + labelEff + '" style="width:110px">' +
        '<input type="date" class="dg-table-input" id="newSottospesaData-' + tipo + '-' + v.id + '" style="width:140px">' +
        '<input type="text" class="dg-table-input" id="newSottospesaNota-' + tipo + '-' + v.id + '" placeholder="Nota" style="width:160px">' +
        '<button class="dg-btn-primary dg-btn-sm" onclick="DG.addSottospesa(\'' + v.id + '\',\'' + tipo + '\')">Aggiungi ' + (isCredito ? 'credito' : 'spesa') + '</button>' +
      '</div>';
  }

  /* Dettaglio dei pagamenti di una voce (sottospese e crediti): le due tabelle di prima, ora dentro il pannello laterale.
     I crediti sono solo un dettaglio informativo: non toccano Sostenuto/Preventivato della voce né i totali di Bilancio
     (un incasso già tracciato altrove, per esempio sponsor o rette, non va contato due volte). */
  function _sottospeseInnerHtml(v) {
    var elenco = _sottospeseOf(v.id).slice().sort(_cmpSottospese);   /* per data di pagamento (VVW-24); senza data in fondo; a parità, alfabetico */
    var spese = elenco.filter(function (s) { return !_isSottospesaCredito(s); });
    var crediti = elenco.filter(_isSottospesaCredito);
    var somma = _sommaSottospese(v.id), sommaPrev = _sommaSottospesePreventivate(v.id);
    var daPagare = spese.reduce(function (t, s) { return t + Math.max(0, (+s.importoPreventivato || 0) - (+s.importo || 0)); }, 0);
    var incassato = _sommaSottospeseIncassato(v.id), incassoPrevisto = _sommaSottospeseIncassoPrevisto(v.id);
    var daIncassare = crediti.reduce(function (t, s) { return t + Math.max(0, (+s.importoPreventivato || 0) - (+s.importo || 0)); }, 0);
    var info = 'Pagato €' + somma.toLocaleString('it-IT') + ' su €' + sommaPrev.toLocaleString('it-IT') + ' preventivati · ancora da pagare €' + daPagare.toLocaleString('it-IT');
    if (crediti.length) info += ' · incassato €' + incassato.toLocaleString('it-IT') + ' su €' + incassoPrevisto.toLocaleString('it-IT') + ' previsti · da incassare €' + daIncassare.toLocaleString('it-IT') +
      ' <span title="I crediti sono solo un dettaglio qui dentro: non modificano Sostenuto/Preventivato della voce né i totali di Bilancio.">ⓘ</span>';
    return '<div class="sp-dr-info">' + info + '</div>' + _sottospesaTableHtml(v, spese, 'spesa') + _sottospesaTableHtml(v, crediti, 'credito') +
      '<div class="dg-toolbar" style="margin-top:4px"><button type="button" class="dg-btn-ghost dg-btn-sm" onclick="DG.exportSottospesePdf(\'' + v.id + '\')">Esporta PDF</button></div>';
  }

  /* ---- Pannello laterale ---- */
  function _drawerRoot() { return document.getElementById('speseDrawerRoot'); }
  function _chiudiDrawer() { B._speseDrawerId = null; var r = _drawerRoot(); if (r) r.innerHTML = ''; }
  function _linkValido(u) { return /^https?:\/\/[^\s]+$/i.test(String(u || '').trim()); }
  var CAMPI_BOZZA = { speDNome: 'categoria', speDCat: 'categoriaSpesaId', speDData: 'dataSpesa', speDPrev: 'importoPreventivato', speDSost: 'importoSostenuto', speDIva: 'ivaAliquota', speDIvaModo: 'ivaModo', speDDoc: 'documentoUrl', speDNote: 'note' };

  /* Valori già scritti nel pannello, per non perderli quando si aggiunge o cambia un pagamento (il pannello si ridisegna). */
  function _leggiBozza() {
    if (!document.getElementById('speDNome')) return null;
    var b = {};
    Object.keys(CAMPI_BOZZA).forEach(function (id) { var el = document.getElementById(id); if (el) b[id] = el.value; });
    return b;
  }

  /* Voce generata dalla tabella «Materiali sponsor» (stampe o pezzi): il Preventivato lo ricalcola materiali.js,
     a meno che non sia stato scritto a mano (preventivatoManuale). */
  function _voceMateriali(v) {
    var s = B._seasons && B._seasons.find(function (x) { return x.id === (v.seasonId || B._currentSeasonId); });
    return !!s && !!v.id && (s.materialiStampeVoceSpesaId === v.id || s.materialiPezziVoceSpesaId === v.id);
  }
  B._voceMateriali = _voceMateriali;
  /* Segno nel campo della stagione (materialiStampeVoceSpesaId / materialiPezziVoceSpesaId) quando la voce e' stata tolta a mano. */
  B.MATERIALI_TOLTA = 'tolta';

  function _renderDrawer() {
    var root = _drawerRoot();
    var v = B._vociSpesa.find(function (x) { return x.id === B._speseDrawerId; });
    if (!root || !v) { _chiudiDrawer(); return; }
    var corpoPrima = root.querySelector('.sp-dr-body'), scroll = corpoPrima ? corpoPrima.scrollTop : 0;
    var bozza = _leggiBozza(), giaAperto = !!corpoPrima;
    var val0 = function (id, campo, def) { return bozza && bozza[id] != null ? bozza[id] : (v[campo] == null ? def : v[campo]); };
    /* Voce «lordo»: nel pannello si vede (e si scrive) l'importo IVA compresa, come inserito; la voce conta il netto. */
    var modoIva = bozza && bozza.speDIvaModo != null ? bozza.speDIvaModo : (v.ivaModo === 'lordo' ? 'lordo' : 'netto');
    var prevMostrato = v.ivaModo === 'lordo' ? _lordoDi(v, 'Preventivato') : v.importoPreventivato;
    var sostMostrato = v.ivaModo === 'lordo' ? _lordoDi(v, 'Sostenuto') : v.importoSostenuto;
    var haSub = _sottospeseSpesaOf(v.id).length > 0, prevDaSub = haSub && _preventivatoSegueRate(v.id);
    var prevRateDiverso = haSub && !prevDaSub && _voceHaPreventivatoDaSottospese(v.id);
    var e = _etichettaVoce(v, _oggiIso());
    /* Preventivato che segue i pagamenti: il campo mostra la somma. «Toccato» = diverso da quello che il pannello aveva mostrato
       (non «diverso da quello salvato»: cambiare l'IVA o aggiungere un pagamento non e' scrivere il totale a mano). Se e' stato
       toccato e il pannello si ridisegna (pagamento aggiunto prima del Salva), il numero scritto resta. */
    var visto = B._speDPrevVisto && B._speDPrevVisto.id === v.id ? B._speDPrevVisto : null;
    var prevToccato = !!(visto && bozza && bozza.speDPrev != null && (+bozza.speDPrev || 0) !== (+visto.val || 0));
    var prevNelCampo = (prevDaSub ? prevToccato : (bozza && bozza.speDPrev != null)) ? bozza.speDPrev : (prevMostrato || 0);
    if (!prevToccato) B._speDPrevVisto = { id: v.id, val: prevNelCampo };
    root.innerHTML = '<div class="sp-dr-bg" onclick="DG.speseDrawerChiudi()"></div>' +
      '<aside class="sp-dr" role="dialog" aria-modal="true" aria-label="Voce di spesa ' + esc(v.categoria) + '">' +
      '<header class="sp-dr-h"><div><h3>' + esc(v.categoria) + '</h3><span class="sp-pill sp-pill--' + e.k + '">' + e.t + '</span></div><button type="button" class="dg-btn-ghost dg-btn-sm" id="speDClose" onclick="DG.speseDrawerChiudi()">Chiudi</button></header>' +
      '<div class="sp-dr-body"><div class="sp-grid">' +
      '<div class="sp-f sp-full"><label for="speDNome">Voce di spesa</label><input type="text" id="speDNome" class="dg-form-input" value="' + esc(val0('speDNome', 'categoria', '')) + '"></div>' +
      '<div class="sp-f"><label for="speDCat">Categoria</label><select id="speDCat" class="dg-form-input">' + _categorieSpesaOptionsHtml(val0('speDCat', 'categoriaSpesaId', '')) + '</select></div>' +
      '<div class="sp-f"><label for="speDData">Data o scadenza</label><input type="date" id="speDData" class="dg-form-input" value="' + esc(val0('speDData', 'dataSpesa', '')) + '"><span class="sp-h">Conta nel Saldo mensile; senza data finisce in «Spese senza data».</span></div>' +
      '<div class="sp-f"><label for="speDPrev">Preventivato (€)</label><input type="number" id="speDPrev" class="dg-form-input" min="0" step="any" value="' + esc(prevNelCampo) + '"' + (prevDaSub && v.tesseramenti ? ' readonly' : '') + '>' +
        (prevDaSub ? (v.tesseramenti ? '<span class="sp-h">Somma dei preventivati dei pagamenti qui sotto.</span>' : '<span class="sp-h">Somma dei preventivati dei pagamenti qui sotto. Se lo cambi qui, resta come lo scrivi.</span>')
          : (prevRateDiverso ? '<span class="sp-h">Totale scritto a mano: i pagamenti qui sotto non lo cambiano. <button type="button" class="dg-btn-ghost dg-btn-sm" data-id="' + esc(v.id) + '" onclick="DG.spesaPreventivatoDaiPagamenti(this.dataset.id)">Torna alla somma dei pagamenti</button></span>' : '')) +
        (!prevDaSub && _voceMateriali(v) ? (v.preventivatoManuale
          ? '<span class="sp-h">Scritto a mano: la tabella «Materiali sponsor» non lo cambia più. <button type="button" class="dg-btn-ghost dg-btn-sm" data-id="' + esc(v.id) + '" onclick="DG.spesaPreventivatoAutomatico(this.dataset.id)">Torna al calcolo dalla tabella</button></span>'
          : '<span class="sp-h">Calcolato dalla tabella «Materiali sponsor». Se lo cambi qui, resta come lo scrivi.</span>') : '') + '</div>' +
      '<div class="sp-f"><label for="speDSost">Già speso (€)</label><input type="number" id="speDSost" class="dg-form-input" min="0" step="any" value="' + esc(bozza && bozza.speDSost != null ? bozza.speDSost : (sostMostrato || 0)) + '"' + (haSub ? ' readonly' : '') + '>' + (haSub ? '<span class="sp-h">Somma dei pagati dei pagamenti qui sotto.</span>' : '') + '</div>' +
      '<div class="sp-f"><label for="speDIva">IVA %</label><input type="number" id="speDIva" class="dg-form-input" min="0" step="any" placeholder="0" value="' + esc(val0('speDIva', 'ivaAliquota', '') || '') + '"><span class="sp-h" id="speDIvaH"></span></div>' +
      '<div class="sp-f"><label for="speDIvaModo">L’importo inserito è</label><select id="speDIvaModo" class="dg-form-input"><option value="netto"' + (modoIva === 'lordo' ? '' : ' selected') + '>Netto (IVA da aggiungere)</option><option value="lordo"' + (modoIva === 'lordo' ? ' selected' : '') + '>Lordo (IVA inclusa)</option></select></div>' +
      '<div class="sp-f sp-full"><label for="speDDoc">Documenti (link Drive alla cartella di questa voce)</label><input type="url" id="speDDoc" class="dg-form-input" placeholder="https://drive.google.com/…" value="' + esc(val0('speDDoc', 'documentoUrl', '')) + '">' +
        (_linkValido(v.documentoUrl) ? '<a class="sp-h" href="' + esc(v.documentoUrl) + '" target="_blank" rel="noopener noreferrer">Apri su Drive ↗</a>' : '<span class="sp-h">Crea su Drive una cartella per questa voce (fatture, ricevute, contratti), condividila solo con i dirigenti e incolla qui il link. Il file resta su Drive, qui si tiene solo l\'indirizzo.</span>') + '</div>' +
      '<div class="sp-f sp-full"><label for="speDNote">Note</label><textarea id="speDNote" class="dg-form-input" rows="3">' + esc(val0('speDNote', 'note', '')) + '</textarea></div></div>' +
      '<div class="sp-sect"><h4>Pagamenti e dettaglio</h4>' + _sottospeseInnerHtml(v) + '</div></div>' +
      '<footer class="sp-dr-f"><button type="button" class="dg-btn-ghost sp-danger" onclick="DG.speseDrawerElimina()">Elimina</button><span class="sp-sp"></span>' +
      '<button type="button" class="dg-btn-ghost" onclick="DG.speseDrawerChiudi()">Annulla</button><button type="button" class="dg-btn-primary" onclick="DG.speseDrawerSalva()">Salva</button></footer></aside>';
    var body = root.querySelector('.sp-dr-body'); if (body) body.scrollTop = scroll;
    var ivaH = function () {
      var al = +document.getElementById('speDIva').value || 0, pv = +document.getElementById('speDPrev').value || 0;
      var d = _dividiIva(pv, al, document.getElementById('speDIvaModo').value);
      document.getElementById('speDIvaH').textContent = al > 0 && pv > 0 ? 'IVA stimata ' + B._eur(d.iva) + (document.getElementById('speDIvaModo').value === 'lordo' ? ' · netto ' + B._eur(d.netto) : '') : '';
    };
    ['speDIva', 'speDPrev', 'speDIvaModo'].forEach(function (id) { document.getElementById(id).addEventListener('input', ivaH); });
    ivaH();
    if (!giaAperto) document.getElementById('speDClose').focus();
  }

  DG.speseDrawerApri = function (id) { B._speseDrawerId = id; _renderDrawer(); };
  DG.speseDrawerChiudi = _chiudiDrawer;

  DG.speseDrawerSalva = function () {
    var v = B._vociSpesa.find(function (x) { return x.id === B._speseDrawerId; });
    if (!v) return;
    var nome = document.getElementById('speDNome').value.trim();
    if (!nome) { A.avviso('Scrivi il nome della voce di spesa.'); document.getElementById('speDNome').focus(); return; }
    /* Netto (default): gli importi sono quelli scritti. Lordo (IVA inclusa, solo con aliquota): la voce conta il netto e conserva il lordo scritto. */
    var inPrev = +document.getElementById('speDPrev').value || 0, inSost = +document.getElementById('speDSost').value || 0, aliq = +document.getElementById('speDIva').value || 0;
    var lordo = document.getElementById('speDIvaModo').value === 'lordo' && aliq > 0;
    var nuovo = {
      categoria: nome, categoriaSpesaId: document.getElementById('speDCat').value, dataSpesa: document.getElementById('speDData').value,
      importoPreventivato: lordo ? _dividiIva(inPrev, aliq, 'lordo').netto : inPrev, importoSostenuto: lordo ? _dividiIva(inSost, aliq, 'lordo').netto : inSost,
      importoPreventivatoLordo: lordo ? inPrev : 0, importoSostenutoLordo: lordo ? inSost : 0, ivaModo: lordo ? 'lordo' : 'netto',
      ivaAliquota: aliq, documentoUrl: document.getElementById('speDDoc').value.trim(), note: document.getElementById('speDNote').value.trim()
    };
    if (nuovo.documentoUrl && !_linkValido(nuovo.documentoUrl)) { A.avviso('Il link al documento deve iniziare con https://', 'avviso'); document.getElementById('speDDoc').focus(); return; }
    var patch = {};
    Object.keys(nuovo).forEach(function (k) {
      var vecchio = k === 'ivaModo' ? (v.ivaModo === 'lordo' ? 'lordo' : 'netto') : k === 'categoria' || k === 'categoriaSpesaId' || k === 'dataSpesa' || k === 'note' || k === 'documentoUrl' ? (v[k] || '') : (+v[k] || 0);
      if (nuovo[k] !== vecchio) patch[k] = nuovo[k];
    });
    /* VVW-26: i campi bloccati (somma delle rate) non si salvano dal pannello: dopo aver aggiunto una rata la bozza porta ancora il vecchio 0 e,
       al Salva, azzerava il Già speso appena calcolato. Li aggiorna solo _syncVoceDaSottospese. */
    if (_sottospeseSpesaOf(v.id).length > 0) { delete patch.importoSostenuto; delete patch.importoSostenutoLordo; }
    if (_preventivatoSegueRate(v.id)) {
      /* Il campo mostra la somma dei pagamenti: se e' stato cambiato, da ora vale quello scritto a mano (non per Tesseramenti). */
      var vistoS = B._speDPrevVisto && B._speDPrevVisto.id === v.id ? B._speDPrevVisto : null;
      if (vistoS && inPrev !== (+vistoS.val || 0) && !v.tesseramenti) {
        patch.importoPreventivato = nuovo.importoPreventivato; patch.importoPreventivatoLordo = nuovo.importoPreventivatoLordo; patch.preventivatoManuale = true;
      } else { delete patch.importoPreventivato; delete patch.importoPreventivatoLordo; }
    }
    /* Preventivato di una voce «Materiali sponsor» cambiato a mano: da ora la tabella non lo riscrive (prima tornava com'era). */
    if ('importoPreventivato' in patch && _voceMateriali(v) && !v.preventivatoManuale) patch.preventivatoManuale = true;
    if (!Object.keys(patch).length) { _chiudiDrawer(); A.avviso('Nessuna modifica da salvare.'); return; }
    _salvaCampi(v, patch).then(function () { _chiudiDrawer(); A.avviso('Voce «' + v.categoria + '» salvata.', 'ok'); })
      .catch(function (e) { A.avviso('Errore: ' + e.message, 'errore'); });
  };

  /* Il Preventivato torna a seguire la tabella «Materiali sponsor»: si toglie il segno e si rifà subito il calcolo. */
  DG.spesaPreventivatoAutomatico = function (id) {
    var v = B._vociSpesa.find(function (x) { return x.id === id; });
    if (!v || !v.preventivatoManuale) return;
    _salvaCampi(v, { preventivatoManuale: false })
      .then(function () { return B._syncMaterialiSpesa ? B._syncMaterialiSpesa() : null; })
      .then(function () { if (B._speseDrawerId === id) _renderDrawer(); A.avviso('«' + v.categoria + '»: il preventivato segue di nuovo la tabella dei materiali.', 'ok'); })
      .catch(function (e) { A.avviso('Errore: ' + e.message, 'errore'); });
  };

  /* Il Preventivato torna a essere la somma dei preventivati dei pagamenti. */
  DG.spesaPreventivatoDaiPagamenti = function (id) {
    var v = B._vociSpesa.find(function (x) { return x.id === id; });
    if (!v || !v.preventivatoManuale) return;
    _salvaCampi(v, { preventivatoManuale: false })
      .then(function () { return _syncVoceDaSottospese(id); })
      .then(function () { if (B._speseDrawerId === id) _renderDrawer(); if (B._renderSpese) B._renderSpese(); A.avviso('«' + v.categoria + '»: il preventivato è di nuovo la somma dei pagamenti.', 'ok'); })
      .catch(function (e) { A.avviso('Errore: ' + e.message, 'errore'); });
  };

  DG.speseDrawerElimina = function () { if (B._speseDrawerId) DG.deleteSpesa(B._speseDrawerId); };

  /* «Segna pagata»: lo speso diventa il preventivato; se manca la data, vale oggi (serve al Saldo mensile). */
  DG.spesaSegnaPagata = function (id) {
    var v = B._vociSpesa.find(function (x) { return x.id === id; });
    if (!v) return;
    var senzaData = !v.dataSpesa, patch = { importoSostenuto: +v.importoPreventivato || 0 };
    if (v.ivaModo === 'lordo') patch.importoSostenutoLordo = _lordoDi(v, 'Preventivato');
    if (senzaData) patch.dataSpesa = _oggiIso();
    _salvaCampi(v, patch).then(function () { A.avviso('«' + v.categoria + '» segnata come pagata' + (senzaData ? ' (data: oggi)' : '') + '.', 'ok'); })
      .catch(function (e) { A.avviso('Errore: ' + e.message, 'errore'); });
  };

  /* Budget di spesa della stagione (campo budgetSpese su budgetSeasons): serve al «Margine sul budget». */
  DG.salvaBudgetSpese = function () {
    var season = _seasonCorrente(), el = document.getElementById('speseBudgetInput');
    if (!season || !el) return;
    var nuovo = +el.value || 0;
    if (nuovo <= 0) { A.avviso('Scrivi un importo maggiore di zero.'); return; }
    _scriviBudgetSpese(season, nuovo);
  };
  DG.spesaBudgetModifica = function () {
    var season = _seasonCorrente();
    if (!season) return;
    document.getElementById('speseKpis').lastElementChild.outerHTML =
      '<div class="sp-kpi"><span class="sp-kpi-l">Budget di spesa</span><div class="sp-inline"><input type="number" id="speseBudgetInput" min="0" step="100" value="' + (+season.budgetSpese || '') + '" aria-label="Budget di spesa in euro"><button type="button" class="dg-btn-primary dg-btn-sm" onclick="DG.salvaBudgetSpese()">Salva</button></div></div>';
    document.getElementById('speseBudgetInput').focus();
  };
  function _scriviBudgetSpese(season, nuovo) {
    var old = { budgetSpese: +season.budgetSpese || 0 };
    season.budgetSpese = nuovo;
    db.collection('budgetSeasons').doc(season.id).update({ budgetSpese: nuovo })
      .then(function () { return _logWrite('obiettivo', season.id, 'Budget di spesa — stagione ' + season.nome, 'update', _diff(old, { budgetSpese: nuovo }, ['budgetSpese'])); })
      .then(function () { _renderSpese(); A.avviso('Budget di spesa salvato.', 'ok'); })
      .catch(function (e) { season.budgetSpese = old.budgetSpese; A.avviso('Errore: ' + e.message, 'errore'); });
  }

  /* ---- Eventi della scheda (un solo ascoltatore, le righe si ridisegnano di continuo) ---- */
  function _collegaEventiSpese() {
    var pane = document.getElementById('budgetPaneSpese');
    if (!pane || pane.dataset.spCollegato) return;
    pane.dataset.spCollegato = '1';
    pane.addEventListener('click', function (e) {
      var x;
      if (e.target.closest('a[href]')) return;
      if ((x = e.target.closest('[data-pay]'))) { DG.spesaSegnaPagata(x.getAttribute('data-pay')); return; }
      if ((x = e.target.closest('[data-g]'))) { var k = x.getAttribute('data-g'); B._speseGruppiChiusi[k] = !B._speseGruppiChiusi[k]; _renderSpese(); return; }
      if ((x = e.target.closest('[data-ss]'))) { B._speseStato = x.getAttribute('data-ss'); _renderSpese(); return; }
      if ((x = e.target.closest('.sp-row[data-id]'))) DG.speseDrawerApri(x.getAttribute('data-id'));
    });
    pane.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('sp-row')) { e.preventDefault(); DG.speseDrawerApri(e.target.getAttribute('data-id')); }
    });
    var q = document.getElementById('speseSearch');
    if (q) q.addEventListener('input', function () { B._speseQ = this.value; _renderSpese(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && B._speseDrawerId && !document.querySelector('.dg-modal:not(.is-hidden)')) _chiudiDrawer(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _collegaEventiSpese); else _collegaEventiSpese();

  DG.addSottospesa = function (voceId, tipo) {
    tipo = tipo === 'credito' ? 'credito' : 'spesa';
    var v = B._vociSpesa.find(function (x) { return x.id === voceId; });
    if (!v) return;
    var suffix = tipo + '-' + voceId;
    var descrizione = (val('newSottospesaDesc-' + suffix) || '').trim();
    var importo = +val('newSottospesaImporto-' + suffix) || 0;
    var importoPreventivato = +val('newSottospesaPrev-' + suffix) || 0;
    if (!descrizione) { alert('Inserisci una descrizione.'); return; }
    if (!importo && !importoPreventivato) { alert('Inserisci almeno un importo (' + (tipo === 'credito' ? 'incasso previsto o incassato' : 'preventivato o pagato') + ').'); return; }
    var data = {
      seasonId: B._currentSeasonId, voceSpesaId: voceId, tipo: tipo,
      descrizione: descrizione, importo: importo, importoPreventivato: importoPreventivato,
      data: val('newSottospesaData-' + suffix) || '', nota: (val('newSottospesaNota-' + suffix) || '').trim(),
      createdAt: new Date().toISOString()
    };
    var ref = db.collection('sottospese').doc();
    ref.set(data).then(function () {
      data.id = ref.id;
      B._sottospese.push(data);
      return _logWrite('sottospesa', ref.id, (tipo === 'credito' ? 'Credito' : 'Sottospesa') + ' — ' + v.categoria + ' / ' + descrizione, 'create', _diff({}, data, Object.keys(data)));
    }).then(function () {
      B._speseExpanded[voceId] = true;
      return _syncVoceDaSottospese(voceId);
    }).then(function () {
      _renderSpese(); B._renderStatCards(); B._renderCharts(); B._renderBilancio();
    }).catch(function (e) { alert('Errore: ' + e.message); });
  };

  DG.saveSottospesaField = function (el) {
    var id = el.dataset.sid, field = el.dataset.field;
    var s = B._sottospese.find(function (x) { return x.id === id; });
    if (!s) return;
    if (field === 'descrizione' && !el.value.trim()) { alert('La descrizione non può essere vuota.'); el.value = s.descrizione; return; }
    var isText = field === 'data' || field === 'descrizione' || field === 'nota';
    /* La data si salva quando si esce dal campo, non a ogni tasto: scrivendo l'anno il browser dava subito «0002», la riga
       si riordinava e il campo perdeva il cursore (Lorenzo 07/12). Uscendo senza averla cambiata non si scrive niente. */
    if (field === 'data' && el.value === (s.data || '')) return;
    var old = {}; old[field] = isText ? (s[field] || '') : (s[field] || 0);
    var nv = isText ? (field === 'descrizione' || field === 'nota' ? el.value.trim() : el.value) : (+el.value || 0);
    s[field] = nv;
    var patch = {}; patch[field] = nv;
    var v = B._vociSpesa.find(function (x) { return x.id === s.voceSpesaId; });
    db.collection('sottospese').doc(id).update(patch)
      .then(function () { return _logWrite('sottospesa', id, (_isSottospesaCredito(s) ? 'Credito' : 'Sottospesa') + ' — ' + (v ? v.categoria : '') + ' / ' + s.descrizione, 'update', _diff(old, patch, [field])); })
      .then(function () { return (field === 'importo' || field === 'importoPreventivato') ? _syncVoceDaSottospese(s.voceSpesaId) : null; })
      .then(function () {
        /* VVW-23: data e nota di una rata non cambiano nessun totale e non compaiono altrove: niente ridisegno, cosi' il pannello non rimbalza. */
        if (field === 'data' || field === 'nota') {
          /* a cambiare data le righe si riordinano sul posto, senza ridisegnare il pannello */
          if (field === 'data') {
            var tb = el.closest('tbody');
            if (tb) {
              var rows = Array.prototype.slice.call(tb.querySelectorAll('tr'));
              var key = function (tr) { var d = tr.querySelector('input[data-field="data"]'), n = tr.querySelector('input[data-field="descrizione"]'); return { data: d ? d.value : '', descrizione: n ? n.value : '' }; };
              var ordinate = rows.slice().sort(function (x, y) { return _cmpSottospese(key(x), key(y)); });
              /* Si spostano le righe solo se l'ordine cambia, e chi stava scrivendo in un altro campo ritrova il cursore. */
              if (ordinate.some(function (tr, i) { return tr !== rows[i]; })) {
                var attivo = document.activeElement;
                ordinate.forEach(function (tr) { tb.appendChild(tr); });
                if (attivo && attivo !== document.body && tb.contains(attivo) && document.activeElement !== attivo && attivo.focus) attivo.focus();
              }
            }
          }
          return;
        }
        _renderSpese(); B._renderStatCards(); B._renderCharts(); B._renderBilancio();
      })
      .catch(function (e) { alert('Errore: ' + e.message); });
  };

  DG.deleteSottospesa = function (id) {
    var s = B._sottospese.find(function (x) { return x.id === id; });
    if (!s) return;
    var v = B._vociSpesa.find(function (x) { return x.id === s.voceSpesaId; });
    confirm('Eliminare la sottospesa "' + s.descrizione + '"?', function () {
      db.collection('sottospese').doc(id).delete()
        .then(function () { return _logWrite('sottospesa', id, 'Sottospesa — ' + (v ? v.categoria : '') + ' / ' + s.descrizione, 'delete', [{ campo: '(record)', prima: 'presente', dopo: null }]); })
        .then(function () {
          B._sottospese = B._sottospese.filter(function (x) { return x.id !== id; });
          return _syncVoceDaSottospese(s.voceSpesaId);
        })
        .then(function () { _renderSpese(); B._renderStatCards(); B._renderCharts(); B._renderBilancio(); })
        .catch(function (e) { alert('Errore: ' + e.message); });
    });
  };

  /* Salva uno o più campi di una voce di spesa (pannello laterale e «Segna pagata»). Stessa logica di prima: audit log,
     ricalcolo del trimestre di versamento se si tocca la data di una voce IVA, aggiornamento della voce IVA collegata.
     Risolve quando tutto è scritto e le schede dipendenti sono ridisegnate; rifiuta con l'errore di Firestore. */
  function _salvaCampi(v, patch) {
    var fields = Object.keys(patch), old = {}, testo = ['categoria', 'categoriaSpesaId', 'dataSpesa', 'note', 'documentoUrl'];
    fields.forEach(function (f) { old[f] = f === 'preventivatoManuale' ? !!v[f] : testo.indexOf(f) !== -1 ? (v[f] || '') : (v[f] || 0); });
    Object.assign(v, patch);
    /* Se è la voce IVA stessa (non la sua «genitrice») e la scadenza non è mai stata forzata a mano,
       cambiare la data ricalcola in automatico il trimestre di versamento. */
    if (v.isIva && 'dataSpesa' in patch && !v.ivaScadenzaManuale) {
      var auto = B._trimestreIvaDaData(patch.dataSpesa);
      old.ivaTrimestre = old.ivaTrimestre || ''; old.ivaScadenza = old.ivaScadenza || '';
      v.ivaTrimestre = patch.ivaTrimestre = auto ? auto.trimestre : '';
      v.ivaScadenza = patch.ivaScadenza = auto ? auto.scadenza : '';
      fields.push('ivaTrimestre', 'ivaScadenza');
    }
    var serveIva = ['importoSostenuto', 'importoPreventivato', 'importoSostenutoLordo', 'importoPreventivatoLordo', 'ivaModo', 'ivaAliquota', 'categoria', 'dataSpesa'].some(function (f) { return f in patch; });
    return db.collection('vociSpesa').doc(v.id).update(patch)
      .then(function () { return _logWrite('voceSpesa', v.id, 'Spesa — ' + v.categoria, 'update', _diff(old, patch, fields)); })
      .then(function () { return serveIva ? _syncSpesaIva(v) : null; })
      .then(function () { _renderSpese(); B._renderStatCards(); B._renderCharts(); B._renderBilancio(); });
  }

  DG.deleteSpesa = function (id) {
    var v = B._vociSpesa.find(function (x) { return x.id === id; });
    if (!v) return;
    var figlieSottospesa = _sottospeseOf(id);
    var stagioneMat = _voceMateriali(v) ? B._seasons.find(function (x) { return x.id === (v.seasonId || B._currentSeasonId); }) : null;
    var campoMat = stagioneMat ? (stagioneMat.materialiStampeVoceSpesaId === id ? 'materialiStampeVoceSpesaId' : 'materialiPezziVoceSpesaId') : '';
    confirm('Eliminare la voce "' + v.categoria + '"?' +
      (campoMat ? ' La tabella «Materiali sponsor» non la ricreerà più (si può rimettere dal suo riepilogo).' : '') +
      (v.ivaVoceSpesaId ? ' Verrà eliminata anche la relativa voce IVA.' : '') +
      (figlieSottospesa.length ? ' Verranno eliminate anche le ' + figlieSottospesa.length + ' sottospese collegate.' : ''), function () {
      var figlia = v.ivaVoceSpesaId ? B._vociSpesa.find(function (x) { return x.id === v.ivaVoceSpesaId; }) : null;
      var genitrice = B._vociSpesa.find(function (x) { return x.ivaVoceSpesaId === id; });
      db.collection('vociSpesa').doc(id).delete()
        .then(function () { return _logWrite('voceSpesa', id, 'Spesa — ' + v.categoria, 'delete', [{ campo: '(record)', prima: 'presente', dopo: null }]); })
        .then(function () { return figlia ? db.collection('vociSpesa').doc(figlia.id).delete()
          .then(function () { return _logWrite('voceSpesa', figlia.id, 'Spesa — ' + figlia.categoria, 'delete', [{ campo: '(record)', prima: 'presente', dopo: null }]); }) : null; })
        .then(function () { return genitrice ? db.collection('vociSpesa').doc(genitrice.id).update({ ivaVoceSpesaId: '' }) : null; })
        .then(function () {
          return Promise.all(figlieSottospesa.map(function (s) {
            return db.collection('sottospese').doc(s.id).delete()
              .then(function () { return _logWrite('sottospesa', s.id, 'Sottospesa — ' + v.categoria + ' / ' + s.descrizione, 'delete', [{ campo: '(record)', prima: 'presente', dopo: null }]); });
          }));
        })
        .then(function () {
          /* voce «Materiali sponsor» tolta a mano: segno sulla stagione, cosi' la tabella non la ricrea (prima ricompariva) */
          if (!campoMat) return null;
          var patch = {}; patch[campoMat] = B.MATERIALI_TOLTA;
          return db.collection('budgetSeasons').doc(stagioneMat.id).update(patch).then(function () {
            stagioneMat[campoMat] = B.MATERIALI_TOLTA;
            return _logWrite('stagione', stagioneMat.id, 'Stagione ' + (stagioneMat.nome || stagioneMat.id), 'update', _diff((function () { var o = {}; o[campoMat] = id; return o; })(), patch, [campoMat]));
          });
        })
        .then(function () {
          B._vociSpesa = B._vociSpesa.filter(function (x) { return x.id !== id && (!figlia || x.id !== figlia.id); });
          B._sottospese = B._sottospese.filter(function (x) { return x.voceSpesaId !== id; });
          delete B._speseExpanded[id];
          if (genitrice) genitrice.ivaVoceSpesaId = '';
          if (B._speseDrawerId === id) _chiudiDrawer();
          _renderSpese(); B._renderStatCards(); B._renderCharts(); B._renderBilancio();
        })
        .catch(function (e) { alert('Errore: ' + e.message); });
    });
  };

  /* Genera/aggiorna/rimuove la voce di spesa "IVA <nome>" figlia di una voce con IVA % impostata.
     Stesso meccanismo usato per l'IVA sulle tranche sponsor: ivaVoceSpesaId sulla voce genitrice
     punta alla voce IVA generata, per aggiornarla invece di duplicarla ad ogni modifica. */
  /* Importo inserito → netto e IVA. 'netto' (default, come è sempre stato): l'IVA si aggiunge, iva = importo × aliquota / 100.
     'lordo': l'importo è IVA compresa, iva = importo × aliquota / (100 + aliquota) e il netto è il resto (netto + iva = importo).
     L'aliquota è libera (anche con decimali, per esempio 7,5); 0 = nessuna IVA. */
  function _dividiIva(importo, aliquota, modo) {
    var x = +importo || 0, al = +aliquota || 0;
    if (al <= 0) return { netto: x, iva: 0 };
    if (modo === 'lordo') { var iva = Math.round(x * al / (100 + al) * 100) / 100; return { netto: Math.round((x - iva) * 100) / 100, iva: iva }; }
    return { netto: x, iva: Math.round(x * al) / 100 };
  }
  /* L'importo «come inserito» di una voce lordo (se manca il campo, lo ricava dal netto). */
  function _lordoDi(v, quale) {
    var l = v['importo' + quale + 'Lordo'];
    if (l != null && l !== '') return +l || 0;
    var n = +v['importo' + quale] || 0, al = +v.ivaAliquota || 0;
    return Math.round(n * (100 + al)) / 100;
  }
  function _syncSpesaIva(v) {
    if (v.isIva) return Promise.resolve();
    var aliquota = +v.ivaAliquota || 0;
    var figlia = v.ivaVoceSpesaId ? B._vociSpesa.find(function (x) { return x.id === v.ivaVoceSpesaId; }) : null;

    if (aliquota <= 0) {
      if (!figlia) return Promise.resolve();
      return db.collection('vociSpesa').doc(figlia.id).delete()
        .then(function () { return _logWrite('voceSpesa', figlia.id, 'Spesa — ' + figlia.categoria, 'delete', [{ campo: '(record)', prima: 'presente', dopo: null }]); })
        .then(function () { return db.collection('vociSpesa').doc(v.id).update({ ivaVoceSpesaId: '' }); })
        .then(function () {
          B._vociSpesa = B._vociSpesa.filter(function (x) { return x.id !== figlia.id; });
          v.ivaVoceSpesaId = '';
        });
    }

    /* Preventivato e sostenuto si proiettano entrambi sull'aliquota, così la voce IVA
       permette anche una previsione (non solo il consuntivo) — e porta con sé l'aliquota
       applicata, per distinguere a colpo d'occhio le voci all'11% (sponsor) da quelle
       al 22% (es. abbigliamento/materiali) nel Riepilogo IVA. */
    var lordoModo = v.ivaModo === 'lordo';
    var importoIva = lordoModo ? _dividiIva(_lordoDi(v, 'Sostenuto'), aliquota, 'lordo').iva : _dividiIva(v.importoSostenuto, aliquota).iva;
    var importoIvaPreventivato = lordoModo ? _dividiIva(_lordoDi(v, 'Preventivato'), aliquota, 'lordo').iva : _dividiIva(v.importoPreventivato, aliquota).iva;
    var nome = 'IVA ' + v.categoria;
    var auto = B._trimestreIvaDaData(v.dataSpesa);

    if (figlia) {
      var old = { categoria: figlia.categoria, importoSostenuto: figlia.importoSostenuto, importoPreventivato: figlia.importoPreventivato, ivaAliquota: figlia.ivaAliquota, dataSpesa: figlia.dataSpesa };
      var patch = { categoria: nome, importoSostenuto: importoIva, importoPreventivato: importoIvaPreventivato, ivaAliquota: aliquota, dataSpesa: v.dataSpesa || '' };
      /* IVA già spuntata «versata» ma l'importo cresce: la spunta non copre la parte nuova, torna da versare */
      if (figlia.pagata && importoIva > (+figlia.importoSostenuto || 0)) { patch.pagata = false; old.pagata = true; }
      /* La scadenza di versamento si ricalcola solo se non è mai stata forzata a mano sulla voce IVA. */
      if (!figlia.ivaScadenzaManuale) {
        old.ivaTrimestre = figlia.ivaTrimestre || ''; old.ivaScadenza = figlia.ivaScadenza || '';
        patch.ivaTrimestre = auto ? auto.trimestre : ''; patch.ivaScadenza = auto ? auto.scadenza : '';
      }
      return db.collection('vociSpesa').doc(figlia.id).update(patch)
        .then(function () { return _logWrite('voceSpesa', figlia.id, 'Spesa — ' + nome, 'update', _diff(old, patch, Object.keys(patch))); })
        .then(function () {
          figlia.categoria = nome; figlia.importoSostenuto = importoIva; figlia.importoPreventivato = importoIvaPreventivato; figlia.ivaAliquota = aliquota; figlia.dataSpesa = v.dataSpesa || '';
          if (patch.ivaTrimestre !== undefined) { figlia.ivaTrimestre = patch.ivaTrimestre; figlia.ivaScadenza = patch.ivaScadenza; }
          if (patch.pagata === false) figlia.pagata = false;
        });
    }

    var data = {
      seasonId: B._currentSeasonId, categoria: nome, categoriaSpesaId: v.categoriaSpesaId || '',
      importoPreventivato: importoIvaPreventivato, importoSostenuto: importoIva, ivaAliquota: aliquota, dataSpesa: v.dataSpesa || '',
      note: 'IVA ' + aliquota + '% generata automaticamente sulla voce "' + v.categoria + '"', isIva: true, pagata: false, ivaEscluso: false,
      ivaTrimestre: auto ? auto.trimestre : '', ivaScadenza: auto ? auto.scadenza : '', ivaScadenzaManuale: false
    };
    var ref = db.collection('vociSpesa').doc();
    return ref.set(data).then(function () {
      data.id = ref.id;
      B._vociSpesa.push(data);
      v.ivaVoceSpesaId = ref.id;
      return db.collection('vociSpesa').doc(v.id).update({ ivaVoceSpesaId: ref.id });
    }).then(function () {
      return _logWrite('voceSpesa', ref.id, 'Spesa — ' + nome, 'create', _diff({}, data, Object.keys(data)));
    });
  }

  /* ---- CATEGORIE DI SPESA (gestione, valide per tutte le stagioni) ---- */
  function _renderCategorieSpesaModalList() {
    var list = document.getElementById('categorieSpesaModalList');
    list.innerHTML = B._categorieSpesa.length ? B._categorieSpesa.map(function (c) {
      return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:#f8fafc;border-radius:8px">' +
        '<span>' + esc(c.nome) + '</span>' +
        '<button class="dg-btn-icon-only" title="Elimina" onclick="DG.deleteCategoriaSpesa(\'' + c.id + '\')">' + B._delIconSm() + '</button>' +
        '</div>';
    }).join('') : '<p class="dg-muted">Nessuna categoria ancora.</p>';
  }

  DG.addCategoriaSpesa = function () {
    var input = document.getElementById('categoriaSpesaNewInput');
    var nome = input.value.trim();
    if (!nome) return;
    if (B._categorieSpesa.some(function (c) { return c.nome.toLowerCase() === nome.toLowerCase(); })) { alert('Categoria già esistente.'); return; }
    var data = { nome: nome, createdAt: new Date().toISOString() };
    var ref = db.collection('categorieSpesa').doc();
    ref.set(data).then(function () {
      data.id = ref.id;
      B._categorieSpesa.push(data);
      B._categorieSpesa.sort(function (a, b) { return a.nome.localeCompare(b.nome); });
      return _logWrite('categoriaSpesa', ref.id, 'Categoria di spesa — ' + nome, 'create', _diff({}, data, Object.keys(data)));
    }).then(function () {
      input.value = '';
      _renderCategorieSpesaModalList();
      _renderSpese();
    }).catch(function (e) { alert('Errore: ' + e.message); });
  };

  DG.deleteCategoriaSpesa = function (id) {
    var c = _categoriaSpesaById(id);
    if (!c) return;
    confirm('Eliminare la categoria "' + c.nome + '"? Le voci di spesa che la usano perderanno l\'assegnazione.', function () {
      db.collection('categorieSpesa').doc(id).delete()
        .then(function () { return _logWrite('categoriaSpesa', id, 'Categoria di spesa — ' + c.nome, 'delete', [{ campo: '(record)', prima: 'presente', dopo: null }]); })
        .then(function () {
          B._categorieSpesa = B._categorieSpesa.filter(function (x) { return x.id !== id; });
          _renderCategorieSpesaModalList();
          _renderSpese();
        })
        .catch(function (e) { alert('Errore: ' + e.message); });
    });
  };

  /* ---- Esportato per gli altri file del Budget ---- */
  B._calcSpeseKpi = _calcSpeseKpi;
  B._dividiIva = _dividiIva;
  B._statoVoceSpesa = _statoVoce;
  B._urgenzaVoceSpesa = _urgenzaVoce;
  B._calcSpeseForecast = _calcSpeseForecast;
  B._categoriaSpesaById = _categoriaSpesaById;
  B._categorieSpesaOptionsHtml = _categorieSpesaOptionsHtml;
  B._isSottospesaCredito = _isSottospesaCredito;
  B._loadAuditLog = _loadAuditLog;
  B._ensureAuditLog = _ensureAuditLog;
  B._renderCategorieSpesaModalList = _renderCategorieSpesaModalList;
  B._renderDashSpeseWidget = _renderDashSpeseWidget;
  B._renderSpese = _renderSpese;
  B._renderSpeseForecast = _renderSpeseForecast;
  B._sommaSottospese = _sommaSottospese;
  B._sommaSottospeseIncassato = _sommaSottospeseIncassato;
  B._sommaSottospeseIncassoPrevisto = _sommaSottospeseIncassoPrevisto;
  B._sommaSottospesePreventivate = _sommaSottospesePreventivate;
  B._sottospeseOf = _sottospeseOf;
  B._statoSottospesa = _statoSottospesa;
  B._syncSpesaIva = _syncSpesaIva;
  B._syncVoceDaSottospese = _syncVoceDaSottospese;

})();
