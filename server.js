/**
 * server.js — Archive Numérique RCA (API + service du frontend)
 *
 * Rôles : admin | comite | contributeur
 * Comptes : créés en statut "en_attente", activés par l'administrateur (+ e-mail de notification).
 * Dossiers : regroupent les actes ; créés par tout utilisateur actif ou l'administrateur.
 * Documents : soumis → (complement) → approuve → publie  /  rejete
 *             Seul le comité (ou l'admin) certifie et publie. Export PDF des actes certifiés.
 */
const path = require('path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { db, seed, now } = require('./db');
const mailer = require('./mailer');
const { buildActePdf, buildRecuPdf } = require('./pdf');
const pay = require('./payments');

seed(); // amorce au premier démarrage si la base est vide

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '2mb' }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'changez-ce-secret-en-production',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 8 } // 8 h
}));

/* ----------------------------- Helpers ----------------------------- */
const ROLES = ['admin', 'comite', 'contributeur'];
const pubUser = u => u && ({ id: u.id, nom: u.nom, email: u.email, role: u.role, statut: u.statut, organisation: u.organisation });

function currentUser(req) {
  if (!req.session.uid) return null;
  return db.prepare('SELECT * FROM users WHERE id = ?').get(req.session.uid) || null;
}
function requireAuth(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Authentification requise.' });
  if (u.statut !== 'actif') return res.status(403).json({ error: 'Compte non actif. Contactez l’administrateur.' });
  req.user = u; next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role))
      return res.status(403).json({ error: 'Accès refusé : autorisation insuffisante.' });
    next();
  };
}
function logReview(documentId, userId, action, message) {
  db.prepare('INSERT INTO reviews (document_id,user_id,action,message,created_at) VALUES (?,?,?,?,?)')
    .run(documentId, userId, action, message || null, now());
}
function docWithDetails(id) {
  const d = db.prepare(`
    SELECT d.*, a.nom AS auteur_nom, a.email AS auteur_email, c.nom AS certif_nom, f.nom AS dossier_nom
    FROM documents d
    LEFT JOIN users a    ON a.id = d.auteur_id
    LEFT JOIN users c    ON c.id = d.certifie_par
    LEFT JOIN dossiers f ON f.id = d.dossier_id
    WHERE d.id = ?`).get(id);
  if (!d) return null;
  d.reviews = db.prepare(`
    SELECT r.*, u.nom AS user_nom, u.role AS user_role
    FROM reviews r LEFT JOIN users u ON u.id = r.user_id
    WHERE r.document_id = ? ORDER BY r.created_at ASC`).all(id);
  return d;
}
const authorOf = id => db.prepare(
  'SELECT u.id,u.nom,u.email FROM documents d JOIN users u ON u.id=d.auteur_id WHERE d.id=?').get(id);

/* ------------------------- Authentification ------------------------ */
app.post('/api/auth/register', (req, res) => {
  const { nom, email, password, organisation } = req.body || {};
  if (!nom || !email || !password) return res.status(400).json({ error: 'Nom, e-mail et mot de passe requis.' });
  if (String(password).length < 6) return res.status(400).json({ error: 'Mot de passe trop court (6 caractères min.).' });
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
  if (exists) return res.status(409).json({ error: 'Un compte existe déjà avec cet e-mail.' });
  db.prepare(`INSERT INTO users (nom,email,password_hash,role,statut,organisation,created_at)
              VALUES (?,?,?,?,?,?,?)`)
    .run(nom.trim(), email.toLowerCase().trim(), bcrypt.hashSync(password, 10),
         'contributeur', 'en_attente', (organisation || '').trim(), now());
  res.status(201).json({ message: 'Compte créé. Il doit être validé par l’administrateur avant la première connexion.' });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get((email || '').toLowerCase().trim());
  if (!u || !bcrypt.compareSync(password || '', u.password_hash))
    return res.status(401).json({ error: 'Identifiants invalides.' });
  if (u.statut === 'en_attente') return res.status(403).json({ error: 'Compte en attente de validation par l’administrateur.' });
  if (u.statut === 'suspendu')   return res.status(403).json({ error: 'Compte suspendu.' });
  if (u.statut === 'rejete')     return res.status(403).json({ error: 'Demande de compte rejetée.' });
  req.session.uid = u.id;
  res.json({ user: pubUser(u) });
});

app.post('/api/auth/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get('/api/auth/me', (req, res) => res.json({ user: pubUser(currentUser(req)) }));

/* --------------------- Gestion des comptes (admin) ----------------- */
app.get('/api/users', requireAuth, requireRole('admin'), (req, res) => {
  const { statut } = req.query;
  const rows = statut
    ? db.prepare('SELECT id,nom,email,role,statut,organisation,created_at FROM users WHERE statut=? ORDER BY created_at DESC').all(statut)
    : db.prepare('SELECT id,nom,email,role,statut,organisation,created_at FROM users ORDER BY created_at DESC').all();
  res.json({ users: rows });
});

app.post('/api/users/:id/approve', requireAuth, requireRole('admin'), (req, res) => {
  const role = ROLES.includes(req.body?.role) ? req.body.role : 'contributeur';
  const info = db.prepare("UPDATE users SET statut='actif', role=? WHERE id=?").run(role, req.params.id);
  if (!info.changes) return res.status(404).json({ error: 'Utilisateur introuvable.' });
  const u = db.prepare('SELECT nom,email FROM users WHERE id=?').get(req.params.id);
  if (u) mailer.accountApproved(u, role);           // notification e-mail
  res.json({ ok: true, mail: mailer.configured() });
});
app.post('/api/users/:id/reject', requireAuth, requireRole('admin'), (req, res) => {
  db.prepare("UPDATE users SET statut='rejete' WHERE id=?").run(req.params.id);
  const u = db.prepare('SELECT nom,email FROM users WHERE id=?').get(req.params.id);
  if (u) mailer.accountRejected(u);
  res.json({ ok: true });
});
app.post('/api/users/:id/suspend',    requireAuth, requireRole('admin'), (req, res) => { db.prepare("UPDATE users SET statut='suspendu' WHERE id=?").run(req.params.id); res.json({ ok: true }); });
app.post('/api/users/:id/reactivate', requireAuth, requireRole('admin'), (req, res) => { db.prepare("UPDATE users SET statut='actif' WHERE id=?").run(req.params.id); res.json({ ok: true }); });
app.post('/api/users/:id/role', requireAuth, requireRole('admin'), (req, res) => {
  if (!ROLES.includes(req.body?.role)) return res.status(400).json({ error: 'Rôle invalide.' });
  db.prepare('UPDATE users SET role=? WHERE id=?').run(req.body.role, req.params.id);
  res.json({ ok: true });
});

/* ------------------------------ Dossiers --------------------------- */
// Liste des dossiers (public) avec nombre d'actes publiés
app.get('/api/dossiers', (req, res) => {
  const rows = db.prepare(`
    SELECT f.*, u.nom AS auteur_nom,
      (SELECT COUNT(*) FROM documents d WHERE d.dossier_id=f.id AND d.statut='publie') AS publies,
      (SELECT COUNT(*) FROM documents d WHERE d.dossier_id=f.id) AS total
    FROM dossiers f LEFT JOIN users u ON u.id=f.created_by
    ORDER BY f.created_at DESC`).all();
  res.json({ dossiers: rows });
});

// Détail d'un dossier + ses documents (publiés pour tous ; tous pour comité/admin/auteur du dossier)
app.get('/api/dossiers/:id', (req, res) => {
  const f = db.prepare('SELECT f.*, u.nom AS auteur_nom FROM dossiers f LEFT JOIN users u ON u.id=f.created_by WHERE f.id=?').get(req.params.id);
  if (!f) return res.status(404).json({ error: 'Dossier introuvable.' });
  const u = currentUser(req);
  const seeAll = u && (u.role === 'admin' || u.role === 'comite' || u.id === f.created_by);
  const docs = seeAll
    ? db.prepare("SELECT id,categorie,type,ref,titre,org,date_acte,resume,statut,updated_at FROM documents WHERE dossier_id=? ORDER BY updated_at DESC").all(f.id)
    : db.prepare("SELECT id,categorie,type,ref,titre,org,date_acte,resume,statut FROM documents WHERE dossier_id=? AND statut='publie' ORDER BY date_acte DESC").all(f.id);
  res.json({ dossier: f, documents: docs });
});

// Créer un dossier (tout utilisateur actif)
app.post('/api/dossiers', requireAuth, (req, res) => {
  const b = req.body || {};
  if (!b.nom || !b.nom.trim()) return res.status(400).json({ error: 'Le nom du dossier est requis.' });
  const cat = ['textes', 'decisions', 'conventions', 'codes'].includes(b.categorie) ? b.categorie : null;
  const id = db.prepare('INSERT INTO dossiers (nom,description,categorie,created_by,created_at) VALUES (?,?,?,?,?)')
    .run(b.nom.trim(), (b.description || '').trim(), cat, req.user.id, now()).lastInsertRowid;
  res.status(201).json({ id, nom: b.nom.trim() });
});

// Modifier un dossier (auteur ou admin)
app.put('/api/dossiers/:id', requireAuth, (req, res) => {
  const f = db.prepare('SELECT * FROM dossiers WHERE id=?').get(req.params.id);
  if (!f) return res.status(404).json({ error: 'Dossier introuvable.' });
  if (!(req.user.role === 'admin' || req.user.id === f.created_by)) return res.status(403).json({ error: 'Modification non autorisée.' });
  const b = req.body || {};
  db.prepare('UPDATE dossiers SET nom=?, description=?, categorie=? WHERE id=?')
    .run((b.nom ?? f.nom).trim(), (b.description ?? f.description) || '', b.categorie ?? f.categorie, f.id);
  res.json({ ok: true });
});

// Supprimer un dossier (admin, ou auteur si vide). Les actes liés sont détachés (dossier_id = NULL).
app.delete('/api/dossiers/:id', requireAuth, (req, res) => {
  const f = db.prepare('SELECT * FROM dossiers WHERE id=?').get(req.params.id);
  if (!f) return res.status(404).json({ error: 'Dossier introuvable.' });
  const nb = db.prepare('SELECT COUNT(*) c FROM documents WHERE dossier_id=?').get(f.id).c;
  const allowed = req.user.role === 'admin' || (req.user.id === f.created_by && nb === 0);
  if (!allowed) return res.status(403).json({ error: nb ? 'Dossier non vide : réservé à l’administrateur.' : 'Suppression non autorisée.' });
  db.prepare('DELETE FROM dossiers WHERE id=?').run(f.id);
  res.json({ ok: true });
});

/* ----------------------------- Documents --------------------------- */
// Catalogue public : uniquement les documents publiés
app.get('/api/documents', (req, res) => {
  const { categorie, q, dossier } = req.query;
  let sql = `SELECT d.id,d.categorie,d.type,d.ref,d.titre,d.org,d.date_acte,d.resume,d.mots_cles,d.statut,d.certifie_le,d.dossier_id,f.nom AS dossier_nom
             FROM documents d LEFT JOIN dossiers f ON f.id=d.dossier_id WHERE d.statut='publie'`;
  const args = [];
  if (categorie) { sql += ' AND d.categorie=?'; args.push(categorie); }
  if (dossier)   { sql += ' AND d.dossier_id=?'; args.push(dossier); }
  if (q) { sql += ' AND (d.titre LIKE ? OR d.ref LIKE ? OR d.resume LIKE ? OR d.mots_cles LIKE ?)'; const k = `%${q}%`; args.push(k, k, k, k); }
  sql += ' ORDER BY d.date_acte DESC';
  res.json({ documents: db.prepare(sql).all(...args) });
});

// Mes soumissions (contributeur)
app.get('/api/documents/mine', requireAuth, (req, res) => {
  res.json({ documents: db.prepare(`
    SELECT d.*, f.nom AS dossier_nom FROM documents d LEFT JOIN dossiers f ON f.id=d.dossier_id
    WHERE d.auteur_id=? ORDER BY d.updated_at DESC`).all(req.user.id) });
});

// File de revue (comité / admin)
app.get('/api/documents/queue', requireAuth, requireRole('comite', 'admin'), (req, res) => {
  res.json({ documents: db.prepare(`
    SELECT d.*, a.nom AS auteur_nom, f.nom AS dossier_nom
    FROM documents d LEFT JOIN users a ON a.id=d.auteur_id LEFT JOIN dossiers f ON f.id=d.dossier_id
    WHERE d.statut IN ('soumis','en_revue','complement','approuve')
    ORDER BY d.updated_at ASC`).all() });
});

// Détail d'un document (+ fil de revue), selon les droits
app.get('/api/documents/:id', (req, res) => {
  const d = docWithDetails(req.params.id);
  if (!d) return res.status(404).json({ error: 'Document introuvable.' });
  if (d.statut === 'publie') return res.json({ document: d });
  const u = currentUser(req);
  const allowed = u && (u.role === 'admin' || u.role === 'comite' || u.id === d.auteur_id);
  if (!allowed) return res.status(403).json({ error: 'Document non public.' });
  res.json({ document: d });
});

// Export PDF (actes certifiés / publiés)
app.get('/api/documents/:id/pdf', (req, res) => {
  const d = docWithDetails(req.params.id);
  if (!d) return res.status(404).json({ error: 'Document introuvable.' });
  const u = currentUser(req);
  const isCertified = d.statut === 'publie' || !!d.certifie_le;
  const isInternal = u && (u.role === 'admin' || u.role === 'comite' || u.id === d.auteur_id);
  const accessOk = d.statut === 'publie' || isInternal;
  if (!isCertified) return res.status(409).json({ error: 'Seuls les actes certifiés peuvent être exportés en PDF.' });
  if (!accessOk) return res.status(403).json({ error: 'Accès refusé.' });
  // Frais de copie certifiée (les usagers internes en sont exonérés)
  const fee = pay.pdfFee();
  if (pay.enabled() && fee > 0 && !isInternal) {
    const ref = req.query.paiement;
    const p = ref ? db.prepare('SELECT * FROM paiements WHERE reference=?').get(ref) : null;
    const paid = p && p.statut === 'reussi' && String(p.document_id) === String(d.id) && p.montant >= fee;
    if (!paid) return res.status(402).json({ error: 'Paiement requis pour la copie certifiée.', montant: fee, devise: pay.currency(), document_id: Number(d.id) });
  }
  buildActePdf(d, res);
});

// Soumettre un document (contributeur, comité ou admin)
app.post('/api/documents', requireAuth, (req, res) => {
  const b = req.body || {};
  if (!b.titre || !b.categorie) return res.status(400).json({ error: 'Titre et catégorie requis.' });
  const dossierId = b.dossier_id ? Number(b.dossier_id) : null;
  const id = db.prepare(`INSERT INTO documents
      (categorie,type,ref,titre,org,date_acte,resume,contenu,mots_cles,dossier_id,statut,auteur_id,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?, 'soumis', ?, ?, ?)`)
    .run(b.categorie, b.type||'', b.ref||'', b.titre.trim(), b.org||'', b.date_acte||'',
         b.resume||'', b.contenu||'', b.mots_cles||'', dossierId, req.user.id, now(), now()).lastInsertRowid;
  logReview(id, req.user.id, 'soumission', b.note || 'Soumission pour revue et certification.');
  res.status(201).json({ id });
});

// Modifier (auteur tant que le doc est modifiable, ou admin)
app.put('/api/documents/:id', requireAuth, (req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Document introuvable.' });
  const editableByAuthor = d.auteur_id === req.user.id && ['soumis', 'complement'].includes(d.statut);
  if (!(editableByAuthor || req.user.role === 'admin')) return res.status(403).json({ error: 'Modification non autorisée à ce stade.' });
  const b = req.body || {};
  const dossierId = ('dossier_id' in b) ? (b.dossier_id ? Number(b.dossier_id) : null) : d.dossier_id;
  db.prepare(`UPDATE documents SET categorie=?,type=?,ref=?,titre=?,org=?,date_acte=?,resume=?,contenu=?,mots_cles=?,dossier_id=?,updated_at=? WHERE id=?`)
    .run(b.categorie ?? d.categorie, b.type ?? d.type, b.ref ?? d.ref, (b.titre ?? d.titre).trim(),
         b.org ?? d.org, b.date_acte ?? d.date_acte, b.resume ?? d.resume, b.contenu ?? d.contenu,
         b.mots_cles ?? d.mots_cles, dossierId, now(), d.id);
  res.json({ ok: true });
});

// Le comité prend le dossier en revue
app.post('/api/documents/:id/claim', requireAuth, requireRole('comite', 'admin'), (req, res) => {
  db.prepare("UPDATE documents SET statut='en_revue', updated_at=? WHERE id=? AND statut='soumis'").run(now(), req.params.id);
  res.json({ ok: true });
});

// Demander un complément d'information (comité) → renvoie à l'auteur + e-mail
app.post('/api/documents/:id/request-info', requireAuth, requireRole('comite', 'admin'), (req, res) => {
  const msg = (req.body?.message || '').trim();
  if (!msg) return res.status(400).json({ error: 'Précisez l’information demandée.' });
  const doc = db.prepare('SELECT id,titre,ref FROM documents WHERE id=?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document introuvable.' });
  db.prepare("UPDATE documents SET statut='complement', updated_at=? WHERE id=?").run(now(), req.params.id);
  logReview(req.params.id, req.user.id, 'demande_info', msg);
  const author = authorOf(req.params.id);
  if (author) mailer.infoRequested(author, doc, msg);   // notification e-mail
  res.json({ ok: true, mail: mailer.configured() });
});

// L'auteur répond / fournit le complément → repasse en file de revue
app.post('/api/documents/:id/respond', requireAuth, (req, res) => {
  const d = db.prepare('SELECT * FROM documents WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Document introuvable.' });
  if (d.auteur_id !== req.user.id) return res.status(403).json({ error: 'Réservé à l’auteur.' });
  const msg = (req.body?.message || '').trim();
  if (!msg) return res.status(400).json({ error: 'Saisissez votre réponse.' });
  db.prepare("UPDATE documents SET statut='soumis', updated_at=? WHERE id=?").run(now(), d.id);
  logReview(d.id, req.user.id, 'reponse', msg);
  res.json({ ok: true });
});

// Approuver / certifier (comité) — publication immédiate optionnelle + e-mail
app.post('/api/documents/:id/approve', requireAuth, requireRole('comite', 'admin'), (req, res) => {
  const note = (req.body?.note || 'Authenticité et conformité vérifiées par le comité de publication.').trim();
  db.prepare("UPDATE documents SET statut='approuve', certifie_par=?, certifie_le=?, certification_note=?, updated_at=? WHERE id=?")
    .run(req.user.id, now(), note, now(), req.params.id);
  logReview(req.params.id, req.user.id, 'approbation', note);
  if (req.body?.publier) {
    db.prepare("UPDATE documents SET statut='publie', updated_at=? WHERE id=?").run(now(), req.params.id);
    logReview(req.params.id, req.user.id, 'publication', 'Publié à l’archive après approbation.');
    const doc = db.prepare('SELECT id,titre FROM documents WHERE id=?').get(req.params.id);
    const author = authorOf(req.params.id);
    if (author && doc) mailer.documentPublished(author, doc);
  }
  res.json({ ok: true });
});

// Publier un document approuvé (comité / admin) + e-mail
app.post('/api/documents/:id/publish', requireAuth, requireRole('comite', 'admin'), (req, res) => {
  const d = db.prepare('SELECT id,statut,titre FROM documents WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Document introuvable.' });
  if (d.statut !== 'approuve') return res.status(409).json({ error: 'Le document doit être approuvé avant publication.' });
  db.prepare("UPDATE documents SET statut='publie', updated_at=? WHERE id=?").run(now(), req.params.id);
  logReview(req.params.id, req.user.id, 'publication', 'Publié à l’archive.');
  const author = authorOf(req.params.id);
  if (author) mailer.documentPublished(author, d);
  res.json({ ok: true });
});

// Rejeter (comité) + e-mail
app.post('/api/documents/:id/reject', requireAuth, requireRole('comite', 'admin'), (req, res) => {
  const msg = (req.body?.message || '').trim();
  if (!msg) return res.status(400).json({ error: 'Motivez le rejet.' });
  const doc = db.prepare('SELECT id,titre FROM documents WHERE id=?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document introuvable.' });
  db.prepare("UPDATE documents SET statut='rejete', updated_at=? WHERE id=?").run(now(), req.params.id);
  logReview(req.params.id, req.user.id, 'rejet', msg);
  const author = authorOf(req.params.id);
  if (author) mailer.documentRejected(author, doc, msg);
  res.json({ ok: true });
});

// Commenter (auteur ou comité/admin)
app.post('/api/documents/:id/comment', requireAuth, (req, res) => {
  const d = db.prepare('SELECT auteur_id FROM documents WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Document introuvable.' });
  const ok = req.user.role === 'admin' || req.user.role === 'comite' || req.user.id === d.auteur_id;
  if (!ok) return res.status(403).json({ error: 'Accès refusé.' });
  const msg = (req.body?.message || '').trim();
  if (!msg) return res.status(400).json({ error: 'Message vide.' });
  logReview(req.params.id, req.user.id, 'commentaire', msg);
  res.json({ ok: true });
});

// Supprimer (admin)
app.delete('/api/documents/:id', requireAuth, requireRole('admin'), (req, res) => {
  db.prepare('DELETE FROM documents WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

/* ------------------------------ Paiements -------------------------- */
app.get('/api/paiements/operateurs', (req, res) => {
  res.json({ enabled: pay.enabled(), currency: pay.currency(), pdfFee: pay.pdfFee(), simulated: pay.simulated, operateurs: pay.listOperators() });
});

// Registre des paiements (admin) — placé avant /:ref pour éviter la capture
app.get('/api/paiements', requireAuth, requireRole('admin'), (req, res) => {
  res.json({ paiements: db.prepare('SELECT * FROM paiements ORDER BY created_at DESC').all() });
});

// Initier un paiement (public : un usager peut régler une copie sans compte)
app.post('/api/paiements', async (req, res) => {
  try {
    if (!pay.enabled()) return res.status(409).json({ error: 'Les paiements sont désactivés.' });
    const b = req.body || {};
    if (!pay.isOperator(b.operateur)) return res.status(400).json({ error: 'Opérateur non pris en charge.' });
    if (!pay.validateNumero(b.numero)) return res.status(400).json({ error: 'Numéro de téléphone invalide.' });

    let montant = Number(b.montant || 0);
    let objet = (b.objet || 'Paiement').toString().slice(0, 160);
    let documentId = b.document_id ? Number(b.document_id) : null;
    if (documentId) {
      const doc = db.prepare("SELECT id,titre,ref,statut,certifie_le FROM documents WHERE id=?").get(documentId);
      if (!doc) return res.status(404).json({ error: 'Document introuvable.' });
      if (!(doc.statut === 'publie' || doc.certifie_le)) return res.status(409).json({ error: 'Document non certifié.' });
      montant = pay.pdfFee();
      objet = 'Copie PDF certifiée — ' + (doc.ref || doc.titre);
    }
    if (!(montant > 0)) return res.status(400).json({ error: 'Montant invalide.' });

    const init = await pay.initiate(b.operateur, { montant, objet });
    const reference = pay.genRef();
    const u = currentUser(req);
    db.prepare(`INSERT INTO paiements
        (reference,operateur,numero_masque,montant,devise,objet,document_id,user_id,statut,operateur_ref,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(reference, b.operateur, pay.maskNumero(b.numero), montant, pay.currency(), objet,
           documentId, u ? u.id : null, 'en_attente', init.operateurRef, now(), now());
    res.status(201).json({ reference, statut: 'en_attente', montant, devise: pay.currency(), instruction: init.instruction });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Statut d'un paiement (la référence sert de jeton d'accès)
app.get('/api/paiements/:ref', (req, res) => {
  const p = db.prepare('SELECT reference,operateur,numero_masque,montant,devise,objet,document_id,statut,created_at FROM paiements WHERE reference=?').get(req.params.ref);
  if (!p) return res.status(404).json({ error: 'Paiement introuvable.' });
  res.json({ paiement: p });
});

// Confirmer un paiement — ⚠️ DÉMONSTRATION. En production : webhook signé de l'opérateur.
app.post('/api/paiements/:ref/confirmer', async (req, res) => {
  const p = db.prepare('SELECT * FROM paiements WHERE reference=?').get(req.params.ref);
  if (!p) return res.status(404).json({ error: 'Paiement introuvable.' });
  if (p.statut === 'reussi') return res.json({ statut: 'reussi' });
  const statut = await pay.verify(p.operateur, p.operateur_ref);
  db.prepare('UPDATE paiements SET statut=?, updated_at=? WHERE id=?').run(statut, now(), p.id);
  res.json({ statut });
});

// Webhook opérateur / agrégateur (production) — à sécuriser par vérification de signature.
app.post('/api/paiements/webhook', (req, res) => {
  // TODO PRODUCTION : vérifier la signature, retrouver le paiement via operateur_ref, mettre à jour le statut.
  res.json({ ok: true });
});

// Reçu PDF
app.get('/api/paiements/:ref/recu', (req, res) => {
  const p = db.prepare('SELECT * FROM paiements WHERE reference=?').get(req.params.ref);
  if (!p) return res.status(404).json({ error: 'Paiement introuvable.' });
  if (p.statut !== 'reussi') return res.status(409).json({ error: 'Aucun reçu : paiement non confirmé.' });
  buildRecuPdf(p, res);
});

/* --------------------------- Divers -------------------------------- */
app.get('/api/health', (req, res) => res.json({ ok: true, app: 'Archive Numérique RCA', mail: mailer.configured(), paiements: pay.enabled() }));

/* --------------------------- Frontend ------------------------------ */
app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
  console.log(`Archive Numérique RCA en écoute sur http://localhost:${PORT}`);
  console.log(mailer.configured()
    ? 'Notifications e-mail : SMTP configuré.'
    : 'Notifications e-mail : mode journal (console) — configurez SMTP_* dans .env pour un envoi réel.');
});
