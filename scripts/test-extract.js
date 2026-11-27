import { extractFromText, findParticipants, toItems, analyzeText } from '../lib/extract.js';
import { makeSeed } from '../lib/seed.js';

const seed = makeSeed();
const text = seed.reports[0].text;

console.log('--- ITEMS ---');
for (const it of toItems(text)) console.log(JSON.stringify({ l: it.line, s: it.section, t: it.text.slice(0, 80), spk: it.speaker }));

console.log('\n--- PARTICIPANTS ---', findParticipants(text, seed.members).map((m) => m.name));

console.log('\n--- CANDIDATES ---');
const cands = extractFromText(text, { members: seed.members, versions: seed.versions, existing: seed.stories });
for (const c of cands) {
  console.log(
    `${c.confidence.toFixed(2)} | ${c.title} | ${c.assigneeNames.join(',') || '-'} | ${c.versionName || '-'} | ${c.priority} | ${c.due || '-'} | ${c.cues.join(',')}`
  );
}
console.log('\ntotal:', cands.length);

/* --- Assertions (utilisees par la CI) --- */
const failures = [];
const titles = cands.map((c) => c.title);
const check = (label, ok) => {
  if (!ok) failures.push(label);
};

check('11 candidats attendus', cands.length === 11);
check('« Finaliser l’écran d’inscription » present', titles.some((t) => /finaliser l'ecran d'inscription/i.test(t)));
check('« Ajouter l’export CSV » present', titles.some((t) => /export csv/i.test(t)));
check('aucune décision transformée en US', !titles.some((t) => /demo client|budget/i.test(t)));

const thomas = cands.find((c) => /finaliser l'ecran d'inscription/i.test(c.title));
check('Thomas assigné à l’écran d’inscription', thomas?.assigneeNames?.includes('Thomas Bernard'));
check('échéance vendredi détectée', /vendredi/i.test(thomas?.due || ''));

const exportCsv = cands.find((c) => /export csv/i.test(c.title));
check('export CSV en v2', /v2/i.test(exportCsv?.versionName || ''));
check('export CSV en priorité basse', exportCsv?.priority === 'low');

const urgent = cands.find((c) => /bug d'affichage du header/i.test(c.title));
check('bug header en priorité haute', urgent?.priority === 'high');

const participants = findParticipants(text, seed.members).map((m) => m.name);
check('4 participants detectes', participants.length === 4);

/* --- Tableaux : l'en-tete donne le sens des colonnes ------------------ */
const tableDoc = `| Action | Responsable | Description | Échéance |
|---|---|---|---|
| Pouvoir filtrer le backlog par tag | Marie | Le filtre doit être multi-sélection. | vendredi |
| Exporter le backlog en CSV | Thomas | Colonnes : clé, titre, statut. | |
`;
const tableCands = analyzeText(tableDoc, { members: seed.members, versions: seed.versions, existing: [] }).candidates;
const filtre = tableCands.find((c) => /filtrer le backlog par tag/i.test(c.title));
check('tableau : deux actions extraites', tableCands.length === 2);
check('tableau : la colonne Action porte le titre', Boolean(filtre) && !/multi-sélection/i.test(filtre.title));
check('tableau : la colonne Description remplit description', /multi-sélection/i.test(filtre?.description || ''));
check('tableau : le responsable est lu dans sa colonne', Boolean(filtre?.assigneeNames?.includes('Marie Lefèvre')));
check('tableau : l’échéance est lue dans sa colonne', /vendredi/i.test(filtre?.due || ''));
const exportTable = tableCands.find((c) => /exporter le backlog/i.test(c.title));
check('tableau : description lue quand la cellule Description est remplie', /Colonnes/i.test(exportTable?.description || ''));
check('tableau : une cellule Échéance vide ne décale pas les colonnes', Boolean(exportTable?.assigneeNames?.includes('Thomas Bernard')));

const sparseDoc = `| Action | Description |
|---|---|
| Ajouter un bouton de déconnexion | |
`;
const sparseCands = analyzeText(sparseDoc, { members: seed.members, versions: seed.versions, existing: [] }).candidates;
check('tableau : une ligne à cellule unique n’est pas perdue', sparseCands.length === 1);
check('tableau : son action devient le titre', /bouton de déconnexion/i.test(sparseCands[0]?.title || ''));

/* --- Description portee par une ligne dediee ------------------------- */
const descDoc = `- En tant que client, je veux payer par carte afin d'activer mon compte.
  Description : paiement 3D Secure obligatoire.
`;
const descCands = analyzeText(descDoc, { members: seed.members, versions: seed.versions, existing: [] }).candidates;
check('description dédiée : une seule US', descCands.length === 1);
check('description dédiée : reprise dans description', /3D Secure/i.test(descCands[0]?.description || ''));
check('description dédiée : pas promue en US', !/3D Secure/i.test(descCands[0]?.title || ''));

/* --- Elision « afin d'… » (d'activer, d'exporter) -------------------- */
check('« afin d’activer » : titre sans le bénéfice', descCands[0]?.title === 'Payer par carte');
check('« afin d’activer » : bénéfice dans soThat', /activer mon compte/i.test(descCands[0]?.soThat || ''));

/* --- Aucune US inventee a partir d'une action ------------------------ */
// « Marie doit finaliser l'ecran » est une action : le metier de Marie n'est pas
// un persona, et l'outil ne doit pas ecrire « je veux » a sa place.
const actionDoc = `- Marie doit brancher l'API de paiement avant vendredi.
- Karim doit preparer les maquettes de la page d'accueil afin de lancer les tests.
`;
const actionCands = analyzeText(actionDoc, { members: seed.members, versions: seed.versions, existing: [] }).candidates;
const brancher = actionCands.find((c) => /brancher l'api de paiement/i.test(c.title));
check('action : pas de persona invente', brancher?.asA === '');
check('action : pas de « je veux » invente', brancher?.iWant === '');
check('action : le titre reste l’action', /^Brancher l'API de paiement$/i.test(brancher?.title || ''));

const maquettes = actionCands.find((c) => /maquettes/i.test(c.title));
check('action : le bénéfice formulé remplit soThat', /lancer les tests/i.test(maquettes?.soThat || ''));
check('action : le bénéfice sort du titre', !/afin de/i.test(maquettes?.title || ''));

// Une US deja redigee dans le CR garde ses trois champs.
const explicitUs = descCands.find((c) => /payer par carte/i.test(c.title));
check('US explicite : persona de la source conservé', explicitUs?.asA === 'client');
check('US explicite : « je veux » de la source conservé', /payer par carte/i.test(explicitUs?.iWant || ''));

if (failures.length) {
  console.error(`\n${failures.length} échec(s) :`);
  for (const f of failures) console.error(' -', f);
  process.exitCode = 1;
} else {
  console.log('OK — extraction conforme.');
}
