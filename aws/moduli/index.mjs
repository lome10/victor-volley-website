// Victor Volley — moduli del sito (Contatti, Sponsor, Unisciti a noi). VVW-47, 03/12/2026.
// Gira su AWS Lambda (Stoccolma) DIETRO CloudFront: CloudFront aggiunge l'header
// CloudFront-Viewer-Address = "IP:porta" di chi scrive (richiesta della Polizia Postale).
// Ogni invio: prima si SALVA in DynamoDB (tabella victor-moduli, cancellazione dopo 12 mesi),
// poi si manda la mail con Brevo. Se la mail non parte, il messaggio resta salvato.
import { DynamoDBClient, PutItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { randomUUID } from 'node:crypto';

const db = new DynamoDBClient({});
const TABELLA = process.env.TABELLA || 'victor-moduli';
const GIORNI_CONSERVAZIONE = 365;
const MAX_CAMPO = 5000;
const MAX_CAMPI = 25;
const ORIGINI = (process.env.ORIGINI || 'https://www.victorvolley.it,https://victorvolley.it').split(',').map(s => s.trim());

const NOMI_MODULO = { contatti: 'Contatti', sponsor: 'Diventa partner', unisciti: 'Unisciti a noi' };

/** "1.2.3.4:5678" o "2001:db8::1:5678" -> { ip, porta }: la porta e' dopo l'ULTIMO due punti. */
export function dividiIndirizzo(raw) {
  const s = String(raw || '').trim();
  const i = s.lastIndexOf(':');
  if (i <= 0) return { ip: s || null, porta: null };
  const porta = Number(s.slice(i + 1));
  return { ip: s.slice(0, i), porta: Number.isInteger(porta) ? porta : null };
}

function header(event, nome) {
  const h = event.headers || {};
  return h[nome] ?? h[nome.toLowerCase()] ?? null;
}

function cors(origin) {
  const ok = origin && ORIGINI.includes(origin);
  return {
    'Content-Type': 'application/json',
    ...(ok ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {}),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Max-Age': '600'
  };
}

const risposta = (code, body, origin) => ({ statusCode: code, headers: cors(origin), body: JSON.stringify(body) });

/** Solo testi, massimo MAX_CAMPI campi, ognuno tagliato a MAX_CAMPO caratteri. */
export function pulisciCampi(dati) {
  const out = {};
  if (!dati || typeof dati !== 'object' || Array.isArray(dati)) return out;
  for (const [k, v] of Object.entries(dati).slice(0, MAX_CAMPI)) {
    if (k === 'access_key' || !/^[a-z_]{1,40}$/i.test(k)) continue;
    if (v === null || v === undefined) continue;
    out[k] = String(v).slice(0, MAX_CAMPO);
  }
  return out;
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Mail con la stessa grafica delle notifiche di Web3Forms usate finora (richiesta di Lorenzo, 03/12).
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const NASCOSTI = new Set(['subject', 'from_name', 'modulo_id', 'botcheck']);
// Voci del browser che nella mail confondono (restano salvate nell'archivio).
const DISPOSITIVO_NASCOSTI = new Set(['connessione']);

/** Riga "documento" del browser -> parole semplici, es. "PC Windows 10/11, Chrome 158". La riga intera resta nell'archivio. */
export function dispositivoLeggibile(ua) {
  const u = String(ua || '');
  if (!u) return '-';
  let so = 'dispositivo sconosciuto', m;
  if ((m = u.match(/iPhone OS (\d+)[_.]?(\d+)?/))) so = `iPhone, iOS ${m[1]}${m[2] ? '.' + m[2] : ''}`;
  else if ((m = u.match(/iPad.*?OS (\d+)[_.]?(\d+)?/))) so = `iPad, iPadOS ${m[1]}${m[2] ? '.' + m[2] : ''}`;
  else if ((m = u.match(/Android (\d+(?:\.\d+)?)(?:; ([^;)]+))?/))) {
    const modello = (m[2] || '').replace(/\s*Build\/.*$/, '').trim();
    so = `telefono/tablet Android ${m[1]}${modello && modello !== 'K' ? ' (modello ' + modello + ')' : ''}`;
  }
  else if (/Windows NT 10\.0/.test(u)) so = 'PC Windows 10/11';
  else if ((m = u.match(/Windows NT (\d+\.\d+)/))) so = `PC Windows (NT ${m[1]})`;
  else if (/Macintosh|Mac OS X/.test(u)) so = 'Mac (macOS)';
  else if (/CrOS/.test(u)) so = 'Chromebook';
  else if (/Linux/.test(u)) so = 'PC Linux';
  let br = 'browser sconosciuto';
  const v = re => { const x = u.match(re); return x ? x[1] : ''; };
  if (/Instagram/.test(u)) br = 'app Instagram';
  else if (/FBAN|FBAV|FB_IAB/.test(u)) br = 'app Facebook';
  else if (/WhatsApp/.test(u)) br = 'app WhatsApp';
  else if (/TikTok|musical_ly|BytedanceWebview/.test(u)) br = 'app TikTok';
  else if (/Edg(A|iOS)?\//.test(u)) br = 'Edge ' + v(/Edg(?:A|iOS)?\/(\d+)/);
  else if (/OPR\/|Opera/.test(u)) br = 'Opera ' + v(/OPR\/(\d+)/);
  else if (/SamsungBrowser/.test(u)) br = 'Samsung Internet ' + v(/SamsungBrowser\/(\d+)/);
  else if (/CriOS\//.test(u)) br = 'Chrome ' + v(/CriOS\/(\d+)/);
  else if (/FxiOS\//.test(u)) br = 'Firefox ' + v(/FxiOS\/(\d+)/);
  else if (/Firefox\//.test(u)) br = 'Firefox ' + v(/Firefox\/(\d+)/);
  else if (/Chrome\//.test(u)) br = 'Chrome ' + v(/Chrome\/(\d+)/);
  else if (/Safari\//.test(u)) br = 'Safari ' + v(/Version\/(\d+(?:\.\d+)?)/);
  else if (/curl\//.test(u)) br = 'programma curl (non un browser)';
  return `${so}, ${br.trim()}`;
}
const etichetta = k => { const t = k.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const campo = (k, v, colore = '#3548cc') => `<div style="margin-bottom: 16px; padding-bottom: 8px;"><div style="font-weight: bold; color: ${colore}; font-size: 14px; margin-bottom: 4px; font-family: ${FONT};">${esc(k)}</div><div style="color: #333; font-size: 16px; font-family: ${FONT};">${esc(v).replace(/\n/g, '<br>')}</div></div>`;

export function htmlMail(rec) {
  const ora = new Date(rec.ricevuto_ms).toLocaleString('it-IT', { timeZone: 'Europe/Rome' });
  const campi = Object.entries(rec.campi).filter(([k]) => !NASCOSTI.has(k)).map(([k, v]) => campo(etichetta(k), v)).join('');
  const tecnici = [
    ['Indirizzo IP', rec.ip || '-'], ['Porta sorgente', rec.porta ?? '-'],
    ['Data e ora (Italia)', ora], ['Data e ora (UTC)', rec.ricevuto_utc],
    ['Dispositivo', dispositivoLeggibile(rec.user_agent)],
    ['Paese / citta\' (stima dall\'IP)', [rec.paese, rec.citta].filter(Boolean).join(' / ') || '-'],
    ['Rete (ASN)', rec.provider_asn || '-'],
    ...Object.entries(rec.dispositivo || {}).filter(([k, v]) => v && !DISPOSITIVO_NASCOSTI.has(k)).map(([k, v]) => [etichetta(k), v]),
    ['Codice richiesta', rec.id]
  ].map(([k, v]) => `<tr><td style="padding: 3px 8px 3px 0; color: #999999; font-size: 12px; vertical-align: top; white-space: nowrap; font-family: ${FONT};">${esc(k)}</td><td style="padding: 3px 0; color: #333; font-size: 12px; font-family: ${FONT}; word-break: break-all;">${esc(v)}</td></tr>`).join('');
  return `<html><head><meta name="viewport" content="width=device-width" /><meta http-equiv="Content-Type" content="text/html; charset=UTF-8" /></head>
<body style="background-color: #f9fafb; font-family: ${FONT}; -webkit-font-smoothing: antialiased; font-size: 14px; line-height: 1.4; margin: 0; padding: 0;">
<table border="0" cellpadding="0" cellspacing="0" style="border-collapse: separate; width: 100%; background-color: #f9fafb;"><tr><td>&nbsp;</td>
<td style="font-family: ${FONT}; font-size: 14px; vertical-align: top; display: block; margin: 0 auto; max-width: 580px; padding: 10px; width: 580px;">
<div style="box-sizing: border-box; display: block; margin: 0 auto; max-width: 580px; padding: 10px;">
<span style="color: transparent; display: none; height: 0; max-height: 0; max-width: 0; opacity: 0; overflow: hidden; visibility: hidden; width: 0;">Form Submission Data from your website.</span>
<table style="border-collapse: separate; width: 100%; background-color: #ffffff; border-radius: 8px; border: 1px solid #e5e7eb;"><tr><td style="font-family: ${FONT}; font-size: 14px; vertical-align: top; box-sizing: border-box; padding: 20px;">
<p style="font-family: ${FONT}; font-size: 16px; font-weight: normal; margin: 0; margin-bottom: 15px; line-height: 18px;">Hello, <br> <br> A new form has been submitted on your website. Details below.</p><br />
<div style="font-family: ${FONT}; line-height: 1.6; color: #333;">${campi}</div>
</td></tr></table>
<table border="0" cellpadding="0" cellspacing="0" style="border-collapse: separate; width: 100%; margin-top: 12px; background-color: #ffffff; border-radius: 8px; border: 1px solid #e5e7eb;"><tr><td style="padding: 14px 20px;">
<div style="font-weight: bold; color: #999999; font-size: 12px; margin-bottom: 6px; font-family: ${FONT};">Dati tecnici del mittente (conservati 12 mesi)</div>
<table border="0" cellpadding="0" cellspacing="0" style="width: 100%;">${tecnici}</table>
</td></tr></table>
<div style="clear: both; margin-top: 10px; text-align: center; width: 100%;"><table border="0" cellpadding="0" cellspacing="0" style="width: 100%; text-align: center;">
<tr><td style="font-family: ${FONT}; vertical-align: top; padding-bottom: 10px; padding-top: 10px; font-size: 12px; color: #999999; text-align: center;">Visitor IP: ${esc(rec.ip || '-')}. Porta: ${esc(rec.porta ?? '-')}.</td></tr>
<tr><td style="font-family: ${FONT}; vertical-align: top; padding-top: 10px; font-size: 12px; color: #999999; text-align: center;"><span style="color: #999999">This e-mail was sent from <a href="https://www.victorvolley.it/" target="_blank" style="color:#999999">https://www.victorvolley.it/</a></span></td></tr>
</table></div>
</div></td><td>&nbsp;</td></tr></table></body></html>`;
}

async function mandaMail(rec) {
  const key = process.env.BREVO_API_KEY, from = process.env.EMAIL_FROM, a = process.env.DESTINATARIO;
  if (!key || !from || !a) return 'mail non configurata';
  const replyTo = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rec.campi.email || '') ? { email: rec.campi.email } : undefined;
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      sender: { email: from, name: (rec.campi.from_name || 'Sito Victor Volley').slice(0, 70) },
      to: [{ email: a }],
      ...(replyTo ? { replyTo } : {}),
      subject: (rec.campi.subject || rec.campi.oggetto || ('Nuovo messaggio: ' + rec.modulo_nome)).slice(0, 150),
      htmlContent: htmlMail(rec)
    })
  });
  return r.ok ? 'inviata' : `errore Brevo ${r.status}`;
}

export const handler = async (event) => {
  const origin = header(event, 'origin');
  const metodo = event.requestContext?.http?.method || 'POST';
  if (metodo === 'OPTIONS') return { statusCode: 204, headers: cors(origin), body: '' };

  // Solo attraverso CloudFront: CloudFront aggiunge questo header segreto, chi chiama la funzione direttamente no.
  if (!process.env.ORIGIN_SECRET || header(event, 'x-origin-secret') !== process.env.ORIGIN_SECRET) {
    return risposta(403, { success: false }, origin);
  }
  if (metodo !== 'POST') return risposta(405, { success: false }, origin);

  let dati;
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
    if (raw.length > 60000) return risposta(413, { success: false }, origin);
    dati = JSON.parse(raw);
  } catch { return risposta(400, { success: false }, origin); }

  const campi = pulisciCampi(dati);
  const modulo = NOMI_MODULO[campi.modulo_id] ? campi.modulo_id : 'sconosciuto';
  const viewer = header(event, 'cloudfront-viewer-address');
  const { ip, porta } = dividiIndirizzo(viewer);
  const ms = Date.now();
  const rec = {
    id: header(event, 'x-amz-cf-id') || randomUUID(),
    ricevuto_ms: ms,
    ricevuto_utc: new Date(ms).toISOString(),
    modulo, modulo_nome: NOMI_MODULO[modulo] || 'Modulo',
    ip, porta, viewer_address: viewer,
    user_agent: header(event, 'user-agent'),
    lingua: header(event, 'accept-language'),
    origin, referer: header(event, 'referer'),
    paese: header(event, 'cloudfront-viewer-country'),
    citta: header(event, 'cloudfront-viewer-city'),
    provider_asn: header(event, 'cloudfront-viewer-asn'),
    campi,
    // Tutti gli header ricevuti (dispositivo, client hints, TLS, posizione stimata da CloudFront...), tranne quelli segreti.
    headers: Object.fromEntries(Object.entries(event.headers || {})
      .filter(([k]) => !/^(x-origin-secret|cookie|authorization)$/i.test(k))
      .map(([k, v]) => [k.toLowerCase(), String(v).slice(0, 1000)])),
    // Dati che il browser manda da se' (schermo, fuso orario, lingua...), se presenti.
    dispositivo: pulisciCampi(dati && dati._dispositivo)
  };
  delete rec.campi._dispositivo;

  const S = v => (v === null || v === undefined ? { NULL: true } : { S: String(v) });
  await db.send(new PutItemCommand({
    TableName: TABELLA,
    Item: {
      id: { S: rec.id }, ricevuto_utc: { S: rec.ricevuto_utc }, ricevuto_ms: { N: String(ms) },
      scadenza: { N: String(Math.floor(ms / 1000) + GIORNI_CONSERVAZIONE * 86400) },
      modulo: { S: modulo }, ip: S(ip), porta: porta === null ? { NULL: true } : { N: String(porta) },
      viewer_address: S(viewer), user_agent: S(rec.user_agent), lingua: S(rec.lingua),
      origin: S(origin), referer: S(rec.referer), paese: S(rec.paese),
      citta: S(rec.citta), provider_asn: S(rec.provider_asn),
      campi: { M: Object.fromEntries(Object.entries(campi).map(([k, v]) => [k, { S: v }])) },
      headers: { M: Object.fromEntries(Object.entries(rec.headers).map(([k, v]) => [k, { S: v }])) },
      dispositivo: { M: Object.fromEntries(Object.entries(rec.dispositivo).map(([k, v]) => [k, { S: v }])) },
      mail: { S: 'in corso' }
    }
  }));

  let esito;
  try { esito = await mandaMail(rec); } catch (e) { esito = 'errore: ' + String(e?.message || e).slice(0, 200); }
  try {
    await db.send(new UpdateItemCommand({
      TableName: TABELLA, Key: { id: { S: rec.id } },
      UpdateExpression: 'SET mail = :m', ExpressionAttributeValues: { ':m': { S: esito } }
    }));
  } catch { /* il messaggio e' gia' salvato */ }
  if (esito !== 'inviata') console.log('mail non inviata', rec.id, esito);

  return risposta(200, { success: true }, origin);
};
