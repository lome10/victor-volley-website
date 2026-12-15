/**
 * Raduno Volley S3 (VVW-63): i punteggi dei 6 campi per la TV e per i telefoni del pubblico.
 * Servito come /api/raduno (rewrite in vercel.json verso api/sitemap.js, come /api/app-pubblico).
 *
 *   GET /api/raduno            -> solo numeri e stato, meno di 300 caratteri. In CDN per PUNTI_SECONDI.
 *   GET /api/raduno?info=<v>   -> nomi e loghi della versione v. In CDN per un giorno: v e' "versione-p1-...-p6"
 *                                 (versione del pannello e partita in corso su ogni campo), quindi quando cambia una
 *                                 squadra o una partita cambia anche l'indirizzo.
 *
 * Il pubblico non legge MAI Firestore: il documento raduni/corrente e' privato e lo legge solo questa funzione, con
 * l'account di servizio. Le letture dipendono dal tempo (una ogni PUNTI_SECONDI per zona della CDN), non da quanti guardano.
 *
 * Ogni quanto richiedere lo decide la risposta: "p" per i telefoni e "tv" per la TV, in secondi. Si cambiano dal
 * documento (campi prossima e prossimaTv) senza pubblicare niente.
 *
 * Se Firestore non risponde si continua a servire l'ultima copia buona, con "fermo": 1.
 */
const PUNTI_SECONDI = 2;          /* unico posto in cui si decide ogni quanto si rilegge Firestore */
const INFO_SECONDI = 86400;
const ERRORE_SECONDI = 3;         /* dopo un errore non si ritenta prima di cosi' */
const TEMPO_MASSIMO = 5000;       /* ms: oltre, la lettura vale come errore */
const CAMPI = 6;
const STATI = { attesa: 0, corso: 1, finita: 2 };

/* ---------------- dal documento alle due risposte ---------------- */

function intero(v, min, max, predefinito) {
  const n = typeof v === 'number' ? Math.floor(v) : NaN;
  return n >= min && n <= max ? n : predefinito;
}
const testo = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Solo file del sito o di Cloudinary: sono gli unici che la Content-Security-Policy lascia caricare. */
function logo(v) {
  const s = testo(v, 300);
  return /^https:\/\/res\.cloudinary\.com\/[^\s"'<>]+$/.test(s) || /^\/?assets\/[\w./ -]+$/.test(s) ? s.replace(/^assets\//, '/assets/') : '';
}

/** [punti casa, punti ospite, set casa, set ospite, stato, presa]. presa = quante volte il campo ha cambiato
    segnapunti: solo un numero, serve al telefono di chi segna per accorgersi che e' subentrato un altro. */
function campoPunti(c) {
  const o = c && typeof c === 'object' ? c : {};
  return [intero(o.a, 0, 99, 0), intero(o.b, 0, 99, 0), intero(o.sa, 0, 2, 0), intero(o.sb, 0, 2, 0),
    Object.prototype.hasOwnProperty.call(STATI, o.stato) ? STATI[o.stato] : 0, intero(o.presa, 0, 999999, 0)];
}

const ID = /^[a-z0-9]{1,8}$/;
/** L'id della partita in corso sul campo i; finche' nessuno ha cominciato e' la prima dell'elenco. */
function partita(d, i) {
  const c = d['c' + i], t = Array.isArray(d['t' + i]) ? d['t' + i] : [];
  const p = (c && c.p) || (t[0] && t[0].id);
  return ID.test(p) ? p : '';
}
function versione(d) {
  const p = [];
  for (let i = 1; i <= CAMPI; i++) p.push(partita(d, i));
  return intero(d.versione, 0, 999999, 0) + '-' + p.join('-');
}

function punti(doc) {
  const d = doc || {};
  const c = [];
  for (let i = 1; i <= CAMPI; i++) c.push(campoPunti(d['c' + i]));
  return {
    v: versione(d),
    set: d.formula === 3 ? 3 : 1,
    p: intero(d.prossima, 5, 300, 15),
    tv: intero(d.prossimaTv, 2, 60, 2),
    c
  };
}

function info(doc) {
  const d = doc || {};
  const campi = [];
  for (let i = 1; i <= CAMPI; i++) {
    const id = partita(d, i);
    const t = (Array.isArray(d['t' + i]) ? d['t' + i] : []).find((x) => x && id && x.id === id) || {};
    const s = (k) => (d.squadre && Object.prototype.hasOwnProperty.call(d.squadre, k) && d.squadre[k]) || {};
    const casa = s(t.casa), ospite = s(t.ospite);
    campi.push({ casa: testo(casa.nome, 60), ospite: testo(ospite.nome, 60), logoCasa: logo(casa.logo), logoOspite: logo(ospite.logo) });
  }
  return { v: versione(d), titolo: testo(d.titolo, 40) || 'Raduno Volley S3', quando: testo(d.quando, 60), campi };
}

/* ---------------- lettura, con l'ultima copia buona ---------------- */

/* Sostituibile nei test e nella prova in locale: nessuno dei due tocca il database vero. */
let leggi = async () => {
  const { getFirestore } = require('firebase-admin/firestore');
  const snap = await getFirestore(require('./_firebase').getApp()).collection('raduni').doc('corrente').get();
  return snap.exists ? snap.data() : null;
};

let copia = null;          /* { doc, quando } */
let inCorso = null;        /* una sola lettura alla volta */
let erroreDal = -Infinity;

function azzera(nuovaLettura) {
  copia = null; inCorso = null; erroreDal = -Infinity;
  if (nuovaLettura) leggi = nuovaLettura;
}

function conLimite(promessa) {
  let t;
  return Promise.race([promessa, new Promise((_, no) => { t = setTimeout(() => no(new Error('Firestore non risponde')), TEMPO_MASSIMO); })])
    .finally(() => clearTimeout(t));
}

async function documento(adesso) {
  if (copia && adesso - copia.quando < PUNTI_SECONDI * 1000) return { doc: copia.doc, fermo: false };
  if (adesso - erroreDal >= ERRORE_SECONDI * 1000) {
    if (!inCorso) {
      inCorso = conLimite(Promise.resolve().then(leggi))
        .then((doc) => { copia = { doc, quando: adesso }; erroreDal = -Infinity; })
        .catch((e) => { erroreDal = adesso; console.error('[raduno]', e.message); })
        .finally(() => { inCorso = null; });
    }
    await inCorso;
  }
  if (!copia) throw new Error('nessuna copia da servire');
  return { doc: copia.doc, fermo: erroreDal !== -Infinity };
}

/* ---------------- richiesta ---------------- */

/* Due durate diverse: quella della CDN (cdn) e quella del browser (max-age, di solito 0). Con una sola il browser
   terrebbe per conto suo una copia vecchia e la TV senza rete sembrerebbe aggiornata. */
function rispondi(res, stato, cdn, corpo, browser) {
  res.setHeader('Cache-Control', cdn === 'no-store' ? cdn : browser || 'public, max-age=0, must-revalidate');
  if (cdn !== 'no-store') res.setHeader('CDN-Cache-Control', cdn);
  return res.status(stato).json(corpo);
}

async function gestisci(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return rispondi(res, 405, 'no-store', { errore: 'Metodo non consentito.' });
  }
  /* Solo i parametri previsti, controllati PRIMA di leggere: una query inventata aggirerebbe la copia in CDN. */
  const q = req.query || {};
  const v = q.info;
  if (q.raduno !== '1' || Object.keys(q).some((k) => k !== 'raduno' && k !== 'info') ||
      (v !== undefined && !(typeof v === 'string' && /^(0|[1-9]\d{0,5})(-([a-z0-9]{1,8})?){6}$/.test(v)))) {
    return rispondi(res, 400, 'public, s-maxage=60', { errore: 'Parametri non previsti.' });
  }

  const breve = `public, s-maxage=${PUNTI_SECONDI}, stale-while-revalidate=10`;
  let d;
  try { d = await documento(Date.now()); } catch (e) {
    /* Anche l'errore resta in CDN un attimo: mille telefoni non devono diventare mille letture. */
    return rispondi(res, 503, `public, s-maxage=${ERRORE_SECONDI}`, { errore: 'Punteggi non disponibili, riprova tra poco.' });
  }
  if (!d.doc) return rispondi(res, 404, 'public, s-maxage=30', { errore: 'Nessun raduno in corso.' });

  if (v !== undefined) {
    const corpo = info(d.doc);
    /* Versione chiesta e versione letta diverse (nomi appena cambiati): si risponde, ma senza tenerla a lungo. */
    return corpo.v === v
      ? rispondi(res, 200, `public, s-maxage=${INFO_SECONDI}`, corpo, `public, max-age=${INFO_SECONDI}`)
      : rispondi(res, 200, breve, corpo);
  }
  const corpo = punti(d.doc);
  if (d.fermo) corpo.fermo = 1;
  return rispondi(res, 200, breve, corpo);
}

module.exports = { gestisci, punti, info, azzera, PUNTI_SECONDI, INFO_SECONDI, ERRORE_SECONDI };
