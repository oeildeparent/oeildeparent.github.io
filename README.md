# Œil de Parent by ProCampus

Plateforme de révision du primaire au Burkina Faso (petite, moyenne et grande section, CP1, CP2, CE1, CE2, CM1 et CM2, jusqu'au CEP), avec le suivi des parents. Un produit Pro Campus.

**Adresse de l'application :** https://igbcenter-boop.github.io/oeil-de-parent/

## Les classes

Chaque enfant est inscrit dans une classe (PS, MS, GS, CP1, CP2, CE1, CE2, CM1 ou CM2), choisie à sa création et modifiable dans l'espace parents. Il ne voit que les matières de sa classe. Les fichiers d'une classe autre que le CM2 s'appellent `matieres/<classe>-<matière>.js` (par exemple `matieres/cm1-sciences.js`).

## Les matières du CM2

| Groupe | Matières |
|---|---|
| Éveil | Sciences d'observation, Histoire, Géographie, Éducation civique et morale, TIC |
| Français | Grammaire, Conjugaison, Orthographe, Vocabulaire, Expression écrite et orale |
| Mathématiques | Arithmétique, Géométrie, Système métrique |

**Un seul code d'activation ouvre toutes les matières.** Le parent paie une fois et son enfant a accès à tout.

Une matière n'apparaît comme disponible que lorsque son fichier existe dans `matieres/`.

## Ce que contient l'application

- Un seul compte parent (mot de passe et code secret) et une seule liste d'enfants pour toutes les matières.
- Pour chaque leçon : le cours lu par Madame Kaboré, trois façons de réviser avec les cartes, et des exercices interactifs (choix, vrai ou faux, intrus, remettre dans l'ordre, relier, glisser et ranger, mots à emboîter, réponse écrite, dictée). Les questions changent à chaque passage.
- Réponse avec la voix (bouton micro) pour les questions de cours, les QCM, le vrai ou faux et les calculs ; jamais pour la dictée, l'orthographe et la conjugaison. Réglage dans l'espace parents. Nécessite internet.
- Un examen blanc noté sur 20 dans chaque matière : questions de cours à rédiger, puis exercices et problèmes.
- Un espace parents avec le bilan de chaque enfant, matière par matière.
- Une activation par téléphone : un seul code ouvre toutes les matières, et il ne fonctionne que sur le téléphone pour lequel il a été créé.
- Installable sur le téléphone et utilisable sans connexion.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Le moteur commun à toutes les matières |
| `matieres/catalogue.js` | La liste des matières, leurs couleurs et leurs codes produit |
| `matieres/<matière>.js` | Les leçons et exercices d'une matière |
| `manifest.webmanifest` | Nom et icônes pour l'installation sur le téléphone |
| `sw.js` | Fonctionnement sans connexion et mises à jour |
| `icon-192.png`, `icon-512.png` | Icônes de l'application |

## Codes d'activation

Un code par classe : il ouvre toutes les matières de cette classe, sur un seul téléphone. Le code est la signature, par la clé privée de Pro Campus, du texte `PRODUIT|code du téléphone` :

| Classe | Produit à signer | Exemple |
|---|---|---|
| CM2 | `PCPACK` | `PCPACK|PC-ABCDE-FGHJK` |
| CM1 | `PCCM1` | `PCCM1|PC-ABCDE-FGHJK` |
| CE2 | `PCCE2` | `PCCE2|PC-ABCDE-FGHJK` |
| Petite section | `PCPS` | `PCPS|PC-ABCDE-FGHJK` |
| Moyenne section | `PCMS` | `PCMS|PC-ABCDE-FGHJK` |
| Grande section | `PCGS` | `PCGS|PC-ABCDE-FGHJK` |
| CP1 | `PCCP1` | `PCCP1|PC-ABCDE-FGHJK` |
| CP2 | `PCCP2` | `PCCP2|PC-ABCDE-FGHJK` |
| CE1 | `PCCE1` | `PCCE1|PC-ABCDE-FGHJK` |

Pour le CM2, les codes déjà vendus restent valables (`PCCM2|…` pour les Sciences, et les éventuels codes par matière `PCHIST|…`, etc.) : ils ouvrent tout le CM2, mais pas les autres classes.

Le générateur de codes d'activation est un outil privé de Pro Campus : il ne doit jamais être déposé dans ce dépôt.

## Mettre à jour

Après chaque changement, changer aussi le nom de version dans `sw.js` (ligne `const CACHE = ...`) et `APP_VERSION` dans `matieres/catalogue.js`, pour que les téléphones reçoivent la nouvelle version.

Une classe n'apparaît dans l'application que lorsqu'au moins une de ses matières est prête. En préscolaire et au CP, chaque question a un bouton « Écouter la question » : Madame Kaboré lit la question et les réponses aux enfants qui ne lisent pas encore.


## Espace d'administration et base en ligne

- `admin.html` : espace d'administration (codes d'activation, registre des ventes, activations, suspensions, annonces). Il ne contient aucune clé privée : la clé est importée une fois depuis le générateur et chiffrée avec le mot de passe administrateur dans le navigateur.
- `en-ligne.js` : liaison de l'application avec la base Supabase (signalement des activations, suspensions, annonces). **Ne pas retirer** la ligne `<script src="en-ligne.js" defer></script>` à la fin de `index.html`.
- Base Supabase : projet `nrssemwtkaaxpuwsdqyd`. Tables `admins`, `sales`, `activations`, `revoked`, `announcements`, protégées par RLS. Seule la clé publique (« publishable ») figure dans le code.

## Correction d'un devoir en photo (IA)

- Écran `#/corriger` : le parent photographie le cahier (jusqu'à 4 photos, réduites à 1600 px), choisit la matière, puis « Corriger avec l'IA ».
- Les photos partent vers la fonction Supabase `corriger-devoir` (`supabase/functions/corriger-devoir/index.ts`), qui :
  vérifie la licence de la classe (même clé publique que l'application), refuse les téléphones suspendus,
  limite à `CORRECTIONS_PAR_JOUR` (5 par défaut) par téléphone et par jour, appelle OpenRouter (modèle `OPENROUTER_MODEL`, par défaut `google/gemini-2.5-flash`), et ne garde aucune photo.
- Résultat gardé dans le téléphone (`enfant.ia`, 20 dernières corrections) : correction exercice par exercice, points faibles reliés aux leçons de l'application, exercices d'entraînement, conseils au parent. Les points faibles apparaissent aussi dans « Points à travailler » (`#/lacunes`).
- Installation : lancer `supabase/correction_photo.sql`, déployer la fonction `corriger-devoir` avec « Verify JWT » désactivé, créer le secret `OPENROUTER_API_KEY`.
