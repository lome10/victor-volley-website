/**
 * Avviso dei compleanni degli atleti (VVW-61). Non è una funzione Vercel (inizia con «_»): la chiama il giro
 * giornaliero dei promemoria (api/promemoria.js), in un blocco a parte, dopo l'invio ai genitori.
 *
 * Nei giorni con almeno un compleanno parte UNA mail alla società con chi compie gli anni oggi (nome, anni,
 * categoria) e, sotto, i compleanni dei 7 giorni dopo. Nei giorni senza compleanni non parte niente.
 * Se nei 7 giorni dopo non c'è nessuno, la mail dice comunque chi è il PROSSIMO in calendario, anche se è più
 * lontano (tutti quelli di quel giorno): così ogni mail annuncia la successiva.
 *
 * Variabile d'ambiente su Vercel (mai nel repository): COMPLEANNI_TO = l'indirizzo che riceve la mail.
 * Se manca o non è un indirizzo valido, questa parte non fa nulla ("skipped"). Mai ai genitori, mai agli atleti.
 *
 * Idempotenza: un documento in promemoriaInviati/ (giorno + impronta del destinatario, nessun nome) e la mail di
 * quel giorno non riparte. I nomi dei ragazzi stanno solo nel corpo della mail: non nell'oggetto, non nei log,
 * non nella prova a secco (?dry=1), che riporta solo numeri.
 *
 * Il conto dei giorni è quello del riquadro del pannello: js/admin/compleanni-calc.js, caricato qui senza toccare
 * lo spazio globale (come fa api/_ricevuta-pdf.js con js/ricevuta-doc.js; il file è in "includeFiles" di vercel.json).
 */
const fs = require('fs');
const path = require('path');
const E = require('./_email-layout');
const L = require('./_promemoria-logic');
const { docId } = require('./_promemoria-calcolo');
const { inviaEmail } = require('./_email');

const sandbox = { Admin: {} };
new Function('window', fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'compleanni-calc.js'), 'utf8'))(sandbox);
const C = sandbox.Admin.compleanniCalc;

const GIORNI_DOPO = 7;
const h = E.h;
const mask = (e) => e.replace(/^(.).*@(.).*(\..+)$/, '$1***@$2***$3');

/** Il destinatario dalla variabile d'ambiente: un indirizzo solo, valido; altrimenti null. */
function destinatario(valore) {
  const s = String(valore || '').trim().toLowerCase();
  return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(s) ? s : null;
}

/** Nome nella mail: chi non ha né nome né cognome compare come «Senza nome», come nel riquadro del pannello. */
const nomeMail = (v) => v.nome || 'Senza nome';

/** Scheda di ogni atleta: nome e categoria da atleti; dall'anagrafica riservata (atletiDati) si prende SOLO la
 *  data di nascita e, solo se lì manca, vale quella di atleti (dato vecchio) — stesso ordine di
 *  api/_allenatore-logic.js. Nient'altro di atletiDati entra in memoria (codice fiscale, note, info mediche). */
function unisci(atleti, riservati) {
  const date = new Map(riservati.map((r) => [r.id, r.dataNascita]));
  return atleti.map((a) => Object.assign({}, a, { dataNascita: date.get(a.id) || a.dataNascita }));
}

/** Chi compie gli anni oggi e nei 7 giorni dopo. Funzione pura.
 *  `successivo`: solo se nei 7 giorni dopo non c'è nessuno, il primo compleanno che viene dopo (entro un anno),
 *  con tutti gli atleti di quel giorno. Chi compie gli anni oggi non è «il prossimo» di se stesso. */
function calcola(schede, oggi) {
  const e = C.elenco(schede, oggi, GIORNI_DOPO);
  const prossimi = e.voci.filter((v) => v.tra > 0);
  let successivo = [];
  if (!prossimi.length) {
    const dopo = C.elenco(schede, oggi, 366).voci.filter((v) => v.tra > 0);   // già in ordine di data
    successivo = dopo.filter((v) => v.tra === dopo[0].tra);
  }
  return { oggi: e.voci.filter((v) => v.tra === 0), prossimi, successivo, senzaData: e.senzaData, totale: e.totale };
}

function rigaTesto(v, conGiorno) {
  return '- ' + nomeMail(v) + ': ' + C.anniTesto(v.anni) + (v.categoria ? ' (' + v.categoria + ')' : '') + (conGiorno ? ', ' + C.giornoEsteso(v.data) : '');
}

function schedaOggi(v) {
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 10px"><tr>' +
    '<td width="5" bgcolor="' + E.MAGENTA + '" style="width:5px;background:' + E.MAGENTA + ';border-radius:6px 0 0 6px">&nbsp;</td>' +
    '<td bgcolor="#fdf2f7" style="background:#fdf2f7;border-radius:0 6px 6px 0;padding:12px 16px;font-family:' + E.FONT + ';font-size:16px;line-height:1.5;color:#1e293b">' +
      '<strong>' + h(nomeMail(v)) + '</strong> compie ' + h(C.anniTesto(v.anni)) +
      (v.categoria ? '<div style="font-size:13px;color:#64748b">' + h(v.categoria) + '</div>' : '') +
    '</td></tr></table>';
}

function rigaProssimo(v) {
  return '<tr><td style="padding:8px 0;border-bottom:1px solid #e2e8f0;font-family:' + E.FONT + ';font-size:14px;line-height:1.45;color:#2b3a4b">' +
    '<strong>' + h(nomeMail(v)) + '</strong> · ' + h(C.anniTesto(v.anni)) + (v.categoria ? ' · ' + h(v.categoria) : '') +
    '<div style="font-size:13px;color:#64748b">' + h(C.giornoEsteso(v.data)) + ' (' + h(C.quando(v.tra)) + ')</div></td></tr>';
}

/** La mail del mattino. `c` = risultato di calcola(), con almeno un compleanno oggi. */
function componiEmail(c, siteUrl) {
  const n = c.oggi.length;
  const link = siteUrl.replace(/\/$/, '') + '/admin';
  const subject = n === 1 ? 'Victor Volley — oggi 1 compleanno' : 'Victor Volley — oggi ' + n + ' compleanni';
  const intro = n === 1 ? 'Oggi compie gli anni:' : 'Oggi compiono gli anni:';
  const dopo = c.successivo || [];
  const titoloDopo = dopo.length > 1 ? 'Prossimi compleanni' : 'Prossimo compleanno';
  const text = ['Buongiorno,', '', intro, ''].concat(c.oggi.map((v) => rigaTesto(v, false)))
    .concat(c.prossimi.length ? ['', 'Nei prossimi ' + GIORNI_DOPO + ' giorni:', ''].concat(c.prossimi.map((v) => rigaTesto(v, true))) : [])
    .concat(dopo.length ? ['', titoloDopo + ':', ''].concat(dopo.map((v) => rigaTesto(v, true) + ' — ' + C.quando(v.tra))) : [])
    .concat(['', 'Tutti i compleanni del mese sono nella Dashboard del pannello: ' + link, '', 'ASD Victor Volley']).join('\n');
  const corpo =
    '<p style="margin:0 0 16px">' + h(intro) + '</p>' +
    c.oggi.map(schedaOggi).join('') +
    (c.prossimi.length
      ? '<h2 style="margin:26px 0 6px;font-family:' + E.FONT + ';font-size:17px;color:' + E.BLU + '">Nei prossimi ' + GIORNI_DOPO + ' giorni</h2>' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + c.prossimi.map(rigaProssimo).join('') + '</table>'
      : '') +
    (dopo.length
      ? '<h2 style="margin:26px 0 6px;font-family:' + E.FONT + ';font-size:17px;color:' + E.BLU + '">' + titoloDopo + '</h2>' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + dopo.map(rigaProssimo).join('') + '</table>'
      : '') +
    E.pulsante('Apri il pannello', link) +
    E.riquadro('Questa mail arriva solo nei giorni in cui c’è almeno un compleanno. Contiene dati di atleti: non inoltrarla.');
  const html = E.cornice({ anteprima: n === 1 ? 'Oggi c’è 1 compleanno in società.' : 'Oggi ci sono ' + n + ' compleanni in società.', titolo: 'Compleanni di oggi', corpo, site: siteUrl });
  return { subject, text, html };
}

/**
 * Il passo dei compleanni dentro il giro dei promemoria. Non lancia mai dati personali: il riepilogo ha solo numeri.
 * @param {{db:object, cfg:object, oggi:string, dry:boolean, to?:string, invia?:Function}} p
 *   cfg = configEmail(); to = valore di COMPLEANNI_TO; invia = sostituto di inviaEmail (per le prove)
 */
async function eseguiCompleanni({ db, cfg, oggi, dry, to, invia }) {
  const dest = destinatario(to);
  if (!dest) return { skipped: 'COMPLEANNI_TO non configurata' };

  // dall'anagrafica riservata il server chiede a Firestore la sola data di nascita (select): il resto non viene letto
  const [atletiSnap, datiSnap] = await Promise.all([db.collection('atleti').get(), db.collection('atletiDati').select('dataNascita').get()]);
  const c = calcola(unisci(atletiSnap.docs.map((d) => ({ id: d.id, ...d.data() })), datiSnap.docs.map((d) => ({ id: d.id, ...d.data() }))), oggi);
  const out = { oggi: c.oggi.length, prossimi7: c.prossimi.length, senzaData: c.senzaData, atleti: c.totale, destinatario: mask(dest), inviata: false };

  const ref = db.collection('promemoriaInviati').doc(docId('compleanni_' + oggi, dest));
  out.giaInviata = (await ref.get()).exists;
  if (dry) { out.dry = true; return out; }
  if (!c.oggi.length || out.giaInviata) return out;

  await (invia || inviaEmail)(cfg, { email: dest }, componiEmail(c, cfg.site));
  await ref.set({ chiave: 'compleanni_' + oggi, tipo: 'compleanni', giorno: oggi, inviatoIl: new Date().toISOString(), destinatario: mask(dest), quanti: c.oggi.length });
  out.inviata = true;
  return out;
}

module.exports = { GIORNI_DOPO, destinatario, unisci, calcola, componiEmail, eseguiCompleanni, oggiRoma: L.oggiRoma };
