/**
 * db.js — Base de données SQLite (better-sqlite3)
 * Archive Numérique RCA
 * Schéma : utilisateurs, dossiers, documents, journal de revue (reviews).
 * Lancer `node db.js --seed` pour (ré)amorcer les données de démonstration.
 */
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const db = new Database(path.join(__dirname, 'archive-rca.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nom           TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT 'contributeur',  -- admin | comite | contributeur
  statut        TEXT    NOT NULL DEFAULT 'en_attente',    -- en_attente | actif | suspendu | rejete
  organisation  TEXT,
  created_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS dossiers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nom         TEXT    NOT NULL,
  description TEXT,
  categorie   TEXT,                                  -- textes | decisions | conventions | codes | (vide = mixte)
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  categorie          TEXT    NOT NULL,                    -- textes | decisions | conventions | codes
  type               TEXT,
  ref                TEXT,
  titre              TEXT    NOT NULL,
  org                TEXT,                                -- source / juridiction
  date_acte          TEXT,
  resume             TEXT,
  contenu            TEXT,
  mots_cles          TEXT,
  dossier_id         INTEGER REFERENCES dossiers(id) ON DELETE SET NULL,
  statut             TEXT    NOT NULL DEFAULT 'soumis',   -- soumis | en_revue | complement | approuve | publie | rejete
  auteur_id          INTEGER REFERENCES users(id),
  certifie_par       INTEGER REFERENCES users(id),
  certifie_le        TEXT,
  certification_note TEXT,
  created_at         TEXT    NOT NULL,
  updated_at         TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS reviews (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id     INTEGER REFERENCES users(id),
  action      TEXT    NOT NULL,  -- soumission | commentaire | demande_info | reponse | approbation | publication | rejet
  message     TEXT,
  created_at  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS paiements (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  reference     TEXT    NOT NULL UNIQUE,               -- réf interne (ARC-...)
  operateur     TEXT    NOT NULL,                       -- orange_money | telecel_money | moov_money | wave | express_union | mtn_momo
  numero_masque TEXT,                                   -- numéro payeur partiellement masqué
  montant       INTEGER NOT NULL,                       -- en unité entière (XAF)
  devise        TEXT    NOT NULL DEFAULT 'XAF',
  objet         TEXT,
  document_id   INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  user_id       INTEGER REFERENCES users(id),
  statut        TEXT    NOT NULL DEFAULT 'en_attente',  -- en_attente | reussi | echoue | annule
  operateur_ref TEXT,                                   -- réf renvoyée par l'opérateur / agrégateur
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_doc_statut  ON documents(statut);
CREATE INDEX IF NOT EXISTS idx_doc_auteur  ON documents(auteur_id);
CREATE INDEX IF NOT EXISTS idx_doc_dossier ON documents(dossier_id);
CREATE INDEX IF NOT EXISTS idx_rev_doc     ON reviews(document_id);
CREATE INDEX IF NOT EXISTS idx_pay_doc     ON paiements(document_id);
CREATE INDEX IF NOT EXISTS idx_pay_ref     ON paiements(reference);
`);

const now = () => new Date().toISOString();

function seed() {
  const count = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (count > 0) { console.log('Base déjà amorcée — aucune action.'); return; }

  const insUser = db.prepare(
    `INSERT INTO users (nom,email,password_hash,role,statut,organisation,created_at)
     VALUES (@nom,@email,@hash,@role,@statut,@org,@created)`
  );
  const mkUser = (nom, email, pwd, role, statut, org) => insUser.run({
    nom, email, hash: bcrypt.hashSync(pwd, 10), role, statut, org, created: now()
  }).lastInsertRowid;

  const adminId  = mkUser('Administrateur',       'admin@archive.cf',  'admin123',  'admin',        'actif', "Archive Numérique RCA");
  const comiteId = mkUser('Membre du comité',     'comite@archive.cf', 'comite123', 'comite',       'actif', 'Comité de publication');
  const agentId  = mkUser('Agent contributeur',   'agent@archive.cf',  'agent123',  'contributeur', 'actif', 'Service producteur');
  mkUser('Nouveau demandeur', 'demande@archive.cf', 'demande123', 'contributeur', 'en_attente', 'Service externe');

  const insDossier = db.prepare(
    `INSERT INTO dossiers (nom,description,categorie,created_by,created_at) VALUES (?,?,?,?,?)`
  );
  const dMarches = insDossier.run('Marchés publics & commande publique', "Textes et chartes encadrant la commande publique.", 'textes', adminId, now()).lastInsertRowid;
  const dAgri    = insDossier.run('Agriculture & intrants',              "Actes relatifs aux semences, intrants et développement rural.", 'textes', agentId, now()).lastInsertRowid;
  const dJuris   = insDossier.run('Jurisprudence commerciale',           "Décisions des juridictions en matière commerciale.", 'decisions', comiteId, now()).lastInsertRowid;

  const insDoc = db.prepare(
    `INSERT INTO documents
     (categorie,type,ref,titre,org,date_acte,resume,contenu,mots_cles,dossier_id,statut,auteur_id,certifie_par,certifie_le,certification_note,created_at,updated_at)
     VALUES (@categorie,@type,@ref,@titre,@org,@date_acte,@resume,@contenu,@mots_cles,@dossier_id,@statut,@auteur_id,@certifie_par,@certifie_le,@certification_note,@created_at,@updated_at)`
  );
  const insRev = db.prepare(
    `INSERT INTO reviews (document_id,user_id,action,message,created_at) VALUES (?,?,?,?,?)`
  );

  const published = [
    { categorie:'textes', type:'Loi', ref:'N° 23.014', titre:"Loi portant Code des marchés publics et des délégations de service public", org:'Assemblée Nationale', date_acte:'2023-11-27', dossier_id:dMarches,
      resume:"Détermine les principes, seuils et procédures de passation des marchés publics.", contenu:"Titre I — Dispositions générales.\nArticle 1er — La présente loi fixe les règles de passation, d'exécution et de contrôle des marchés publics.\n[Texte d'exemple.]", mots_cles:'marchés publics, transparence, seuils' },
    { categorie:'codes', type:'Charte', ref:'CH-MP/2025', titre:"Charte de déontologie de la commande publique", org:'ARMP', date_acte:'2025-05-19', dossier_id:dMarches,
      resume:"Règles de comportement des acteurs de la commande publique.", contenu:"Article 1 — Égalité de traitement des soumissionnaires.\nArticle 2 — Interdiction de toute pratique de corruption.\n[Texte d'exemple.]", mots_cles:'éthique, commande publique' },
    { categorie:'textes', type:'Arrêté', ref:'N° 0123/MAEDR', titre:"Arrêté relatif aux normes de qualité des semences certifiées", org:"Ministère de l'Agriculture", date_acte:'2026-02-10', dossier_id:dAgri,
      resume:"Définit les seuils de germination, le conditionnement et l'étiquetage des semences.", contenu:"Article 1er — Normes de qualité applicables aux semences certifiées.\n[Texte d'exemple.]", mots_cles:'semences, normes, intrants' },
    { categorie:'decisions', type:'Arrêt', ref:'N° 087/2025', titre:"Arrêt confirmant la décision de première instance en matière commerciale", org:"Cour d'Appel de Bangui", date_acte:'2025-12-12', dossier_id:dJuris,
      resume:"Confirme le jugement entrepris et rejette l'appel.", contenu:"La Cour confirme en toutes ses dispositions le jugement rendu en première instance.\n[Décision d'exemple.]", mots_cles:'appel, commercial' },
  ];
  for (const d of published) {
    const id = insDoc.run({
      ...d, statut:'publie', auteur_id:agentId, certifie_par:comiteId, certifie_le:now(),
      certification_note:"Authenticité et conformité vérifiées par le comité de publication.",
      created_at:now(), updated_at:now()
    }).lastInsertRowid;
    insRev.run(id, agentId,  'soumission',   "Soumission initiale pour revue.", now());
    insRev.run(id, comiteId, 'approbation',  "Document certifié conforme.", now());
    insRev.run(id, comiteId, 'publication',  "Publié à l'archive numérique.", now());
  }

  // Un document soumis, en attente de revue par le comité
  const subId = insDoc.run({
    categorie:'textes', type:'Décret', ref:'N° 25.142',
    titre:"Décret portant organisation du Ministère de l'Agriculture", org:'Présidence de la République', date_acte:'2025-09-18',
    resume:"Fixe l'organisation et les attributions du Ministère.", contenu:"Article 1er — Organisation et attributions du Ministère.\n[Texte d'exemple à vérifier.]",
    mots_cles:'organisation, agriculture', dossier_id:dAgri, statut:'soumis', auteur_id:agentId,
    certifie_par:null, certifie_le:null, certification_note:null, created_at:now(), updated_at:now()
  }).lastInsertRowid;
  insRev.run(subId, agentId, 'soumission', "Soumission pour revue et certification.", now());

  // Paiement de démonstration (copie PDF certifiée) — pour peupler le registre
  const firstPub = db.prepare("SELECT id FROM documents WHERE statut='publie' ORDER BY id LIMIT 1").get();
  if (firstPub) {
    db.prepare(`INSERT INTO paiements
      (reference,operateur,numero_masque,montant,devise,objet,document_id,user_id,statut,operateur_ref,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run('ARC-DEMO-0001', 'orange_money', '+236 7X XX XX 12', 1000, 'XAF',
           'Copie PDF certifiée (démonstration)', firstPub.id, agentId, 'reussi', 'OM-SIMULE-0001', now(), now());
  }

  console.log('✔ Amorçage terminé — Archive Numérique RCA. Comptes de démonstration :');
  console.log('  admin@archive.cf  / admin123   (administrateur)');
  console.log('  comite@archive.cf / comite123  (comité de publication)');
  console.log('  agent@archive.cf  / agent123   (contributeur)');
  console.log('  demande@archive.cf/ demande123 (en attente de validation)');
}

module.exports = { db, seed, now };

if (require.main === module && process.argv.includes('--seed')) seed();
