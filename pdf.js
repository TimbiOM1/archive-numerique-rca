/**
 * pdf.js — Export PDF des actes certifiés (Archive Numérique RCA)
 * Utilise pdfkit (pur JS). Si la dépendance est absente, renvoie une erreur 501.
 */
let PDFDocument = null;
try { PDFDocument = require('pdfkit'); } catch (e) { /* dépendance absente */ }

const INK = '#16352B', BRASS = '#B08B43', MUTED = '#6E7670', LINE = '#E2DCCE';
const CATS = { textes:'Texte réglementaire', decisions:'Décision de justice', conventions:'Convention', codes:'Code de bonne conduite' };
const fmt = iso => { if (!iso) return '—'; const p = String(iso).slice(0,10).split('-'); return p.length===3 ? `${p[2]}/${p[1]}/${p[0]}` : iso; };

function available() { return !!PDFDocument; }

/** Génère le PDF de l'acte et le diffuse dans la réponse HTTP. */
function buildActePdf(doc, res) {
  if (!PDFDocument) {
    return res.status(501).json({ error: "Export PDF indisponible : exécutez « npm install » (dépendance pdfkit manquante)." });
  }
  const pdf = new PDFDocument({ size: 'A4', margins: { top: 64, bottom: 64, left: 64, right: 64 }, info: { Title: doc.titre, Author: 'Archive Numérique RCA' } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="acte-${doc.ref ? String(doc.ref).replace(/[^\w.-]+/g,'_') : doc.id}.pdf"`);
  pdf.pipe(res);

  const left = pdf.page.margins.left;
  const right = pdf.page.width - pdf.page.margins.right;
  const width = right - left;

  // En-tête
  pdf.fillColor(BRASS).fontSize(9).font('Helvetica-Bold')
     .text('ARCHIVE NUMÉRIQUE RCA', left, 48, { characterSpacing: 2 });
  pdf.fillColor(MUTED).font('Helvetica').fontSize(8)
     .text('République Centrafricaine — Archivage et publication des actes officiels', left, 62);
  pdf.moveTo(left, 82).lineTo(right, 82).lineWidth(1.2).strokeColor(BRASS).stroke();

  pdf.moveDown(2);
  // Bandeau type / référence / statut
  const type = doc.type || CATS[doc.categorie] || '';
  pdf.fillColor(INK).font('Helvetica-Bold').fontSize(10)
     .text(`${type}${doc.ref ? '   ·   ' + doc.ref : ''}`, left, 100);
  if (doc.statut === 'publie') {
    pdf.fillColor('#1B5E48').fontSize(9).text('PUBLIÉ', { align: 'right' });
  }

  // Titre
  pdf.moveDown(0.6);
  pdf.fillColor(INK).font('Helvetica-Bold').fontSize(17).text(doc.titre || '', { width });

  // Métadonnées
  pdf.moveDown(0.8);
  const y0 = pdf.y;
  pdf.strokeColor(LINE).lineWidth(0.8).moveTo(left, y0).lineTo(right, y0).stroke();
  pdf.moveDown(0.6);
  const meta = [
    [doc.categorie === 'decisions' ? 'Juridiction' : 'Source / autorité', doc.org || '—'],
    ['Date de l\'acte', fmt(doc.date_acte)],
    ['Catégorie', CATS[doc.categorie] || doc.categorie],
    ['Dossier d\'archive', doc.dossier_nom || '—'],
    ['Auteur de la soumission', doc.auteur_nom || '—'],
  ];
  pdf.fontSize(9.5);
  meta.forEach(([k, v]) => {
    const yl = pdf.y;
    pdf.fillColor(MUTED).font('Helvetica').text(k, left, yl, { width: 165 });
    pdf.fillColor(INK).font('Helvetica-Bold').text(String(v), left + 175, yl, { width: width - 175 });
    pdf.moveDown(0.35);
  });
  pdf.moveDown(0.4);
  pdf.strokeColor(LINE).lineWidth(0.8).moveTo(left, pdf.y).lineTo(right, pdf.y).stroke();
  pdf.moveDown(0.9);

  // Résumé
  if (doc.resume) {
    pdf.fillColor(BRASS).font('Helvetica-Bold').fontSize(8).text('RÉSUMÉ', { characterSpacing: 1 });
    pdf.moveDown(0.2);
    pdf.fillColor(MUTED).font('Helvetica-Oblique').fontSize(10).text(doc.resume, { width, lineGap: 2 });
    pdf.moveDown(0.8);
  }

  // Contenu
  pdf.fillColor(BRASS).font('Helvetica-Bold').fontSize(8).text('TEXTE DE L\'ACTE', { characterSpacing: 1 });
  pdf.moveDown(0.3);
  pdf.fillColor('#23302C').font('Helvetica').fontSize(10.5).text(doc.contenu || '—', { width, lineGap: 3 });

  // Certification
  if (doc.certifie_le) {
    pdf.moveDown(1.2);
    const by = pdf.y;
    pdf.rect(left, by, width, 58).fillOpacity(0.06).fill(BRASS).fillOpacity(1);
    pdf.fillColor(INK).font('Helvetica-Bold').fontSize(10)
       .text('✓ Certifié conforme par le comité de publication', left + 14, by + 12, { width: width - 28 });
    pdf.fillColor(MUTED).font('Helvetica').fontSize(9)
       .text(`${doc.certif_nom || 'Comité de publication'} — le ${fmt(doc.certifie_le)}`, left + 14, by + 28, { width: width - 28 });
    if (doc.certification_note) {
      pdf.fillColor(MUTED).font('Helvetica-Oblique').fontSize(8.5)
         .text(doc.certification_note, left + 14, by + 41, { width: width - 28 });
    }
  }

  // Pied de page
  const foot = pdf.page.height - 48;
  pdf.fillColor(MUTED).font('Helvetica').fontSize(7.5)
     .text(`Document extrait de l'Archive Numérique RCA — généré le ${fmt(new Date().toISOString())}. Copie non revêtue de sceau officiel.`,
           left, foot, { width, align: 'center' });

  pdf.end();
}

module.exports = { buildActePdf, buildRecuPdf, available };

/** Génère un reçu de paiement en PDF et le diffuse dans la réponse HTTP. */
function buildRecuPdf(p, res) {
  if (!PDFDocument) {
    return res.status(501).json({ error: "Export PDF indisponible : exécutez « npm install » (dépendance pdfkit manquante)." });
  }
  const OPNAMES = { orange_money:'Orange Money', telecel_money:'Telecel Money', moov_money:'Moov Money', wave:'Wave', express_union:'Express Union Mobile', mtn_momo:'MTN MoMo' };
  const pdf = new PDFDocument({ size: 'A4', margins: { top: 64, bottom: 64, left: 64, right: 64 }, info: { Title: 'Reçu ' + p.reference, Author: 'Archive Numérique RCA' } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="recu-${p.reference}.pdf"`);
  pdf.pipe(res);

  const left = pdf.page.margins.left, right = pdf.page.width - pdf.page.margins.right, width = right - left;

  pdf.fillColor(BRASS).fontSize(9).font('Helvetica-Bold').text('ARCHIVE NUMÉRIQUE RCA', left, 48, { characterSpacing: 2 });
  pdf.fillColor(MUTED).font('Helvetica').fontSize(8).text('République Centrafricaine — Reçu de paiement', left, 62);
  pdf.moveTo(left, 82).lineTo(right, 82).lineWidth(1.2).strokeColor(BRASS).stroke();

  pdf.fillColor(INK).font('Helvetica-Bold').fontSize(18).text('REÇU DE PAIEMENT', left, 104);
  pdf.fillColor(p.statut === 'reussi' ? '#1B5E48' : MUTED).font('Helvetica-Bold').fontSize(11)
     .text(p.statut === 'reussi' ? 'PAIEMENT CONFIRMÉ' : ('Statut : ' + p.statut), { align: 'right' });

  pdf.moveDown(1.4);
  const rows = [
    ['Référence', p.reference],
    ['Objet', p.objet || '—'],
    ['Opérateur', OPNAMES[p.operateur] || p.operateur],
    ['Numéro payeur', p.numero_masque || '—'],
    ['Montant', `${Number(p.montant).toLocaleString('fr-FR')} ${p.devise || 'XAF'}`],
    ['Date', fmt(p.created_at)],
    ['Réf. opérateur', p.operateur_ref || '—'],
  ];
  pdf.fontSize(10.5);
  rows.forEach(([k, v]) => {
    const y = pdf.y;
    pdf.strokeColor(LINE).lineWidth(0.7).moveTo(left, y - 4).lineTo(right, y - 4).stroke();
    pdf.fillColor(MUTED).font('Helvetica').text(k, left, y + 4, { width: 170 });
    pdf.fillColor(INK).font('Helvetica-Bold').text(String(v), left + 175, y + 4, { width: width - 175 });
    pdf.moveDown(0.9);
  });
  pdf.strokeColor(LINE).lineWidth(0.7).moveTo(left, pdf.y - 4).lineTo(right, pdf.y - 4).stroke();

  const foot = pdf.page.height - 48;
  pdf.fillColor(MUTED).font('Helvetica').fontSize(7.5)
     .text("Reçu généré par l'Archive Numérique RCA. Confirmation de paiement effectuée en environnement de démonstration.",
           left, foot, { width, align: 'center' });
  pdf.end();
}
