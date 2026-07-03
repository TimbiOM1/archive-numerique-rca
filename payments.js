/**
 * payments.js — Paiement mobile money (Archive Numérique RCA)
 *
 * ⚠️ IMPORTANT — INTÉGRATION RÉELLE :
 * Ce module fournit un circuit de paiement complet et fonctionnel, mais la
 * CONFIRMATION est SIMULÉE (voir `verify`). En production, remplacez le corps de
 * `initiate` / `verify` de chaque adaptateur par les appels à l'API réelle de
 * l'opérateur ou d'un agrégateur (CinetPay, Paydunya, etc.), et confirmez les
 * paiements UNIQUEMENT via un webhook signé côté serveur — jamais depuis le client.
 * L'encaissement suppose un contrat marchand et le respect de la réglementation
 * BEAC / COBAC sur la monnaie électronique.
 */

// Catalogue des opérateurs (couleur = charte visuelle ; prefixes = indicatifs RCA indicatifs)
const CATALOGUE = {
  orange_money:  { nom: 'Orange Money',         couleur: '#FF7900', prefixes: ['70','72','75','76'] },
  telecel_money: { nom: 'Telecel Money',        couleur: '#E4002B', prefixes: ['77'] },
  moov_money:    { nom: 'Moov Money',           couleur: '#0A5BA9', prefixes: ['74','75'] },
  wave:          { nom: 'Wave',                 couleur: '#1DC3FF', prefixes: [] },
  express_union: { nom: 'Express Union Mobile', couleur: '#F5A800', prefixes: [] },
  mtn_momo:      { nom: 'MTN MoMo',             couleur: '#FFCC00', prefixes: [] },
};

// Opérateurs activés (via .env PAYMENTS_OPERATORS, sinon jeu par défaut pertinent RCA + zone CEMAC)
function enabledOperatorIds() {
  const env = (process.env.PAYMENTS_OPERATORS || '').trim();
  if (env) return env.split(',').map(s => s.trim()).filter(id => CATALOGUE[id]);
  return ['orange_money', 'telecel_money', 'moov_money', 'wave', 'express_union'];
}

function enabled()  { return String(process.env.PAYMENTS_ENABLED || 'true').toLowerCase() === 'true'; }
function currency() { return process.env.PAYMENTS_CURRENCY || 'XAF'; }
function pdfFee()   { return Math.max(0, parseInt(process.env.PDF_FEE_XAF || '1000', 10) || 0); }

function listOperators() {
  return enabledOperatorIds().map(id => ({ id, nom: CATALOGUE[id].nom, couleur: CATALOGUE[id].couleur, prefixes: CATALOGUE[id].prefixes }));
}
function isOperator(id) { return enabledOperatorIds().includes(id); }

/** Normalise un numéro RCA (+236) → 8 chiffres nationaux. */
function normalizeNumero(numero) {
  let n = String(numero || '').replace(/[^\d]/g, '');
  if (n.startsWith('236')) n = n.slice(3);
  return n;
}
function validateNumero(numero) {
  const n = normalizeNumero(numero);
  return n.length >= 8 && n.length <= 9;   // tolérant : plans de numérotation variables
}
function maskNumero(numero) {
  const n = normalizeNumero(numero);
  if (n.length < 4) return '+236 ••••';
  return '+236 ' + n.slice(0, 2) + ' •• •• ' + n.slice(-2);
}
function genRef() {
  const d = new Date();
  const stamp = d.toISOString().slice(0, 10).replace(/-/g, '') ;
  return 'ARC-' + stamp + '-' + Math.random().toString(36).slice(2, 8).toUpperCase();
}

/* ------------------------------------------------------------------ *
 * ADAPTATEURS PAR OPÉRATEUR
 * Chaque adaptateur expose initiate() et verify().
 * → Branchez ici les vraies API. Le comportement par défaut est une SIMULATION.
 * ------------------------------------------------------------------ */
function simuInitiate(operateur, ctx) {
  // TODO PRODUCTION : appeler l'API de l'opérateur / agrégateur, retourner sa référence
  //   et l'instruction réelle (push USSD, deep-link, QR Wave, etc.).
  const ref = operateur.toUpperCase().slice(0, 3) + '-' + Math.random().toString(36).slice(2, 10).toUpperCase();
  const instructions = {
    orange_money:  'Une demande de paiement a été envoyée. Composez #150# et validez avec votre code secret Orange Money.',
    telecel_money: 'Composez le code Telecel Money et confirmez le paiement avec votre code PIN.',
    moov_money:    'Composez #155# et validez la demande de paiement Moov Money.',
    wave:          'Ouvrez l’application Wave et confirmez la demande de paiement reçue.',
    express_union: 'Validez la demande de paiement Express Union Mobile reçue par notification.',
    mtn_momo:      'Composez *126# et validez le paiement MTN MoMo avec votre code.',
  };
  return { operateurRef: ref, statut: 'en_attente', instruction: instructions[operateur] || 'Validez la demande de paiement sur votre téléphone.' };
}
function simuVerify() {
  // TODO PRODUCTION : interroger le statut réel (ou s'appuyer sur le webhook). Ici : succès simulé.
  return 'reussi';
}

const ADAPTERS = {};
for (const id of Object.keys(CATALOGUE)) {
  ADAPTERS[id] = {
    initiate: (ctx) => simuInitiate(id, ctx),
    verify:   (operateurRef, ctx) => simuVerify(operateurRef, ctx),
  };
}

async function initiate(operateur, ctx) {
  const a = ADAPTERS[operateur];
  if (!a) throw new Error('Opérateur non pris en charge.');
  return a.initiate(ctx || {});
}
async function verify(operateur, operateurRef, ctx) {
  const a = ADAPTERS[operateur];
  if (!a) return 'echoue';
  return a.verify(operateurRef, ctx || {});
}

module.exports = {
  enabled, currency, pdfFee, listOperators, isOperator,
  validateNumero, normalizeNumero, maskNumero, genRef,
  initiate, verify,
  simulated: true, // la confirmation est simulée dans cette version
};
