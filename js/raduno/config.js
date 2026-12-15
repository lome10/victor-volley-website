/* Raduno Volley S3: UNICO posto in cui si dice da dove arrivano i punteggi. Per mettere davanti un'altra CDN si cambiano
   questi due indirizzi (e si aggiunge il nuovo host a connect-src in vercel.json): le pagine restano come sono. */
window.RADUNO_CONFIG = {
  punti: '/api/raduno',
  info: '/api/raduno?info='          /* seguito dal numero di versione */
};
