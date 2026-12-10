# SCANNER MÉDIATHÈQUE

Application web pour l'inventaire rapide d'une médiathèque via reconnaissance d'image et code-barres.

![Version](https://img.shields.io/badge/version-1.0.0-blue)
![License](https://img.shields.io/badge/license-MIT-green)

---

## 🎯 Objectif

Faciliter l'inventaire d'une médiathèque en permettant de :
1. Photographier ou importer la couverture d'un livre/boîte de jeu
2. Analyser automatiquement les informations
3. Rechercher les données complémentaires
4. Corriger manuellement si nécessaire
5. Envoyer directement dans Grist

---

## 📋 Fonctionnalités

### Phase 1 (Actuelle) : Interface de base
- ✅ Sélection du type d'article (livre/jeu)
- ✅ Capture ou import d'image
- ✅ Affichage d'une fiche modifiable
- ✅ Champs : Titre, Auteur, Édition, Âge
- ✅ Interface responsive (desktop & mobile)
- ✅ Thème violet moderne

### Phase 2 : Reconnaissance (À implémenter)
- Analyse d'image par IA
- Support codes-barres ISBN/EAN
- Recherche dans bases de données

### Intégration Grist
- Enregistrement dans la table configurée de Grist numérique.gouv.fr
- Clé API configurée côté serveur

---

## 🚀 Démarrage rapide

### Prérequis
- Un navigateur moderne (Chrome, Firefox, Safari, Edge)
- Pour l'hébergement : compte Cloudflare Pages

### Installation locale

1. **Cloner ou télécharger le projet**
   ```bash
   git clone <repository-url>
   cd Scanner_Mediatheque
   ```

2. **Lancer un serveur local**

   **Option A : Avec Python 3**
   ```bash
   python -m http.server 8000
   ```

   **Option B : Avec Node.js**
   ```bash
   npx http-server
   ```

   **Option C : Avec PHP**
   ```bash
   php -S localhost:8000
   ```

3. **Ouvrir dans le navigateur**
   ```
   http://localhost:8000
   ```

---

## 📁 Architecture du projet

```
Scanner_Mediatheque/
├── index.html                 # Page principale
│
├── css/
│   ├── style.css             # Styles principaux
│   └── responsive.css        # Styles responsifs
│
├── js/
│   ├── app.js                # Logique principale
│   ├── ui/                   # (Futur) Composants UI
│   ├── image/                # (Futur) Traitement d'image
│   ├── data/                 # (Futur) Recherche de données
│   └── api/                  # (Futur) Appels API
│
├── functions/                # Cloudflare Pages Functions
│   ├── analyze-image.js      # Analyse d'image (clés secrètes)
│   ├── search-data.js        # Recherche de données
│   └── api/
│       └── save-to-grist.js  # Enregistrement Grist
│
├── config/
│   ├── constants.js          # Configuration partagée
│   └── example.env           # Exemple de configuration
│
└── README.md                 # Cette documentation
```

---

## 🎨 Interface utilisateur

### Écrans disponibles

1. **Écran de démarrage** : Choix livre ou jeu
2. **Écran de capture** : Saisie ou scan de l'ISBN, import ou prise de photo
3. **Écran de traitement** : Recherche bibliographique ou analyse automatique de la photo
4. **Écran de résultats** : Édition des données
5. **Écran de succès** : Confirmation d'envoi
6. **Écran d'erreur** : Gestion des erreurs

### Design

- **Couleur primaire** : Violet (#7c3aed)
- **Style** : Moderne et épuré
- **Boutons** : Larges (60px min) pour usage rapide
- **Responsive** : Mobile-first, adapté à tous les appareils

---

## 🔐 Sécurité

### Clés secrètes

**IMPORTANT** : Les clés secrètes ne doivent JAMAIS être dans le code client.

- ✅ Clés API stockées en variables d'environnement Cloudflare
- ✅ Endpoints sécurisés côté serveur (Cloudflare Pages Functions)
- ✅ Aucune clé exposée en JavaScript navigateur

### Configuration

1. Pour tester avec Cloudflare Pages en local, créer un fichier `.dev.vars` (ne pas commiter)
   ```env
   GRIST_API_KEY=votre_clé
   GRIST_DOC_ID=id_document
   GRIST_TABLE_ID=id_table
   ```

2. Lancer `npx wrangler pages dev .` pour utiliser les fonctions localement.
   Le serveur Python statique ne prend pas en charge l'envoi vers Grist.

3. Configurer les variables d'environnement Cloudflare
   - Console Cloudflare → Pages → Paramètres → Variables d'environnement

---

## 🔧 Configuration Cloudflare Pages

### 1. Déployer le projet

```bash
# Installer Wrangler
npm install -g wrangler

# Authentifier
wrangler login

# Déployer
wrangler pages deploy . --project-name=scanner-mediatheque
```

### 2. Configurer les variables d'environnement

Dans le dashboard Cloudflare :
1. Pages → scanner-mediatheque → Paramètres → Variables d'environnement
2. Ajouter pour **production** :
   - `GRIST_API_KEY`
   - `GRIST_DOC_ID`
   - `GRIST_TABLE_ID`
   - `GAMEUPC_API_KEY` (clé GameUPC, secret ; facultative si l'API l'accepte sans clé)
   - `BGG_API_TOKEN` (jeton d'application BoardGameGeek, secret ; sans lui, seul le titre est trouvé ; sert aussi à proposer le titre français via `versions=1`, résultat mis en cache 7 jours)
   - `TAVILY_API_KEY` (clé Tavily Search API, secret, facultative : une seule recherche Web par EAN (`basic`, 5 résultats max) quand BGG ne fournit pas le titre français ; un titre n'est retenu que si 2 domaines différents concordent, résultat mis en cache 30 jours, y compris négatif)
   - Colonne Grist `Titre_original` (texte) à créer dans la table pour conserver le titre original des jeux
   - Colonne Grist `Armoire` (texte) à créer dans la table pour enregistrer le numéro d'armoire facultatif des jeux
   - `GAMEUPC_BASE_URL` (optionnel, défaut `https://api.gameupc.com/v1`)
   - `GOOGLE_VISION_API_KEY` (optionnel)
   - etc.

### 3. Endpoints API

- POST `/api/analyze-image` : Analyse d'image
- POST `/api/search-data` : Recherche de données
- POST `/api/save-to-grist` : Enregistrement
- GET `/api/lookup-game?ean=<EAN-13>` : Recherche d'un jeu (GameUPC puis BoardGameGeek)

---

## 📡 Intégration API (À faire)

### 1. Reconnaissance d'image

Options disponibles :
- **Google Vision API** (recommandé)
- **Claude (Anthropic)**
- **OpenAI GPT-4V**

Implémentation dans `functions/analyze-image.js`

### 2. Recherche de données

#### Livres
- OpenLibrary API (gratuit)
- Google Books API (gratuit)
- ISBN API

#### Jeux
- Board Game Geek API (gratuit)
- Ludopedia

Implémentation dans `functions/search-data.js`

### 3. Enregistrement Grist

La fonction `functions/api/save-to-grist.js` enregistre dans l'instance
`https://grist.numerique.gouv.fr`, avec les variables `GRIST_DOC_ID`,
`GRIST_TABLE_ID` et `GRIST_API_KEY`. Utiliser l'identifiant technique de la
table « IMPORT SCANNER » (visible dans les données brutes Grist), pas
nécessairement le nom de la page. La clé doit avoir accès en écriture au document.

Les colonnes utilisées sont `categorie` (`livre` ou `jeu`), `Titre`, `Auteur`,
`Edition` et `Age`. L'âge est un nombre ou une valeur vide. Vérifier que ces
noms correspondent aux identifiants techniques des colonnes Grist.
Le bouton confirme uniquement les enregistrements acceptés par Grist ; en cas
de réponse incertaine, vérifier la table avant de réessayer pour éviter un doublon.

La fonction ne contrôle pas l'identité des utilisateurs de l'application :
protéger l'accès au site ou à cet endpoint avant de l'exposer publiquement.

---

## 🧪 Développement

### Workflow local

1. Modifier les fichiers
2. Rafraîchir le navigateur (F5)
3. Vérifier la console (F12) pour les erreurs

### Tester la navigation

- Cliquer sur "LIVRE" ou "JEU"
- Saisir ou scanner un ISBN valide et vérifier que la fiche est complétée si le livre est trouvé
- Importer ou prendre une photo et vérifier que l'analyse démarre automatiquement
- Pour un jeu, saisir un EAN-13 valide puis remplir la fiche manuellement : la recherche par EAN n'est pas encore implémentée

### Mode débogage

Ouvrir la Console JavaScript (F12) pour :
- Voir les logs
- Vérifier l'état de l'application
- Tester les fonctions

---

## 📝 Notes importantes

### Données Grist

L'ID du document, l'ID technique de la table et la clé API doivent être
configurés côté serveur avant le premier enregistrement.

### Champs obligatoires

- **Titre** : Obligatoire (validation avant envoi)
- **Auteur** : Optionnel
- **Édition** : Optionnel
- **Âge** : Optionnel

### Code-barres

- **Livre** : ISBN (optionnel)
- **Jeu** : EAN (optionnel)

---

## 🐛 Dépannage

### L'application ne charge pas
- Vérifier que le serveur est actif
- Vérifier l'URL (http://localhost:8000)
- Vérifier la console pour les erreurs JavaScript

### L'image n'apparaît pas
- Vérifier que le fichier est valide (JPG, PNG)
- Vérifier les permissions du navigateur
- Consola → Network pour voir les requêtes

### Les Cloudflare Functions ne fonctionnent pas
- Vérifier que Wrangler est installé
- Vérifier les variables d'environnement
- Consulter les logs Cloudflare

---

## 📚 Documentation Utile

- [Cloudflare Pages](https://developers.cloudflare.com/pages/)
- [Cloudflare Functions](https://developers.cloudflare.com/pages/platform/functions/)
- [Grist API](https://support.getgrist.com/api/)
- [Google Vision API](https://cloud.google.com/vision/docs)
- [OpenLibrary API](https://openlibrary.org/developers/api)
- [Board Game Geek API](https://boardgamegeek.com/wiki/page/BGG_XML_API2)

---

## 👨‍💻 Auteur

Créé pour faciliter l'inventaire des médiathèques.

---

## 📄 Licence

MIT - Libre d'utilisation

---

## 🗺️ Feuille de route

- [x] Interface de base
- [x] Navigation entre écrans
- [x] Gestion d'images
- [x] Formulaire éditable
- [ ] Reconnaissance d'image (IA)
- [ ] Recherche de données (APIs)
- [x] Intégration Grist (configuration serveur requise)
- [ ] Support des codes-barres
- [ ] Offline mode
- [ ] Progressive Web App (PWA)

---

## 💬 Support

Pour toute question, consulter :
1. La documentation Cloudflare
2. Les commentaires dans le code
3. Les fichiers d'exemple de configuration

---

**Dernière mise à jour** : 30 novembre 2024
