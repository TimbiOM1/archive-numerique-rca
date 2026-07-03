# Archive Numérique RCA — Version développeur

Backend **Node.js / Express / SQLite** pour l'archivage et la publication d'actes officiels (République Centrafricaine), avec :

- **Comptes utilisateurs** — inscription, connexion par session, mots de passe hachés (bcrypt) ;
- **Validation des comptes par l'administrateur** — un compte créé est « en attente » jusqu'à activation, avec **notification e-mail** au moment de la validation ;
- **Dossiers d'archives** — tout utilisateur actif (ou l'administrateur) peut **créer un dossier** pour regrouper archives et publications ; un acte peut être rattaché à un dossier (existant ou créé à la volée) ;
- **Circuit d'approbation du comité de publication** — tout acte soumis est revu, peut faire l'objet d'une **demande de complément d'information** (avec e-mail à l'auteur), puis est **certifié** (authenticité / conformité) et **publié** — ou rejeté ;
- **Export PDF** des actes **certifiés / publiés** ;
- **Paiement mobile money** (Orange Money, Telecel Money, Moov Money, Wave, Express Union…) pour la délivrance des copies certifiées, avec reçu PDF et registre des transactions ;
- **Catalogue public** — seuls les actes publiés sont visibles sans authentification.

---

## 1. Prérequis

- **Node.js ≥ 18** (testé 18/20/22).
- Outils de compilation pour `better-sqlite3` (présents par défaut sur la plupart des systèmes ; sous Windows : « Desktop development with C++ »).

## 2. Installation

```bash
cd archive-numerique-rca
npm install
cp .env.example .env        # puis modifiez SESSION_SECRET (et le SMTP si souhaité)
npm start
```

Le serveur démarre sur **http://localhost:3000**. La base `archive-rca.db` et les comptes de démonstration sont créés au premier lancement.

> Réamorcer manuellement : supprimez `archive-rca.db*` puis `npm run seed`.

## 3. Comptes de démonstration

| Rôle | E-mail | Mot de passe |
|------|--------|--------------|
| Administrateur | `admin@archive.cf` | `admin123` |
| Comité de publication | `comite@archive.cf` | `comite123` |
| Contributeur | `agent@archive.cf` | `agent123` |
| En attente de validation | `demande@archive.cf` | `demande123` |

> **Changez ces mots de passe avant toute mise en production.**

## 4. Notifications e-mail

Les e-mails sont envoyés via **nodemailer**. Renseignez les variables `SMTP_*` dans `.env` :

```
SMTP_HOST=smtp.votre-fournisseur.com
SMTP_PORT=587
SMTP_SECURE=false          # true pour le port 465
SMTP_USER=identifiant
SMTP_PASS=motdepasse
SMTP_FROM=Archive Numérique RCA <no-reply@votre-domaine.cf>
APP_URL=https://votre-domaine.cf
```

- Si **`SMTP_HOST` est vide**, l'envoi est désactivé et chaque message est **journalisé dans la console** (mode démonstration) — l'application fonctionne sans serveur de mail.
- E-mails automatiques : **compte validé**, **compte refusé**, **complément d'information demandé**, **acte publié**, **acte rejeté**.
- Pour Gmail, utilisez un « mot de passe d'application » (l'authentification classique est bloquée).

## 5. Export PDF

Un acte **certifié ou publié** peut être exporté en PDF (généré avec **pdfkit**) :

```
GET /api/documents/:id/pdf
```

Dans l'interface, le bouton **« Exporter en PDF »** apparaît dans la fiche d'un acte certifié. Le PDF reprend l'en-tête « Archive Numérique RCA », les métadonnées, le dossier, le texte intégral et le bloc de certification.

## 6. Paiement mobile money (copies certifiées)

L'export d'une **copie PDF certifiée** peut être facturé et réglé par mobile money (**Orange Money, Telecel Money, Moov Money, Wave, Express Union**, MTN MoMo…). Configuration dans `.env` :

```
PAYMENTS_ENABLED=true       # false pour rendre l'export gratuit
PAYMENTS_CURRENCY=XAF
PDF_FEE_XAF=1000            # frais d'une copie certifiée (0 = gratuit)
# PAYMENTS_OPERATORS=orange_money,telecel_money,moov_money,wave,express_union
```

Fonctionnement : au clic sur « Exporter en PDF », l'usager choisit un opérateur, saisit son numéro, paie, puis reçoit sa copie et un **reçu PDF**. Les usagers internes (admin, comité, auteur de l'acte) sont exonérés. L'administrateur consulte toutes les transactions dans **Paiements**.

> ⚠️ **La confirmation est simulée** dans cette version (endpoint `/api/paiements/:ref/confirmer`). Pour encaisser réellement :
> - branchez, dans `payments.js`, l'API de chaque opérateur ou d'un **agrégateur** (CinetPay, Paydunya, etc.) ;
> - confirmez les paiements **uniquement via un webhook signé** (`POST /api/paiements/webhook`), jamais depuis le client ;
> - prévoyez un **contrat marchand** et la conformité **BEAC / COBAC** (monnaie électronique).

Routes : `GET /api/paiements/operateurs`, `POST /api/paiements`, `GET /api/paiements/:ref`, `POST /api/paiements/:ref/confirmer`, `GET /api/paiements/:ref/recu`, `GET /api/paiements` (admin), `POST /api/paiements/webhook`.

## 7. Dossiers d'archives

| Méthode | Route | Accès | Rôle |
|--------|-------|-------|------|
| GET | `/api/dossiers` | public | liste + nb d'actes publiés |
| GET | `/api/dossiers/:id` | public / élargi | détail + documents |
| POST | `/api/dossiers` | connecté | créer un dossier |
| PUT | `/api/dossiers/:id` | auteur ou admin | modifier |
| DELETE | `/api/dossiers/:id` | admin (ou auteur si vide) | supprimer (actes détachés) |

Depuis le formulaire de soumission, on choisit un dossier existant ou on en crée un à la volée (option « ➕ Créer un nouveau dossier… »).

## 8. Circuit de publication

```
soumis → (complement ⇄ réponse de l'auteur) → approuvé/certifié → publié
                                            ↘ rejeté
```

- **Contributeur** : soumet, répond aux demandes du comité, modifie tant que l'acte n'est pas publié.
- **Comité / Admin** : demande un complément, certifie l'authenticité, publie ou rejette.
- **Admin** : valide les comptes, attribue les rôles, supprime.
- Chaque étape est horodatée dans le **journal de revue** (table `reviews`).

## 9. Principales routes de l'API

Authentification : `POST /api/auth/register|login|logout`, `GET /api/auth/me`.
Comptes (admin) : `GET /api/users`, `POST /api/users/:id/approve|reject|suspend|reactivate|role`.
Documents : `GET /api/documents` (catalogue), `/mine`, `/queue`, `/:id`, `/:id/pdf` ; `POST /api/documents`, `PUT /api/documents/:id` ; `POST /api/documents/:id/request-info|respond|approve|publish|reject|comment` ; `DELETE /api/documents/:id`.
Dossiers : voir §6. Santé : `GET /api/health`.

## 10. Structure

```
archive-numerique-rca/
├── server.js          API Express + service du frontend
├── db.js              schéma SQLite + amorçage
├── mailer.js          notifications e-mail (nodemailer + repli console)
├── pdf.js             génération PDF actes & reçus (pdfkit)
├── payments.js        paiement mobile money (adaptateurs opérateurs)
├── package.json
├── .env.example
└── public/
    ├── index.html
    ├── styles.css
    └── app.js
```

## 11. Sécurité — mise en production

- Modifiez `SESSION_SECRET` et servez derrière **HTTPS** (ajoutez `cookie.secure = true`).
- Changez tous les mots de passe de démonstration.
- Sauvegardez régulièrement `archive-rca.db`.
- Ce socle couvre l'essentiel ; pour un usage réel, prévoyez la limitation de débit, la journalisation d'audit et une revue de sécurité.
