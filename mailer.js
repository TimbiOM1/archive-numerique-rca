/**
 * mailer.js — Notifications e-mail (Archive Numérique RCA)
 *
 * Utilise nodemailer si SMTP est configuré (variables SMTP_* dans .env).
 * À défaut de configuration SMTP, les messages sont journalisés dans la console
 * (mode « démonstration »), de sorte que l'application fonctionne sans serveur de mail.
 */
let nodemailer = null;
try { nodemailer = require('nodemailer'); } catch (e) { /* dépendance absente : mode journal */ }

const FROM   = process.env.SMTP_FROM || 'Archive Numérique RCA <no-reply@archive-rca.cf>';
const APPURL = process.env.APP_URL   || 'http://localhost:' + (process.env.PORT || 3000);

let transporter = null;
if (nodemailer && process.env.SMTP_HOST) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
    auth: (process.env.SMTP_USER || process.env.SMTP_PASS)
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });
}

function configured() { return !!transporter; }

async function send(to, subject, text) {
  if (!to) return { skipped: true };
  if (!transporter) {
    console.log('\n──────── E-MAIL (SMTP non configuré — non envoyé) ────────');
    console.log('À        :', to);
    console.log('Objet    :', subject);
    console.log(text);
    console.log('──────────────────────────────────────────────────────────\n');
    return { skipped: true };
  }
  try {
    const info = await transporter.sendMail({ from: FROM, to, subject, text });
    return { ok: true, id: info.messageId };
  } catch (e) {
    console.error('[mailer] échec envoi :', e.message);
    return { error: e.message };
  }
}

module.exports = {
  configured,
  /** Compte validé par l'administrateur */
  accountApproved(user, role) {
    const roles = { admin: 'Administrateur', comite: 'Comité de publication', contributeur: 'Contributeur' };
    return send(user.email, 'Votre compte a été validé — Archive Numérique RCA',
      `Bonjour ${user.nom},\n\n` +
      `Votre compte sur l'Archive Numérique RCA a été validé par l'administrateur.\n` +
      `Rôle attribué : ${roles[role] || role}.\n\n` +
      `Vous pouvez désormais vous connecter : ${APPURL}\n\n` +
      `— Archive Numérique RCA`);
  },
  /** Compte refusé */
  accountRejected(user) {
    return send(user.email, 'Votre demande de compte — Archive Numérique RCA',
      `Bonjour ${user.nom},\n\nVotre demande de compte n'a pas été retenue. Pour toute question, contactez l'administration.\n\n— Archive Numérique RCA`);
  },
  /** Complément d'information demandé par le comité */
  infoRequested(author, doc, message) {
    return send(author.email, 'Complément d\'information demandé — ' + (doc.titre || 'votre acte'),
      `Bonjour ${author.nom},\n\n` +
      `Le comité de publication demande un complément d'information concernant votre acte :\n` +
      `« ${doc.titre} » (${doc.ref || 'sans référence'}).\n\n` +
      `Message du comité :\n${message}\n\n` +
      `Connectez-vous pour répondre et renvoyer l'acte en revue : ${APPURL}\n\n` +
      `— Archive Numérique RCA`);
  },
  /** Acte approuvé / publié */
  documentPublished(author, doc) {
    return send(author.email, 'Votre acte a été publié — ' + (doc.titre || ''),
      `Bonjour ${author.nom},\n\nVotre acte « ${doc.titre} » a été certifié et publié dans l'Archive Numérique RCA.\n\n${APPURL}\n\n— Archive Numérique RCA`);
  },
  /** Acte rejeté */
  documentRejected(author, doc, message) {
    return send(author.email, 'Votre acte a été rejeté — ' + (doc.titre || ''),
      `Bonjour ${author.nom},\n\nVotre acte « ${doc.titre} » a été rejeté par le comité.\nMotif : ${message}\n\n— Archive Numérique RCA`);
  },
};
