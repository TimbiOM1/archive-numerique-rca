"use strict";

/* ===================== API ===================== */
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error((data && data.error) || 'Erreur réseau');
  return data;
}

/* ===================== Constantes ===================== */
const CATS = {
  textes:      { label: 'Textes réglementaires' },
  decisions:   { label: 'Décisions de justice' },
  conventions: { label: 'Conventions' },
  codes:       { label: 'Codes de bonne conduite' },
};
const TYPES = {
  textes: ['Décret','Arrêté','Ordonnance','Loi','Circulaire','Décision administrative'],
  decisions: ['Jugement','Arrêt','Ordonnance du juge','Décision','Avis'],
  conventions: ['Convention','Accord-cadre','Protocole','Mémorandum','Avenant'],
  codes: ['Code de conduite','Charte','Code de déontologie','Règlement intérieur'],
};
const ST_LABEL = {
  soumis:'Soumis', en_revue:'En revue', complement:'Complément demandé',
  approuve:'Approuvé', publie:'Publié', rejete:'Rejeté',
};
const ACT_LABEL = {
  soumission:'Soumission', commentaire:'Commentaire', demande_info:'Demande d’information',
  reponse:'Réponse', approbation:'Approbation', publication:'Publication', rejet:'Rejet',
};
const ROLE_LABEL = { admin:'Administrateur', comite:'Comité de publication', contributeur:'Contributeur' };

/* ===================== État ===================== */
let ME = null;
const state = { section: 'catalogue', cat: '', query: '', dossierId: '' };

const $  = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s==null?'':s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const initials = n => (n||'?').split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase();
const fmtDate = iso => { if(!iso) return '—'; const d=new Date(iso); return isNaN(d)?iso:d.toLocaleDateString('fr-FR'); };
const fmtDay  = iso => { if(!iso) return '—'; const p=String(iso).split('-'); return p.length===3?`${p[2]}/${p[1]}/${p[0]}`:iso; };

/* ===================== Authentification UI ===================== */
function authMsg(text, ok) {
  const m = $('#authMsg');
  m.textContent = text; m.className = 'auth-msg ' + (ok ? 'ok' : 'err'); m.style.display = text ? 'block' : 'none';
}
$('#tabLogin').onclick = () => { $('#tabLogin').classList.add('active'); $('#tabRegister').classList.remove('active'); $('#loginForm').classList.remove('hidden'); $('#registerForm').classList.add('hidden'); authMsg(''); };
$('#tabRegister').onclick = () => { $('#tabRegister').classList.add('active'); $('#tabLogin').classList.remove('active'); $('#registerForm').classList.remove('hidden'); $('#loginForm').classList.add('hidden'); authMsg(''); };

$('#btnLogin').onclick = async () => {
  try {
    const r = await api('/auth/login', { method:'POST', body:{ email:$('#liEmail').value, password:$('#liPwd').value } });
    ME = r.user; enterApp();
  } catch (e) { authMsg(e.message); }
};
$('#btnRegister').onclick = async () => {
  try {
    const r = await api('/auth/register', { method:'POST', body:{
      nom:$('#rgNom').value, organisation:$('#rgOrg').value, email:$('#rgEmail').value, password:$('#rgPwd').value } });
    authMsg(r.message, true);
    $('#rgNom').value=$('#rgOrg').value=$('#rgEmail').value=$('#rgPwd').value='';
  } catch (e) { authMsg(e.message); }
};
$('#btnGuest').onclick = () => { ME = null; enterApp(); };
$('#btnLogout').onclick = async () => { try { await api('/auth/logout',{method:'POST'}); } catch(e){} ME=null; location.reload(); };

/* ===================== Navigation ===================== */
function buildNav() {
  const role = ME && ME.role;
  let items = [
    { id:'catalogue', label:'Catalogue publié', ico:'<path d="M14 3v5h5M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-5z"/>' },
    { id:'dossiers', label:'Dossiers d’archives', ico:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>' },
  ];
  if (ME) items.push({ id:'soumettre', label:'Soumettre un acte', ico:'<path d="M12 5v14M5 12h14"/>' });
  if (ME) items.push({ id:'mes', label:'Mes soumissions', ico:'<path d="M9 11l3 3 8-8M3 12a9 9 0 1 0 9-9"/>' });
  if (role==='comite'||role==='admin') items.push({ id:'revue', label:'File de revue', ico:'<path d="M9 5h11M9 12h11M9 19h11M4 5h.01M4 12h.01M4 19h.01"/>', badge:true });
  if (role==='admin') items.push({ id:'comptes', label:'Comptes utilisateurs', ico:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>', badge:true });
  if (role==='admin') items.push({ id:'paiements', label:'Paiements', ico:'<path d="M2 7h20M2 7v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7M2 7l2-3h16l2 3M6 15h4"/>' });

  $('#nav').innerHTML = items.map(i =>
    `<button class="nav-item ${i.id===state.section?'active':''}" data-s="${i.id}">
       <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${i.ico}</svg>${i.label}
       ${i.badge?`<span class="nav-badge" data-badge="${i.id}" style="display:none">0</span>`:''}
     </button>`).join('');
  $('#nav').querySelectorAll('[data-s]').forEach(b => b.onclick = () => go(b.dataset.s));
  refreshBadges();
}
async function refreshBadges() {
  const role = ME && ME.role;
  if (role==='comite'||role==='admin') {
    try { const { documents } = await api('/documents/queue');
      const n = documents.filter(d=>['soumis','en_revue'].includes(d.statut)).length;
      const b = $('[data-badge="revue"]'); if (b){ b.textContent=n; b.style.display=n?'inline-block':'none'; }
    } catch(e){}
  }
  if (role==='admin') {
    try { const { users } = await api('/users?statut=en_attente');
      const b = $('[data-badge="comptes"]'); if (b){ b.textContent=users.length; b.style.display=users.length?'inline-block':'none'; }
    } catch(e){}
  }
}
function go(section) {
  state.section = section; state.cat = '';
  $('#sidebar').classList.remove('open'); $('#backdrop').classList.remove('show');
  $('#nav').querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active', b.dataset.s===section));
  render();
}

function enterApp() {
  $('#authScreen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  if (ME) {
    $('#uAvatar').textContent = initials(ME.nom);
    $('#uName').textContent = ME.nom;
    $('#uRole').textContent = ROLE_LABEL[ME.role] || ME.role;
  } else {
    $('#uAvatar').textContent = '?'; $('#uName').textContent = 'Visiteur'; $('#uRole').textContent = 'Consultation publique';
  }
  buildNav(); render();
}

/* ===================== Rendu ===================== */
function render() {
  if (state.section==='catalogue') return renderCatalogue();
  if (state.section==='dossiers')  return renderDossiers();
  if (state.section==='soumettre') return renderSubmit();
  if (state.section==='mes')       return renderMine();
  if (state.section==='revue')     return renderQueue();
  if (state.section==='comptes')   return renderUsers();
  if (state.section==='paiements') return renderPaiements();
}

async function renderCatalogue() {
  view.innerHTML = `
    <div class="page-head"><div class="eyebrow">Catalogue officiel</div>
      <h1 class="page-title">Documents publiés</h1>
      <p class="page-desc">Actes certifiés et publiés par le comité de publication. Filtrez par catégorie ou recherchez par référence et mot-clé.</p></div>
    <div class="toolbar">
      <div class="select"><select id="catSel">
        <option value="">Toutes les catégories</option>
        ${Object.entries(CATS).map(([k,v])=>`<option value="${k}" ${state.cat===k?'selected':''}>${v.label}</option>`).join('')}
      </select></div>
    </div>
    <div class="register" id="reg"><div class="empty">Chargement…</div></div>`;
  $('#catSel').onchange = e => { state.cat = e.target.value; loadCatalogue(); };
  loadCatalogue();
}
async function loadCatalogue() {
  const qs = new URLSearchParams();
  if (state.cat) qs.set('categorie', state.cat);
  if (state.query) qs.set('q', state.query);
  try {
    const { documents } = await api('/documents?' + qs.toString());
    $('#reg').innerHTML = documents.length ? documents.map(catalogueCard).join('')
      : `<div class="empty">Aucun document publié ne correspond.</div>`;
    $('#reg').querySelectorAll('[data-id]').forEach(e => e.onclick = () => openDoc(e.dataset.id));
  } catch (e) { $('#reg').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function catalogueCard(d) {
  return `<div class="entry c-${d.categorie}" data-id="${d.id}">
    <div class="entry-top"><span class="tag">${esc(d.type||'')}</span>
      <span class="ref-stamp mono">${esc(d.ref||'—')}</span>
      <span class="st st-publie ml">Publié</span></div>
    <div class="entry-title">${esc(d.titre)}</div>
    <div class="entry-meta"><span>${d.categorie==='decisions'?'Juridiction':'Source'} : <b>${esc(d.org||'—')}</b></span><span>Date : <b>${fmtDay(d.date_acte)}</b></span></div>
    ${d.resume?`<div class="entry-resume">${esc(d.resume)}</div>`:''}
  </div>`;
}

/* ===================== Dossiers d'archives ===================== */
let DOSSIERS = [];
async function loadDossierList() {
  try { DOSSIERS = (await api('/dossiers')).dossiers; } catch (e) { DOSSIERS = []; }
  return DOSSIERS;
}
async function renderDossiers() {
  view.innerHTML = `<div class="page-head"><div class="eyebrow">Archives numériques</div>
    <h1 class="page-title">Dossiers d’archives</h1>
    <p class="page-desc">Regroupez les actes et publications par thème. ${ME?'Créez un dossier, puis rattachez-y vos soumissions.':'Connectez-vous pour créer un dossier.'}</p></div>
    <div class="toolbar">${ME?'<button class="btn btn-brass" id="newDossier"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>Nouveau dossier</button>':''}</div>
    <div class="dossier-grid" id="dgrid"><div class="empty">Chargement…</div></div>`;
  if (ME) $('#newDossier').onclick = () => openDossierForm();
  const list = await loadDossierList();
  $('#dgrid').innerHTML = list.length ? list.map(dossierCard).join('') : '<div class="empty">Aucun dossier pour l’instant.</div>';
  $('#dgrid').querySelectorAll('[data-fid]').forEach(c => c.onclick = () => openDossier(c.dataset.fid));
}
function dossierCard(f) {
  const tag = f.categorie ? `<span class="tag">${esc(CATS[f.categorie]?.label||f.categorie)}</span>` : '<span class="tag">Mixte</span>';
  return `<div class="dossier-card" data-fid="${f.id}">
    <div class="dc-top"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#B08B43" stroke-width="1.7"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>${tag}</div>
    <div class="dc-name">${esc(f.nom)}</div>
    ${f.description?`<div class="dc-desc">${esc(f.description)}</div>`:''}
    <div class="dc-foot"><span><b>${f.publies}</b> acte${f.publies>1?'s':''} publié${f.publies>1?'s':''}</span><span>${esc(f.auteur_nom||'—')}</span></div>
  </div>`;
}
async function openDossier(id) {
  state.dossierId = id;
  view.innerHTML = `<div class="empty">Chargement…</div>`;
  let data;
  try { data = await api('/dossiers/'+id); } catch (e) { return toast(e.message, true); }
  const f = data.dossier, docs = data.documents || [];
  const canDelete = ME && (ME.role==='admin' || ME.id===f.created_by);
  view.innerHTML = `<div class="page-head">
      <button class="btn btn-sm" id="backDossiers" style="margin-bottom:14px">← Tous les dossiers</button>
      <div class="eyebrow">Dossier d’archive</div>
      <h1 class="page-title">${esc(f.nom)}</h1>
      <p class="page-desc">${esc(f.description||'')}</p>
      ${canDelete?'<div class="toolbar"><button class="btn btn-sm danger" id="delDossier">Supprimer le dossier</button></div>':''}
    </div>
    <div class="register" id="reg">${docs.length?docs.map(d=>d.statut==='publie'?catalogueCard(d):workflowCard(d,true)).join(''):'<div class="empty">Aucun acte dans ce dossier.</div>'}</div>`;
  $('#backDossiers').onclick = () => go('dossiers');
  const del = $('#delDossier'); if (del) del.onclick = async () => {
    if (!confirm('Supprimer ce dossier ? Les actes liés seront détachés (non supprimés).')) return;
    try { await api('/dossiers/'+id, { method:'DELETE' }); toast('Dossier supprimé'); go('dossiers'); }
    catch (e) { toast(e.message, true); }
  };
  $('#reg').querySelectorAll('[data-id]').forEach(e => e.onclick = () => openDoc(e.dataset.id));
}
function openDossierForm() {
  modal.innerHTML = `<div class="modal-head"><button class="modal-close" onclick="this.closest('.overlay').classList.remove('show')">&times;</button>
      <h2 class="doc-title">Nouveau dossier d’archive</h2></div>
    <div class="modal-body">
      <div class="field"><label>Nom du dossier</label><input id="dfNom" placeholder="Ex. Marchés publics 2026"></div>
      <div class="field"><label>Description</label><textarea id="dfDesc" style="min-height:64px" placeholder="Objet du dossier"></textarea></div>
      <div class="field"><label>Catégorie (facultatif)</label><select id="dfCat"><option value="">Mixte</option>${Object.entries(CATS).map(([k,v])=>`<option value="${k}">${v.label}</option>`).join('')}</select></div>
    </div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn" onclick="this.closest('.overlay').classList.remove('show')">Annuler</button><button class="btn btn-primary" id="dfSave">Créer le dossier</button></div>`;
  overlay.classList.add('show');
  $('#dfSave').onclick = async () => {
    const nom = $('#dfNom').value.trim(); if (!nom) return toast('Le nom est requis', true);
    try { await api('/dossiers', { method:'POST', body:{ nom, description:$('#dfDesc').value, categorie:$('#dfCat').value } });
      closeModal(); toast('Dossier créé'); renderDossiers(); }
    catch (e) { toast(e.message, true); }
  };
}

async function renderMine() {
  view.innerHTML = `<div class="page-head"><div class="eyebrow">Mon espace</div>
    <h1 class="page-title">Mes soumissions</h1>
    <p class="page-desc">Suivez le statut de vos actes et répondez aux demandes du comité de publication.</p></div>
    <div class="register" id="reg"><div class="empty">Chargement…</div></div>`;
  try {
    const { documents } = await api('/documents/mine');
    $('#reg').innerHTML = documents.length ? documents.map(workflowCard).join('')
      : `<div class="empty">Vous n’avez encore soumis aucun acte.</div>`;
    $('#reg').querySelectorAll('[data-id]').forEach(e => e.onclick = () => openDoc(e.dataset.id));
  } catch (e) { $('#reg').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function renderQueue() {
  view.innerHTML = `<div class="page-head"><div class="eyebrow">Comité de publication</div>
    <h1 class="page-title">File de revue</h1>
    <p class="page-desc">Examinez les actes soumis, demandez des compléments, certifiez l’authenticité puis publiez.</p></div>
    <div class="register" id="reg"><div class="empty">Chargement…</div></div>`;
  try {
    const { documents } = await api('/documents/queue');
    $('#reg').innerHTML = documents.length ? documents.map(d => workflowCard(d, true)).join('')
      : `<div class="empty">Aucun dossier en attente de revue.</div>`;
    $('#reg').querySelectorAll('[data-id]').forEach(e => e.onclick = () => openDoc(e.dataset.id));
  } catch (e) { $('#reg').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function workflowCard(d, showAuthor) {
  return `<div class="entry c-${d.categorie}" data-id="${d.id}">
    <div class="entry-top"><span class="tag">${esc(d.type||'')}</span>
      <span class="ref-stamp mono">${esc(d.ref||'—')}</span>
      <span class="st st-${d.statut} ml">${ST_LABEL[d.statut]||d.statut}</span></div>
    <div class="entry-title">${esc(d.titre)}</div>
    <div class="entry-meta">
      <span>Catégorie : <b>${esc(CATS[d.categorie]?.label||d.categorie)}</b></span>
      ${showAuthor&&d.auteur_nom?`<span>Auteur : <b>${esc(d.auteur_nom)}</b></span>`:''}
      <span>MàJ : <b>${fmtDate(d.updated_at)}</b></span></div>
  </div>`;
}

async function renderUsers() {
  view.innerHTML = `<div class="page-head"><div class="eyebrow">Administration</div>
    <h1 class="page-title">Comptes utilisateurs</h1>
    <p class="page-desc">Validez les demandes de compte, attribuez les rôles et gérez les accès.</p></div>
    <div id="usersWrap"><div class="empty">Chargement…</div></div>`;
  try {
    const { users } = await api('/users');
    const pending = users.filter(u=>u.statut==='en_attente');
    const others  = users.filter(u=>u.statut!=='en_attente');
    $('#usersWrap').innerHTML = `
      ${pending.length?`<h3 style="margin-bottom:12px">Demandes en attente (${pending.length})</h3>${usersTable(pending,true)}<div style="height:26px"></div>`:''}
      <h3 style="margin-bottom:12px">Comptes existants</h3>${usersTable(others,false)}`;
    bindUserActions();
  } catch (e) { $('#usersWrap').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function usersTable(rows, pending) {
  if (!rows.length) return `<div class="empty">Aucun compte.</div>`;
  return `<table class="tbl"><thead><tr>
    <th>Nom</th><th>E-mail</th><th>Organisation</th><th>Rôle</th><th>Statut</th><th>Actions</th>
  </tr></thead><tbody>${rows.map(u=>`<tr>
    <td><b>${esc(u.nom)}</b></td><td>${esc(u.email)}</td><td>${esc(u.organisation||'—')}</td>
    <td>${pending?`<select class="role-sel" data-id="${u.id}" style="padding:5px 8px;border:1px solid var(--line);border-radius:6px">
        <option value="contributeur">Contributeur</option><option value="comite">Comité</option><option value="admin">Administrateur</option>
      </select>`:`<span class="role-pill">${ROLE_LABEL[u.role]||u.role}</span>`}</td>
    <td><span class="st st-${u.statut==='actif'?'publie':u.statut==='en_attente'?'soumis':'rejete'}">${statutUser(u.statut)}</span></td>
    <td><div class="row-actions">${userActions(u,pending)}</div></td>
  </tr>`).join('')}</tbody></table>`;
}
function statutUser(s){ return {en_attente:'En attente',actif:'Actif',suspendu:'Suspendu',rejete:'Rejeté'}[s]||s; }
function userActions(u, pending) {
  if (u.id===ME.id) return '<span style="color:var(--muted);font-size:12px">vous</span>';
  if (pending) return `<button class="btn btn-sm btn-brass" data-act="approve" data-id="${u.id}">Valider</button>
                       <button class="btn btn-sm danger" data-act="reject" data-id="${u.id}">Rejeter</button>`;
  let a = '';
  if (u.statut==='actif')    a += `<button class="btn btn-sm danger" data-act="suspend" data-id="${u.id}">Suspendre</button>`;
  if (u.statut==='suspendu'||u.statut==='rejete') a += `<button class="btn btn-sm" data-act="reactivate" data-id="${u.id}">Réactiver</button>`;
  a += `<button class="btn btn-sm" data-act="role" data-id="${u.id}">Changer rôle</button>`;
  return a;
}
function bindUserActions() {
  view.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    const id = b.dataset.id, act = b.dataset.act;
    try {
      if (act==='approve') { const role = view.querySelector(`.role-sel[data-id="${id}"]`)?.value || 'contributeur';
        await api(`/users/${id}/approve`, { method:'POST', body:{ role } }); toast('Compte validé'); }
      else if (act==='role') { const role = prompt('Nouveau rôle : admin, comite ou contributeur'); if(!role) return;
        await api(`/users/${id}/role`, { method:'POST', body:{ role } }); toast('Rôle mis à jour'); }
      else { await api(`/users/${id}/${act}`, { method:'POST' }); toast('Mise à jour effectuée'); }
      renderUsers(); refreshBadges();
    } catch (e) { toast(e.message, true); }
  });
}

/* ===================== Soumettre un acte ===================== */
async function renderSubmit(editDoc) {
  const d = editDoc || { categorie:'textes', type:'Décret', ref:'', titre:'', org:'', date_acte:'', resume:'', contenu:'', mots_cles:'', dossier_id:'' };
  const dossiers = await loadDossierList();
  const dossierOpts = `<option value="">— Aucun dossier —</option>` +
    dossiers.map(f=>`<option value="${f.id}" ${String(d.dossier_id)===String(f.id)?'selected':''}>${esc(f.nom)}</option>`).join('') +
    `<option value="__new__">➕ Créer un nouveau dossier…</option>`;
  view.innerHTML = `<div class="page-head"><div class="eyebrow">${editDoc?'Modification':'Nouvelle soumission'}</div>
    <h1 class="page-title">${editDoc?'Modifier l’acte':'Soumettre un acte au comité'}</h1>
    <p class="page-desc">L’acte sera transmis au comité de publication pour vérification de l’authenticité avant publication.</p></div>
    <div style="max-width:720px;background:var(--paper);border:1px solid var(--line);border-radius:var(--radius);padding:22px 24px;box-shadow:var(--shadow)">
      <div class="field-row">
        <div class="field"><label>Catégorie</label><select id="fCat">${Object.entries(CATS).map(([k,v])=>`<option value="${k}" ${d.categorie===k?'selected':''}>${v.label}</option>`).join('')}</select></div>
        <div class="field"><label>Type</label><select id="fType"></select></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Référence / numéro</label><input id="fRef" value="${esc(d.ref)}" placeholder="N° 25.142"></div>
        <div class="field"><label>Date de l’acte</label><input type="date" id="fDate" value="${esc(d.date_acte)}"></div>
      </div>
      <div class="field"><label>Intitulé</label><input id="fTitre" value="${esc(d.titre)}" placeholder="Intitulé complet"></div>
      <div class="field"><label>Source / juridiction</label><input id="fOrg" value="${esc(d.org)}" placeholder="Autorité émettrice"></div>
      <div class="field"><label>Dossier d’archive</label><select id="fDossier">${dossierOpts}</select>
        <input id="fDossierNew" class="hidden" style="margin-top:8px" placeholder="Nom du nouveau dossier"></div>
      <div class="field"><label>Résumé</label><textarea id="fResume" style="min-height:64px">${esc(d.resume)}</textarea></div>
      <div class="field"><label>Contenu / texte intégral</label><textarea id="fContenu">${esc(d.contenu)}</textarea></div>
      <div class="field"><label>Mots-clés</label><input id="fKw" value="${esc(d.mots_cles)}" placeholder="séparés par des virgules"></div>
      <div style="display:flex;gap:10px;margin-top:6px">
        <button class="btn btn-primary" id="fSave">${editDoc?'Enregistrer et renvoyer en revue':'Soumettre au comité'}</button>
        <button class="btn" id="fCancel">Annuler</button>
      </div>
    </div>`;
  const fillTypes = () => { const c=$('#fCat').value; $('#fType').innerHTML = TYPES[c].map(t=>`<option ${t===d.type?'selected':''}>${t}</option>`).join(''); };
  fillTypes(); $('#fCat').onchange = fillTypes;
  $('#fDossier').onchange = e => { $('#fDossierNew').classList.toggle('hidden', e.target.value!=='__new__'); };
  $('#fCancel').onclick = () => go(editDoc ? 'mes' : 'catalogue');
  $('#fSave').onclick = async () => {
    const titre = $('#fTitre').value.trim();
    if (!titre) return toast('L’intitulé est requis', true);
    try {
      // Création d'un dossier à la volée si demandé
      let dossierId = $('#fDossier').value;
      if (dossierId === '__new__') {
        const nom = $('#fDossierNew').value.trim();
        if (!nom) return toast('Nom du nouveau dossier requis', true);
        const r = await api('/dossiers', { method:'POST', body:{ nom, categorie:$('#fCat').value } });
        dossierId = r.id;
      }
      const body = { categorie:$('#fCat').value, type:$('#fType').value, ref:$('#fRef').value, titre,
        org:$('#fOrg').value, date_acte:$('#fDate').value, resume:$('#fResume').value, contenu:$('#fContenu').value,
        mots_cles:$('#fKw').value, dossier_id: dossierId || null };
      if (editDoc) { await api('/documents/'+editDoc.id, { method:'PUT', body });
        await api('/documents/'+editDoc.id+'/respond', { method:'POST', body:{ message:'Acte mis à jour et renvoyé pour revue.' } });
        toast('Acte renvoyé en revue'); go('mes');
      } else { await api('/documents', { method:'POST', body }); toast('Acte soumis au comité'); go('mes'); }
    } catch (e) { toast(e.message, true); }
  };
}

/* ===================== Détail document + circuit ===================== */
const overlay = $('#overlay'), modal = $('#modal');
function closeModal(){ overlay.classList.remove('show'); }
overlay.onclick = e => { if (e.target===overlay) closeModal(); };
document.addEventListener('keydown', e => { if (e.key==='Escape') closeModal(); });

async function openDoc(id) {
  let d;
  try { d = (await api('/documents/'+id)).document; } catch (e) { return toast(e.message, true); }
  const role = ME && ME.role;
  const isAuthor = ME && d.auteur_id === ME.id;
  const isCommittee = role==='comite' || role==='admin';

  const certifBlock = d.certifie_le ? `<div class="certif">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>
    <div><b>Certifié conforme</b> par ${esc(d.certif_nom||'le comité')} le ${fmtDate(d.certifie_le)}.<br>${esc(d.certification_note||'')}</div></div>` : '';

  const thread = (d.reviews||[]).map(r => `
    <div class="rev"><div class="ra">${initials(r.user_nom||'?')}</div>
      <div class="rb"><div class="rh"><b>${esc(r.user_nom||'Système')}</b>
        <span class="act-chip act-${r.action}">${ACT_LABEL[r.action]||r.action}</span> · ${fmtDate(r.created_at)}</div>
        ${r.message?`<div class="rt">${esc(r.message)}</div>`:''}</div></div>`).join('');

  modal.innerHTML = `
    <div class="modal-head"><button class="modal-close" onclick="this.closest('.overlay').classList.remove('show')">&times;</button>
      <div class="entry-top"><span class="tag">${esc(d.type||'')}</span>
        <span class="ref-stamp mono">${esc(d.ref||'—')}</span>
        <span class="st st-${d.statut} ml">${ST_LABEL[d.statut]||d.statut}</span></div>
      <h2 class="doc-title">${esc(d.titre)}</h2></div>
    <div class="modal-body">
      <div class="meta-grid">
        <div class="meta-item"><div class="ml">${d.categorie==='decisions'?'Juridiction':'Source'}</div><div class="mv">${esc(d.org||'—')}</div></div>
        <div class="meta-item"><div class="ml">Date</div><div class="mv">${fmtDay(d.date_acte)}</div></div>
        <div class="meta-item"><div class="ml">Catégorie</div><div class="mv">${esc(CATS[d.categorie]?.label||d.categorie)}</div></div>
        <div class="meta-item"><div class="ml">Dossier</div><div class="mv">${esc(d.dossier_nom||'—')}</div></div>
        <div class="meta-item"><div class="ml">Auteur</div><div class="mv">${esc(d.auteur_nom||'—')}</div></div>
      </div>
      ${certifBlock}
      ${d.resume?`<p style="color:var(--muted);margin:0 0 14px">${esc(d.resume)}</p>`:''}
      <div class="doc-content">${esc(d.contenu||'')}</div>
      <div class="thread"><h4>Journal de revue</h4>${thread||'<div style="color:var(--muted);font-size:13px">Aucune entrée.</div>'}</div>
    </div>
    <div class="modal-foot" id="docFoot"></div>`;
  overlay.classList.add('show');
  renderDocActions(d, { isAuthor, isCommittee, role });
}

function renderDocActions(d, ctx) {
  const foot = $('#docFoot'); const acts = [];
  // Export PDF des actes certifiés / publiés (peut être payant)
  if (d.statut==='publie' || d.certifie_le)
    acts.push(`<button class="btn" data-do="pdf">Exporter en PDF</button>`);
  // Auteur : compléter quand "complement" ; modifier quand soumis/complement
  if (ctx.isAuthor && d.statut==='complement')
    acts.push(`<button class="btn btn-brass" data-do="respond">Répondre / compléter</button>`);
  if (ctx.isAuthor && ['soumis','complement'].includes(d.statut))
    acts.push(`<button class="btn" data-do="edit">Modifier l’acte</button>`);
  // Comité : revue, demande d'info, approbation, rejet, publication
  if (ctx.isCommittee && ['soumis','en_revue','complement'].includes(d.statut)) {
    acts.push(`<button class="btn" data-do="info">Demander une information</button>`);
    acts.push(`<button class="btn btn-primary" data-do="approve">Approuver & publier</button>`);
    acts.push(`<button class="btn danger" data-do="reject">Rejeter</button>`);
  }
  if (ctx.isCommittee && d.statut==='approuve')
    acts.push(`<button class="btn btn-primary" data-do="publish">Publier</button>`);
  // Commentaire libre
  if (ctx.isAuthor || ctx.isCommittee)
    acts.push(`<button class="btn" data-do="comment">Commenter</button>`);
  if (ctx.role==='admin')
    acts.push(`<button class="btn danger" data-do="delete">Supprimer</button>`);

  foot.innerHTML = `<span class="spacer"></span>${acts.join('')}`;
  foot.querySelectorAll('[data-do]').forEach(b => b.onclick = () => docAction(b.dataset.do, d));
}

async function docAction(kind, d) {
  try {
    if (kind==='pdf') return exportPdf(d);
    if (kind==='edit') { closeModal(); state.section='soumettre'; return renderSubmit(d); }
    if (kind==='respond') {
      const message = prompt('Votre réponse au comité (complément d’information) :'); if (!message) return;
      await api('/documents/'+d.id+'/respond', { method:'POST', body:{ message } }); done('Réponse transmise'); return;
    }
    if (kind==='info') {
      const message = prompt('Information demandée à l’auteur :'); if (!message) return;
      await api('/documents/'+d.id+'/request-info', { method:'POST', body:{ message } }); done('Demande envoyée'); return;
    }
    if (kind==='approve') {
      const note = prompt('Note de certification (authenticité / conformité) :', 'Authenticité et conformité vérifiées par le comité de publication.');
      if (note===null) return;
      await api('/documents/'+d.id+'/approve', { method:'POST', body:{ note, publier:true } }); done('Acte approuvé et publié'); return;
    }
    if (kind==='publish') { await api('/documents/'+d.id+'/publish', { method:'POST' }); done('Acte publié'); return; }
    if (kind==='reject') {
      const message = prompt('Motif du rejet :'); if (!message) return;
      await api('/documents/'+d.id+'/reject', { method:'POST', body:{ message } }); done('Acte rejeté'); return;
    }
    if (kind==='comment') {
      const message = prompt('Votre commentaire :'); if (!message) return;
      await api('/documents/'+d.id+'/comment', { method:'POST', body:{ message } }); openDoc(d.id); toast('Commentaire ajouté'); return;
    }
    if (kind==='delete') {
      if (!confirm('Supprimer définitivement cet acte ?')) return;
      await api('/documents/'+d.id, { method:'DELETE' }); done('Acte supprimé'); return;
    }
  } catch (e) { toast(e.message, true); }
}
function done(msg) { closeModal(); toast(msg); refreshBadges(); render(); }

/* ===================== Paiement mobile money & export PDF ===================== */
let PAYCFG = null;
async function loadPayCfg() {
  if (PAYCFG) return PAYCFG;
  try { PAYCFG = await api('/paiements/operateurs'); } catch (e) { PAYCFG = { enabled:false, operateurs:[] }; }
  return PAYCFG;
}
async function exportPdf(d) {
  const url = '/api/documents/' + d.id + '/pdf';
  const cfg = await loadPayCfg();
  const internal = ME && (ME.role==='admin' || ME.role==='comite' || (d.auteur_id && ME.id===d.auteur_id));
  if (!cfg.enabled || !cfg.pdfFee || internal) { window.open(url, '_blank'); return; }
  openPaymentModal({
    montant: cfg.pdfFee, devise: cfg.currency, objet: 'Copie PDF certifiée — ' + (d.ref || d.titre), document_id: d.id,
    onSuccess: ref => window.open(url + '?paiement=' + encodeURIComponent(ref), '_blank'),
  });
}
async function openPaymentModal(opts) {
  const cfg = await loadPayCfg();
  if (!cfg.enabled) return toast('Paiements désactivés', true);
  const ops = cfg.operateurs || [];
  let selected = ops[0] ? ops[0].id : null;
  const montantTxt = Number(opts.montant).toLocaleString('fr-FR') + ' ' + (opts.devise || 'XAF');

  function step1() {
    modal.innerHTML = `<div class="modal-head"><button class="modal-close" onclick="this.closest('.overlay').classList.remove('show')">&times;</button>
        <h2 class="doc-title">Paiement — copie certifiée</h2>
        <p style="color:var(--muted);margin:6px 0 0">${esc(opts.objet||'')} · <b>${montantTxt}</b></p></div>
      <div class="modal-body">
        <div class="field"><label>Choisissez votre opérateur</label>
          <div class="op-grid" id="opGrid">${ops.map(o=>`<button type="button" class="op-tile ${o.id===selected?'sel':''}" data-op="${o.id}"><span class="op-dot" style="background:${o.couleur}"></span>${esc(o.nom)}</button>`).join('')}</div></div>
        <div class="field"><label>Numéro de téléphone (mobile money)</label><input id="payNum" placeholder="+236 XX XX XX XX"></div>
        <div class="pay-note">Paiement mobile money. <b>Environnement de démonstration</b> : la confirmation est simulée, aucun montant réel n'est prélevé.</div>
      </div>
      <div class="modal-foot"><span class="spacer"></span><button class="btn" onclick="this.closest('.overlay').classList.remove('show')">Annuler</button>
        <button class="btn btn-brass" id="payGo">Payer ${montantTxt}</button></div>`;
    modal.querySelectorAll('[data-op]').forEach(b => b.onclick = () => { selected = b.dataset.op; modal.querySelectorAll('.op-tile').forEach(t => t.classList.toggle('sel', t.dataset.op===selected)); });
    $('#payGo').onclick = initier;
  }
  async function initier() {
    const numero = $('#payNum').value.trim();
    if (!selected) return toast('Choisissez un opérateur', true);
    if (numero.replace(/\D/g,'').length < 8) return toast('Numéro invalide', true);
    $('#payGo').disabled = true; $('#payGo').textContent = 'Envoi…';
    try {
      const r = await api('/paiements', { method:'POST', body:{ operateur:selected, numero, document_id:opts.document_id, montant:opts.montant, objet:opts.objet } });
      step2(r);
    } catch (e) { toast(e.message, true); $('#payGo').disabled = false; $('#payGo').textContent = 'Payer ' + montantTxt; }
  }
  function step2(r) {
    modal.innerHTML = `<div class="modal-head"><button class="modal-close" onclick="this.closest('.overlay').classList.remove('show')">&times;</button>
        <h2 class="doc-title">Confirmez le paiement</h2></div>
      <div class="modal-body">
        <div class="pay-ref">Référence : <b class="mono">${esc(r.reference)}</b> · ${montantTxt}</div>
        <div class="pay-instr">${esc(r.instruction||'Validez la demande de paiement sur votre téléphone.')}</div>
        <div class="pay-note">Cliquez ci-dessous une fois le paiement validé sur votre téléphone. <b>Démo</b> : la confirmation est immédiate.</div>
      </div>
      <div class="modal-foot"><span class="spacer"></span><button class="btn" onclick="this.closest('.overlay').classList.remove('show')">Fermer</button>
        <button class="btn btn-primary" id="payConfirm">J'ai payé — confirmer</button></div>`;
    $('#payConfirm').onclick = async () => {
      $('#payConfirm').disabled = true; $('#payConfirm').textContent = 'Vérification…';
      try {
        const c = await api('/paiements/' + r.reference + '/confirmer', { method:'POST' });
        if (c.statut === 'reussi') step3(r);
        else { toast('Paiement non confirmé (' + c.statut + ')', true); $('#payConfirm').disabled = false; $('#payConfirm').textContent = "J'ai payé — confirmer"; }
      } catch (e) { toast(e.message, true); $('#payConfirm').disabled = false; $('#payConfirm').textContent = "J'ai payé — confirmer"; }
    };
  }
  function step3(r) {
    modal.innerHTML = `<div class="modal-head"><button class="modal-close" onclick="this.closest('.overlay').classList.remove('show')">&times;</button>
        <h2 class="doc-title" style="color:#1B5E48">Paiement confirmé ✓</h2></div>
      <div class="modal-body">
        <div class="pay-ref">Référence : <b class="mono">${esc(r.reference)}</b> · ${montantTxt}</div>
        <p style="color:var(--muted)">Votre copie certifiée est prête. Vous pouvez aussi télécharger le reçu.</p>
      </div>
      <div class="modal-foot"><span class="spacer"></span>
        <a class="btn" href="/api/paiements/${r.reference}/recu" target="_blank" rel="noopener">Reçu PDF</a>
        <button class="btn btn-primary" id="payDone">Obtenir le document</button></div>`;
    $('#payDone').onclick = () => { closeModal(); if (opts.onSuccess) opts.onSuccess(r.reference); };
  }
  step1();
  overlay.classList.add('show');
}

async function renderPaiements() {
  view.innerHTML = `<div class="page-head"><div class="eyebrow">Administration</div>
    <h1 class="page-title">Registre des paiements</h1>
    <p class="page-desc">Historique des transactions mobile money (copies certifiées).</p></div>
    <div id="payWrap"><div class="empty">Chargement…</div></div>`;
  try {
    const { paiements } = await api('/paiements');
    if (!paiements.length) { $('#payWrap').innerHTML = '<div class="empty">Aucun paiement enregistré.</div>'; return; }
    const OPN = { orange_money:'Orange Money', telecel_money:'Telecel Money', moov_money:'Moov Money', wave:'Wave', express_union:'Express Union', mtn_momo:'MTN MoMo' };
    const stCls = s => s==='reussi' ? 'publie' : (s==='en_attente' ? 'soumis' : 'rejete');
    $('#payWrap').innerHTML = `<table class="tbl"><thead><tr><th>Référence</th><th>Objet</th><th>Opérateur</th><th>Numéro</th><th>Montant</th><th>Statut</th><th>Date</th><th></th></tr></thead><tbody>${
      paiements.map(p=>`<tr>
        <td class="mono">${esc(p.reference)}</td><td>${esc(p.objet||'—')}</td>
        <td>${esc(OPN[p.operateur]||p.operateur)}</td><td class="mono">${esc(p.numero_masque||'—')}</td>
        <td><b>${Number(p.montant).toLocaleString('fr-FR')} ${esc(p.devise)}</b></td>
        <td><span class="st st-${stCls(p.statut)}">${esc(p.statut)}</span></td>
        <td>${fmtDate(p.created_at)}</td>
        <td>${p.statut==='reussi' ? `<a class="btn btn-sm" href="/api/paiements/${p.reference}/recu" target="_blank" rel="noopener">Reçu</a>` : ''}</td>
      </tr>`).join('')}</tbody></table>`;
  } catch (e) { $('#payWrap').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

/* ===================== Divers ===================== */
$('#searchInput').addEventListener('input', e => { state.query = e.target.value; if (state.section==='catalogue') loadCatalogue(); });
$('#menuBtn').onclick = () => { $('#sidebar').classList.add('open'); $('#backdrop').classList.add('show'); };
$('#backdrop').onclick = () => { $('#sidebar').classList.remove('open'); $('#backdrop').classList.remove('show'); };

let toastT;
function toast(msg, err) { const t=$('#toast'); t.textContent=msg; t.className='toast show'+(err?' err':''); clearTimeout(toastT); toastT=setTimeout(()=>t.className='toast'+(err?' err':''),2600); }

/* ===================== Démarrage ===================== */
(async function init() {
  try { const { user } = await api('/auth/me'); if (user) { ME = user; return enterApp(); } } catch (e) {}
  // non connecté : afficher l'écran d'authentification
})();
