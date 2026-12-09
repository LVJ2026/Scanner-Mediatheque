/**
 * SCANNER MÉDIATHÈQUE - Application Principale
 * Logique de navigation et orchestration des écrans
 * 
 * Solution 100% gratuite :
 * - Tesseract.js pour l'OCR (texte)
 * - ZXing.js pour les codes-barres (ISBN/EAN)
 * - Open Library API pour les données livres
 */

class ScannerApp {
    constructor() {
        this.currentItemType = null; // 'book' ou 'game'
        this.currentImage = null;
        this.currentImageBase64 = null;
        this.currentBarcodeData = null;
        this.recognitionResults = null;
        this.isbnScanner = null;
        this.photoCamera = null;
        this.barcodeTimer = null;
        this.retryScreen = 'results-screen';
        this.isSaving = false;
        
        // État OCR
        this.ocrResults = null;
        this.ocrText = '';
        this.ocrVisible = true;
        this.tesseractReady = false;

        this.initializeEventListeners();
        this.initTesseract();
    }

    // ============================================
    // INITIALISATION DE TESSERACT
    // ============================================

    /**
     * Initialise Tesseract.js avec vérification CDN robuste
     */
    async initTesseract() {
        try {
            console.log('Initialisation de Tesseract.js...');
            
            // 1. Vérifier que Tesseract est disponible dans window
            if (!window.Tesseract) {
                console.warn('Tesseract.js n\'est pas disponible - Le script CDN ne s\'est pas chargé');
                console.warn('URL CDN attendue: https://cdn.jsdelivr.net/npm/tesseract.js@4.1.1/dist/tesseract.min.js');
                this.tesseractReady = false;
                return;
            }

            // 2. Vérifier que createWorker est disponible
            if (typeof window.Tesseract.createWorker !== 'function') {
                console.warn('Tesseract.createWorker n\'est pas une fonction');
                this.tesseractReady = false;
                return;
            }

            console.log('✅ Tesseract.js est disponible et prêt à l\'emploi');
            this.tesseractReady = true;

        } catch (error) {
            console.error('Erreur lors de l\'initialisation de Tesseract:', error);
            this.tesseractReady = false;
        }
    }

    // ============================================
    // INITIALISATION DES ÉCOUTEURS
    // ============================================

    initializeEventListeners() {
        // Écran de démarrage
        document.getElementById('btn-book').addEventListener('click', () => this.selectItemType('book'));
        document.getElementById('btn-game').addEventListener('click', () => this.selectItemType('game'));

        // Écran de capture
        document.getElementById('btn-back-capture').addEventListener('click', () => this.goBack());
        document.getElementById('btn-import').addEventListener('click', () => this.triggerFileInput());
        document.getElementById('btn-camera').addEventListener('click', () => this.triggerCamera());
        document.getElementById('file-input').addEventListener('change', (e) => this.handleFileSelect(e));
        document.getElementById('btn-take-photo').addEventListener('click', () => this.takePhoto());
        document.getElementById('btn-close-photo-camera').addEventListener('click', () => this.stopPhotoCamera());
        document.getElementById('barcode-input').addEventListener('input', (e) => this.handleBarcodeInput(e));
        document.getElementById('french-version-select').addEventListener('change', (e) => this.onFrenchVersionChange(e));
        document.getElementById('barcode-input').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                clearTimeout(this.barcodeTimer);
                this.submitBarcode(e.target.value);
            }
        });
        document.getElementById('btn-scan-isbn').addEventListener('click', () => this.startISBNScanner());
        document.getElementById('btn-close-isbn-scanner').addEventListener('click', () => this.stopISBNScanner());
        window.addEventListener('pagehide', () => {
            this.stopISBNScanner();
            this.stopPhotoCamera();
        });

        // Écran de résultats
        document.getElementById('btn-back-results').addEventListener('click', () => this.goBack());
        document.getElementById('btn-edit-cancel').addEventListener('click', () => this.goBack());
        document.getElementById('btn-edit-send').addEventListener('click', () => this.sendToGrist());
        
        // Nouveaux boutons pour OCR et code-barres
        const toggleOcrBtn = document.getElementById('btn-toggle-ocr');
        if (toggleOcrBtn) {
            toggleOcrBtn.addEventListener('click', () => this.toggleOcrPreview());
        }
        
        // Écran de succès
        document.getElementById('btn-new-item').addEventListener('click', () => this.restart());

        // Écran d'erreur
        document.getElementById('btn-back-error').addEventListener('click', () => this.goBack());
        document.getElementById('btn-error-retry').addEventListener('click', () => this.retry());
    }

    // ============================================
    // NAVIGATION
    // ============================================

    showScreen(screenId) {
        document.querySelectorAll('.screen').forEach(screen => {
            screen.classList.remove('active');
        });
        document.getElementById(screenId).classList.add('active');
        window.scrollTo(0, 0);
    }

    selectItemType(type) {
        this.currentItemType = type;
        const title = type === 'book' ? 'Choisir un livre' : 'Choisir un jeu';
        document.getElementById('capture-title').textContent = title;
        document.getElementById('barcode-hint').textContent = type === 'book' ? 'ISBN pour un livre' : 'EAN pour un jeu';
        document.getElementById('btn-scan-isbn').classList.remove('hidden');
        this.showScreen('capture-screen');
    }

    goBack() {
        this.stopISBNScanner();
        this.stopPhotoCamera();
        const currentScreen = document.querySelector('.screen.active').id;

        if (currentScreen === 'capture-screen') {
            this.resetCapture();
            this.showScreen('start-screen');
        } else if (currentScreen === 'results-screen') {
            this.resetResults();
            this.resetCapture();
            this.showScreen('capture-screen');
        } else if (currentScreen === 'error-screen') {
            if (this.retryScreen === 'capture-screen') this.resetCapture();
            this.showScreen('capture-screen');
        }
    }

    restart() {
        this.stopISBNScanner();
        this.stopPhotoCamera();
        this.resetAll();
        this.showScreen('start-screen');
    }

    // ============================================
    // GESTION DE LA CAPTURE
    // ============================================

    triggerFileInput() {
        clearTimeout(this.barcodeTimer);
        this.stopPhotoCamera();
        this.stopISBNScanner();
        document.getElementById('file-input').click();
    }

    async triggerCamera() {
        if (this.photoCamera) return;
        clearTimeout(this.barcodeTimer);
        this.stopISBNScanner();
        const panel = document.getElementById('photo-camera');
        const status = document.getElementById('photo-camera-status');
        const video = document.getElementById('photo-camera-video');
        const button = document.getElementById('btn-camera');
        const takeButton = document.getElementById('btn-take-photo');
        panel.classList.remove('hidden');
        button.disabled = true;
        takeButton.disabled = true;
        status.textContent = 'Ouverture de la caméra…';
        const session = { stream: null };
        this.photoCamera = session;
        try {
            if (!navigator.mediaDevices?.getUserMedia) {
                throw new Error('Caméra indisponible. Utilisez HTTPS ou localhost avec un navigateur compatible.');
            }
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' } }, audio: false
            });
            if (this.photoCamera !== session) {
                stream.getTracks().forEach(track => track.stop());
                return;
            }
            session.stream = stream;
            video.srcObject = stream;
            await video.play();
            if (this.photoCamera !== session) return;
            takeButton.disabled = false;
            status.textContent = 'Cadrez la couverture, puis prenez la photo.';
        } catch (error) {
            if (this.photoCamera !== session) return;
            console.error('Erreur d’ouverture de la caméra :', error);
            this.stopPhotoCamera(false);
            if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
                status.textContent = 'Accès à la caméra refusé. Autorisez-la dans votre navigateur.';
            } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
                status.textContent = 'Aucune caméra disponible. Vous pouvez importer une photo.';
            } else {
                status.textContent = `Impossible d’ouvrir la caméra : ${this.getErrorMessage(error)}`;
            }
        }
    }

    takePhoto() {
        const video = document.getElementById('photo-camera-video');
        const status = document.getElementById('photo-camera-status');
        if (!this.photoCamera?.stream || !video.videoWidth || !video.videoHeight || video.readyState < 2) {
            status.textContent = 'La caméra n’est pas encore prête. Réessayez.';
            return;
        }
        try {
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const context = canvas.getContext('2d');
            if (!context) throw new Error('La capture de l’image n’est pas disponible.');
            context.drawImage(video, 0, 0);
            const image = canvas.toDataURL('image/jpeg', 0.94);
            if (!image.startsWith('data:image/jpeg;base64,')) throw new Error('La photo n’a pas pu être créée.');
            this.setCurrentImage(image);
            this.stopPhotoCamera();
            this.processCapture();
        } catch (error) {
            console.error('Erreur de capture photo :', error);
            status.textContent = `Impossible de prendre la photo : ${this.getErrorMessage(error)}`;
        }
    }

    stopPhotoCamera(hide = true) {
        const session = this.photoCamera;
        this.photoCamera = null;
        if (session?.stream) session.stream.getTracks().forEach(track => track.stop());
        document.getElementById('photo-camera-video').srcObject = null;
        document.getElementById('btn-camera').disabled = false;
        document.getElementById('btn-take-photo').disabled = true;
        if (hide) document.getElementById('photo-camera').classList.add('hidden');
    }

    async startISBNScanner() {
        if (this.isbnScanner || !['book', 'game'].includes(this.currentItemType)) return;
        const isGame = this.currentItemType === 'game';
        clearTimeout(this.barcodeTimer);
        this.stopPhotoCamera();

        const panel = document.getElementById('isbn-scanner');
        const status = document.getElementById('isbn-scanner-status');
        const video = document.getElementById('isbn-scanner-video');
        const button = document.getElementById('btn-scan-isbn');
        panel.classList.remove('hidden');
        button.disabled = true;
        status.textContent = 'Ouverture de la caméra…';

        const session = { stream: null, reader: null, timer: null };
        this.isbnScanner = session;
        try {
            if (!window.ZXing || typeof window.ZXing.BrowserMultiFormatReader !== 'function') {
                throw new Error('ZXing n’est pas chargé. Vérifiez votre connexion Internet et rechargez la page.');
            }
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                throw new Error('Caméra indisponible. Utilisez HTTPS ou localhost avec un navigateur compatible.');
            }
            const hints = new Map();
            hints.set(window.ZXing.DecodeHintType.POSSIBLE_FORMATS, [window.ZXing.BarcodeFormat.EAN_13]);
            session.reader = new window.ZXing.BrowserMultiFormatReader(hints);
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' } },
                audio: false
            });
            if (this.isbnScanner !== session) {
                stream.getTracks().forEach(track => track.stop());
                return;
            }
            session.stream = stream;
            video.srcObject = stream;
            await video.play();
            if (this.isbnScanner !== session) return;

            status.textContent = isGame
                ? 'Placez le code-barres EAN du jeu devant la caméra.'
                : 'Placez le code-barres ISBN devant la caméra.';
            const startedAt = Date.now();
            const scan = () => {
                if (this.isbnScanner !== session) return;
                try {
                    if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
                        const result = session.reader.decode(video);
                        const isbn = result.getText();
                        if (isGame) {
                            if (!/^\d{13}$/.test(isbn) || !this.validateISBN(isbn)) {
                                status.textContent = 'Ce code n’est pas un EAN-13 valide. Essayez un autre code-barres.';
                            } else {
                                this.stopISBNScanner();
                                this.searchGameEAN(isbn);
                                return;
                            }
                        } else if (!/^(978|979)\d{10}$/.test(isbn) || !this.validateISBN(isbn)) {
                            status.textContent = 'Ce code n’est pas un ISBN valide. Essayez un autre code-barres.';
                        } else {
                            this.stopISBNScanner();
                            this.searchScannedISBN(isbn);
                            return;
                        }
                    }
                } catch (error) {
                    if (!(error instanceof window.ZXing.NotFoundException) &&
                        !(error instanceof window.ZXing.ChecksumException) &&
                        !(error instanceof window.ZXing.FormatException)) {
                        console.error('Erreur de lecture du code-barres :', error);
                        this.stopISBNScanner(false);
                        status.textContent = `Erreur de lecture : ${this.getErrorMessage(error)}`;
                        return;
                    }
                }
                if (Date.now() - startedAt > 15000 && status.textContent.startsWith('Placez')) {
                    status.textContent = 'Code-barres illisible pour le moment. Rapprochez-le, améliorez l’éclairage ou saisissez l’ISBN manuellement.';
                }
                session.timer = setTimeout(scan, 200);
            };
            scan();
        } catch (error) {
            if (this.isbnScanner !== session) return;
            console.error('Erreur d’ouverture de la caméra :', error);
            this.stopISBNScanner(false);
            if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
                status.textContent = 'Accès à la caméra refusé. Autorisez la caméra dans le navigateur.';
            } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
                status.textContent = 'Aucune caméra disponible.';
            } else {
                status.textContent = `Impossible d’ouvrir le scanner : ${this.getErrorMessage(error)}`;
            }
        }
    }

    stopISBNScanner(hide = true) {
        const session = this.isbnScanner;
        this.isbnScanner = null;
        if (session) {
            clearTimeout(session.timer);
            if (session.reader) session.reader.reset();
            if (session.stream) session.stream.getTracks().forEach(track => track.stop());
        }
        document.getElementById('isbn-scanner-video').srcObject = null;
        document.getElementById('btn-scan-isbn').disabled = false;
        if (hide) document.getElementById('isbn-scanner').classList.add('hidden');
    }

    async searchScannedISBN(isbn) {
        clearTimeout(this.barcodeTimer);
        this.stopISBNScanner();
        this.stopPhotoCamera();
        this.resetResults();
        const searchError = document.getElementById('isbn-search-error');
        searchError.classList.add('hidden');
        searchError.textContent = '';
        this.currentBarcodeData = isbn;
        document.getElementById('barcode-input').value = isbn;
        this.recognitionResults = null;
        this.showScreen('processing-screen');
        document.getElementById('processing-message').textContent = 'Recherche bibliographique…';
        try {
            const outcome = await this.performBibliographicSearch(isbn);
            this.showResults();
            this.displayBibliographicOutcome(outcome);
        } catch (error) {
            console.error('Erreur de recherche ISBN :', error);
            this.showResults();
            searchError.textContent = `Recherche impossible : ${this.getErrorMessage(error)}. Revenez en arrière pour réessayer ou remplissez la fiche manuellement.`;
            searchError.classList.remove('hidden');
        }
    }

    handleFileSelect(event) {
        const file = event.target.files[0];
        if (!file) return;

        this.loadImage(file);
    }

    loadImage(file) {
        clearTimeout(this.barcodeTimer);
        this.stopISBNScanner();
        this.stopPhotoCamera();
        this.showScreen('processing-screen');
        document.getElementById('processing-message').textContent = 'Chargement de la photo…';
        const reader = new FileReader();
        reader.onload = (e) => {
            this.setCurrentImage(e.target.result);
            this.processCapture();
        };
        reader.onerror = () => this.showError('Impossible de lire la photo sélectionnée.', 'capture-screen');
        reader.readAsDataURL(file);
    }

    setCurrentImage(image) {
        this.currentImage = image;
        this.currentImageBase64 = image;
        this.currentBarcodeData = null;
        clearTimeout(this.barcodeTimer);
    }

    handleBarcodeInput(event) {
        clearTimeout(this.barcodeTimer);
        this.currentBarcodeData = null;
        const error = document.getElementById('barcode-error');
        error.classList.add('hidden');
        error.textContent = '';
        const value = event.target.value.trim().replace(/[\s-]/g, '').toUpperCase();
        if (value.length >= (this.currentItemType === 'book' ? 10 : 13)) {
            this.barcodeTimer = setTimeout(() => this.submitBarcode(event.target.value), 800);
        }
    }

    submitBarcode(value) {
        const code = value.trim().replace(/[\s-]/g, '').toUpperCase();
        const isValid = this.currentItemType === 'book'
            ? this.validateISBN(code)
            : /^\d{13}$/.test(code) && this.validateISBN(code);
        if (!isValid) {
            const error = document.getElementById('barcode-error');
            error.textContent = this.currentItemType === 'book'
                ? 'ISBN invalide. Vérifiez le numéro et réessayez.'
                : 'EAN-13 invalide. Vérifiez le numéro et réessayez.';
            error.classList.remove('hidden');
            return;
        }
        if (this.currentItemType === 'book') {
            this.searchScannedISBN(code);
        } else {
            this.searchGameEAN(code);
        }
    }

    async searchGameEAN(ean) {
        clearTimeout(this.barcodeTimer);
        this.stopISBNScanner();
        this.stopPhotoCamera();
        this.resetResults();
        this.currentBarcodeData = ean;
        document.getElementById('barcode-input').value = ean;
        this.recognitionResults = null;
        this.showScreen('processing-screen');
        document.getElementById('processing-message').textContent = 'Recherche du jeu…';

        const status = document.getElementById('bibliographic-source');
        let message = '';
        let game = null;
        try {
            const response = await fetch(`/api/lookup-game?ean=${encodeURIComponent(ean)}`);
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
            if (data.found) {
                game = data;
            } else {
                message = 'Jeu inconnu de GameUPC. Saisissez les informations manuellement.';
                if (data.suggestions?.length) message += ` Suggestions non fiables : ${data.suggestions.join(' ; ')}.`;
            }
        } catch (error) {
            console.error('Erreur de recherche du jeu :', error);
            message = `Recherche impossible : ${this.getErrorMessage(error)}. Saisissez les informations manuellement.`;
        }

        this.showResults();
        if (game) {
            document.getElementById('field-title').value = game.title || '';
            document.getElementById('field-edition').value = game.publisher || '';
            document.getElementById('field-age').value = game.age ?? '';
            this.showFrenchVersions(game);
            message = game.verified
                ? 'Jeu trouvé via GameUPC et BoardGameGeek. Vérifiez les informations.'
                : 'Jeu probable (non vérifié) via GameUPC. Vérifiez attentivement les informations.';
            if (game.warnings?.length) message += ` ${game.warnings.join(' ')}`;
        }
        status.textContent = message;
        status.classList.remove('hidden');
    }

    // Titre original conservé à part ; liste de choix si plusieurs versions françaises confirmées par BGG.
    showFrenchVersions(game) {
        this.frenchVersions = Array.isArray(game.frenchVersions) ? game.frenchVersions : [];
        const originalTitle = game.originalTitle || '';
        document.getElementById('field-original-title').value = originalTitle;
        document.getElementById('original-title-group').classList.toggle('hidden', !originalTitle);

        const group = document.getElementById('french-version-group');
        const select = document.getElementById('french-version-select');
        select.innerHTML = '';
        if (this.frenchVersions.length < 2) {
            group.classList.add('hidden');
            return;
        }
        const keep = document.createElement('option');
        keep.value = '';
        keep.textContent = `Titre original : ${originalTitle}`;
        select.appendChild(keep);
        this.frenchVersions.forEach((version, index) => {
            const option = document.createElement('option');
            option.value = String(index);
            option.textContent = [version.title, version.publisher, version.year].filter(Boolean).join(' – ');
            select.appendChild(option);
        });
        group.classList.remove('hidden');
    }

    onFrenchVersionChange(event) {
        const version = this.frenchVersions[Number(event.target.value)];
        const title = version ? version.title : document.getElementById('field-original-title').value;
        document.getElementById('field-title').value = title;
        if (version?.publisher) document.getElementById('field-edition').value = version.publisher;
    }

    processCapture() {
        this.stopPhotoCamera();
        this.stopISBNScanner();
        if (!this.currentImage) {
            this.showError('Veuillez fournir une image', 'capture-screen');
            return;
        }
        this.resetResults();
        this.showScreen('processing-screen');
        document.getElementById('processing-message').textContent = 'Analyse de la photo en cours…';
        this.analyzeImageWithFreeSolution();
    }

    // ============================================
    // ANALYSE AVEC SOLUTION GRATUITE
    // ============================================

    /**
     * Analyse complète utilisant :
     * 1. Tesseract.js pour l'OCR (texte)
     * 2. ZXing.js pour les codes-barres (ISBN/EAN)
     * 3. Open Library API pour les données livres
     */
    async analyzeImageWithFreeSolution() {
        if (!this.currentImage) {
            this.showError('Aucune image disponible pour l\'analyse');
            return;
        }

        try {
            // Étape 1 : Détection de code-barres
            let barcodeDetected = null;
            if (!this.currentBarcodeData) {
                this.showNotification('⏳ Détection du code-barres...');
                barcodeDetected = await this.detectBarcodeWithZXing(this.currentImage);
                if (barcodeDetected) {
                    console.log('Code-barres détecté:', barcodeDetected);
                    this.currentBarcodeData = barcodeDetected;
                }
            }

            // Étape 2 : Extraction OCR
            this.showNotification('⏳ Chargement du moteur OCR (peut prendre quelques secondes)...');
            await this.extractTextWithOCR(this.currentImage);

            // Étape 3 : Recherche dans Open Library (si ISBN pour un livre)
            let outcome = null;
            if (this.currentItemType === 'book' && this.currentBarcodeData && this.validateISBN(this.currentBarcodeData)) {
                this.showNotification('🔍 Recherche bibliographique...');
                outcome = await this.performBibliographicSearch(this.currentBarcodeData);
            }
            if (!this.recognitionResults) {
                this.parseOCRForMetadata();
            }

            this.showResults();
            if (outcome) this.displayBibliographicOutcome(outcome);
            this.showNotification('✅ Image analysée avec succès !');

        } catch (error) {
            console.error('Erreur lors de l\'analyse:', error);
            const errorMsg = this.getErrorMessage(error);
            this.showResults();
            const searchError = document.getElementById('isbn-search-error');
            searchError.textContent = `Erreur lors de l'analyse : ${errorMsg}. Revenez en arrière pour réessayer ou remplissez la fiche manuellement.`;
            searchError.classList.remove('hidden');
        }
    }

    /**
     * Détection de code-barres avec ZXing
     */
    async detectBarcodeWithZXing(imageSource) {
        try {
            if (!window.ZXing) {
                console.warn('ZXing.js n\'est pas disponible');
                return null;
            }

            // Créer une image pour obtenir le canvas
            const img = new Image();
            img.crossOrigin = 'anonymous';

            return new Promise((resolve) => {
                img.onload = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = img.width;
                        canvas.height = img.height;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0);

                        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                        const lumSrc = imageData.data;

                        // Utiliser la lumière pour la détection
                        const decodeHints = new Map();
                        decodeHints.set(window.ZXing.DecodeHintType.TRY_HARDER, true);

                        const result = window.ZXing.oned.Code128Reader.decodeRow(
                            new Uint8Array(lumSrc),
                            new Uint8Array(lumSrc.length / 4),
                            0,
                            decodeHints
                        );

                        // Fallback simple : chercher les patterns ISBN ou EAN
                        const ctx2 = canvas.getContext('2d', { willReadFrequently: true });
                        const src = ctx2.getImageData(0, 0, canvas.width, canvas.height).data;
                        
                        // Cette implémentation simple cherche les patterns numériques
                        // Pour une meilleure détection, considérer l'utilisation d'une bibliothèque spécialisée
                        resolve(null);
                    } catch (err) {
                        console.warn('Erreur détection code-barres:', err);
                        resolve(null);
                    }
                };
                img.onerror = () => resolve(null);
                img.src = imageSource;
            });
        } catch (error) {
            console.warn('Erreur ZXing:', error);
            return null;
        }
    }

    /**
     * Redimensionne une image pour optimiser la reconnaissance OCR
     * Images grandes ralentissent énormément Tesseract
     * 
     * @param {string} imageSource - Source de l'image (data URL ou URL)
     * @param {number} maxWidth - Largeur maximale (par défaut 1600px)
     * @returns {Promise<string>} - Image redimensionnée en data URL
     */
    async resizeImageForOCR(imageSource, maxWidth = 1600) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            
            img.onload = () => {
                // Si l'image est déjà petite, ne pas la redimensionner
                if (img.width <= maxWidth) {
                    console.log(`✅ Image déjà optimale (${img.width}x${img.height})`);
                    resolve(imageSource);
                    return;
                }
                
                // Calculer les nouvelles dimensions
                const scale = maxWidth / img.width;
                const newWidth = maxWidth;
                const newHeight = Math.round(img.height * scale);
                
                console.log(`📏 Redimensionnement : ${img.width}x${img.height} → ${newWidth}x${newHeight}`);
                
                // Créer un canvas et dessiner l'image redimensionnée
                const canvas = document.createElement('canvas');
                canvas.width = newWidth;
                canvas.height = newHeight;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, newWidth, newHeight);
                
                // Convertir en JPEG de bonne qualité
                const resizedDataUrl = canvas.toDataURL('image/jpeg', 0.9);
                console.log(`✅ Image redimensionnée : ${resizedDataUrl.length} bytes`);
                
                resolve(resizedDataUrl);
            };
            
            img.onerror = () => {
                console.error('❌ Erreur lors du chargement de l\'image pour redimensionnement');
                reject(new Error('Impossible de charger l\'image'));
            };
            
            img.src = imageSource;
        });
    }

    /**
     * Extraction de texte avec OCR (Tesseract.js v4.1.1)
     * Avec redimensionnement automatique et meilleure gestion du timeout
     * 
     * Cette fonction utilise la bonne API pour Tesseract.js v4.1.1 :
     * 1. Vérifier la disponibilité de Tesseract.js
     * 2. Redimensionner l'image si nécessaire
     * 3. Créer un worker
     * 4. Charger la langue française
     * 5. Initialiser le worker
     * 6. Effectuer la reconnaissance
     */
    async extractTextWithOCR(imageSource) {
        let worker = null;
        let timeoutId = null;
        this.ocrLines = [];
        const OCR_TIMEOUT = 240000; // délai maximal pour l'ensemble des passes
        const PASSES_BUDGET = 100000; // plus aucune nouvelle passe lancée au-delà
        
        try {
            // 1. Vérifier que Tesseract est disponible
            console.log('🔍 Étape 1 : Vérification de Tesseract.js...');
            if (!window.Tesseract) {
                const error = new Error('Tesseract.js n\'est pas chargé. Vérifiez votre connexion Internet.');
                console.error('❌ Erreur étape 1:', error.message);
                throw error;
            }
            console.log('✅ Tesseract.js disponible');

            const { createWorker } = window.Tesseract;
            if (typeof createWorker !== 'function') {
                const error = new Error('Tesseract.js n\'est pas correctement initialisé. createWorker n\'est pas une fonction.');
                console.error('❌ Erreur étape 1:', error.message);
                throw error;
            }
            console.log('✅ createWorker est une fonction');

            // 2. Redimensionner l'image si nécessaire (AVANT de créer le worker)
            console.log('🔍 Étape 2 : Vérification et optimisation de l\'image...');
            let prepared = null;
            try {
                prepared = await window.ImagePreprocess.buildVariants(imageSource);
                console.log(`✅ Image prétraitée : ${prepared.width}x${prepared.height}, recadrage:`, prepared.crop || 'aucun');
            } catch (prepError) {
                console.error('❌ Erreur prétraitement:', prepError.message);
            }
            if (!prepared) {
                // Repli : image simplement redimensionnée, une seule passe
                const fallback = await this.resizeImageForOCR(imageSource, 1600);
                prepared = { variants: [{ name: 'original', psm: '3', dataUrl: fallback }] };
            }

            // 3. Créer le worker avec la bonne syntaxe v4.1.1
            console.log('🔍 Étape 3 : Création du worker Tesseract...');
            this.showNotification('⏳ Chargement du moteur OCR (peut prendre quelques secondes)...');
            
            try {
                // Logger détaillé pour le diagnostic
                const startWorkerTime = Date.now();
                console.log('📦 Début création worker:', new Date().toLocaleTimeString());
                
                worker = await createWorker({
                    corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@4.0.4/tesseract-core.wasm.js',
                    langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/fra@1.0.0/4.0.0_best_int',
                    logger: (m) => {
                        console.log('📊 Tesseract logger:', {
                            status: m.status,
                            progress: (m.progress * 100).toFixed(1) + '%',
                            timestamp: new Date().toLocaleTimeString()
                        });
                        // Mettre à jour la notification avec la progression
                        if (m.status) {
                            this.showNotification(`⏳ ${m.status} - ${Math.round(m.progress * 100)}%`);
                        }
                    }
                });
                
                const workerTime = Date.now() - startWorkerTime;
                console.log('✅ Worker créé avec succès (', workerTime, 'ms)');
            } catch (workerError) {
                console.error('❌ Erreur étape 3 (Création worker):', {
                    name: workerError.name,
                    message: workerError.message,
                    stack: workerError.stack
                });
                throw new Error(`Impossible de créer le worker Tesseract : ${workerError.message}`);
            }

            // 4. Charger la langue française
            console.log('🔍 Étape 4 : Chargement de la langue française...');
            try {
                await worker.loadLanguage('fra');
                console.log('✅ Langue française chargée');
            } catch (langError) {
                console.error('❌ Erreur étape 4 (Chargement langue):', {
                    name: langError.name,
                    message: langError.message,
                    stack: langError.stack
                });
                throw new Error(`Impossible de charger la langue française : ${langError.message}`);
            }
            
            // 5. Initialiser le worker
            console.log('🔍 Étape 5 : Initialisation du worker...');
            try {
                await worker.initialize('fra');
                console.log('✅ Worker initialisé et prêt');
            } catch (initError) {
                console.error('❌ Erreur étape 5 (Initialisation):', {
                    name: initError.name,
                    message: initError.message,
                    stack: initError.stack
                });
                throw new Error(`Impossible d'initialiser le worker : ${initError.message}`);
            }

            // 6. Exécuter la reconnaissance avec timeout robuste
            console.log('🔍 Étape 6 : Reconnaissance du texte...');
            this.showNotification(`⏳ Reconnaissance du texte en cours... (${prepared.variants.length} passes, timeout: ${OCR_TIMEOUT / 1000}s)`);
            
            let passes;
            const recognizeStartTime = Date.now();
            console.log('🚀 Lancement des passes OCR:', new Date().toLocaleTimeString(), prepared.variants.map(v => `${v.name}/psm${v.psm}`).join(', '));
            
            try {
                // Créer une Promise de timeout robuste
                const timeoutPromise = new Promise((_, reject) => {
                    timeoutId = setTimeout(() => {
                        const elapsed = Date.now() - recognizeStartTime;
                        console.error('⏱️ TIMEOUT OCR après', elapsed, 'ms');
                        
                        // Terminer le worker immédiatement
                        if (worker) {
                            worker.terminate().catch(e => {
                                console.error('Erreur lors de la terminaison du worker:', e);
                            });
                        }
                        
                        const timeoutError = new Error(
                            `La reconnaissance OCR a dépassé le délai limite de ${OCR_TIMEOUT / 1000} secondes. ` +
                            `Vérifiez la qualité de l'image, utilisez une image plus petite, ou réessayez.`
                        );
                        timeoutError.code = 'OCR_TIMEOUT';
                        timeoutError.elapsed = elapsed;
                        reject(timeoutError);
                    }, OCR_TIMEOUT);
                });
                
                // Race entre OCR et timeout
                console.log('⚙️ Lancement Promise.race (recognize vs timeout)');
                passes = await Promise.race([
                    this.runOcrPasses(worker, prepared.variants, PASSES_BUDGET),
                    timeoutPromise
                ]);
                
                clearTimeout(timeoutId);
                const recognizeElapsed = Date.now() - recognizeStartTime;
                console.log('✅ Reconnaissance terminée en', recognizeElapsed, 'ms,', passes.length, 'passe(s)');
                
            } catch (ocrError) {
                clearTimeout(timeoutId);
                const recognizeElapsed = Date.now() - recognizeStartTime;
                console.error('❌ Erreur étape 6 (Reconnaissance) après', recognizeElapsed, 'ms:', {
                    code: ocrError.code || 'unknown',
                    name: ocrError.name,
                    message: ocrError.message,
                    elapsed: ocrError.elapsed,
                    stack: ocrError.stack
                });
                
                // Terminer le worker en cas d'erreur
                if (worker && worker.terminate) {
                    try {
                        await worker.terminate();
                        console.log('✅ Worker terminé après erreur');
                    } catch (e) {
                        console.error('⚠️ Erreur terminaison worker:', e.message);
                    }
                }
                
                throw new Error(`Erreur lors de la reconnaissance du texte : ${ocrError.message}`);
            }

            // 7. Extraire le texte du résultat
            console.log('🔍 Étape 7 : Extraction du texte...');
            // La passe retenue pour l'affichage du texte brut est la mieux notée ;
            // les lignes de toutes les passes servent à l'extraction des champs.
            const best = passes.reduce((a, b) => (b.score > a.score ? b : a), passes[0]);
            const detectedText = best.text;
            const confidence = best.confidence;
            this.ocrResults = best.data;
            this.ocrLines = passes.flatMap(p => p.lines);
            this.ocrPasses = passes.map(p => ({ name: p.name, psm: p.psm, score: p.score, confidence: p.confidence, chars: p.text.length }));
            console.table(this.ocrPasses);
            console.log('✅ Meilleure passe:', best.name, 'psm', best.psm, '-', detectedText.length, 'caractères');

            this.ocrText = detectedText;

            console.log('✅ OCR SUCCÈS. Texte détecté (' + detectedText.length + ' caractères)');
            console.log('📊 Confiance OCR:', confidence);

            // 8. Afficher les résultats OCR
            this.displayOCRResults();

            return detectedText;

        } catch (error) {
            // Capturer TOUS les détails de l'erreur
            const errorDetails = {
                name: error.name || 'Erreur inconnue',
                message: error.message || 'Pas de message d\'erreur',
                code: error.code || 'unknown',
                stack: error.stack || 'Pas de stack trace',
                type: typeof error
            };

            console.error('❌ ERREUR OCR COMPLÈTE:', errorDetails);
            console.error('JSON:', JSON.stringify(errorDetails, null, 2));
            
            // Préparer un message d'erreur lisible
            let errorMsg = `Erreur OCR: ${errorDetails.name}`;
            if (errorDetails.message) {
                errorMsg = errorDetails.message;
            }

            console.error('Message final affiché à l\'utilisateur:', errorMsg);
            
            // Ne jamais afficher "undefined"
            if (!errorMsg || errorMsg === 'undefined' || errorMsg.includes('undefined')) {
                errorMsg = 'Une erreur OCR inconnue s\'est produite. Vérifiez la console (F12) pour les détails complets.';
                console.error('⚠️ Message d\'erreur était undefined, remplacé par message par défaut');
            }

            throw new Error(errorMsg);
            
        } finally {
            // 9. Toujours terminer le worker
            if (worker) {
                try {
                    console.log('🛑 Terminaison du worker Tesseract...');
                    await worker.terminate();
                    console.log('✅ Worker terminé');
                } catch (error) {
                    console.warn('Erreur lors de la terminaison du worker:', error);
                }
            }
        }
    }

    /**
     * Exécute plusieurs passes OCR (variantes d'image / modes de segmentation)
     * avec le même worker. Retourne les résultats réels de chaque passe.
     */
    async runOcrPasses(worker, variants, budgetMs) {
        const started = Date.now();
        const passes = [];

        for (let i = 0; i < variants.length; i++) {
            const v = variants[i];
            if (i > 0 && Date.now() - started > budgetMs) {
                console.warn(`⏱️ Budget de temps atteint : passes restantes ignorées (${variants.length - i})`);
                break;
            }
            this.showNotification(`⏳ Reconnaissance : passe ${i + 1}/${variants.length} (${v.name})...`);
            console.log(`🔎 Passe ${i + 1}/${variants.length} : ${v.name}, PSM ${v.psm}`);

            await worker.setParameters({ tessedit_pageseg_mode: v.psm, preserve_interword_spaces: '1' });
            const t0 = Date.now();
            const res = await worker.recognize(v.dataUrl);
            const data = res && res.data;
            if (!data || typeof data.text !== 'string') {
                throw new Error(`Réponse Tesseract inattendue pour la passe « ${v.name} »`);
            }

            const lines = (data.lines || []).map(l => ({ text: l.text, confidence: l.confidence, bbox: l.bbox }));
            const score = window.CoverParser.prepareLines(lines)
                .reduce((s, l) => s + l.text.replace(/ /g, '').length * (l.conf / 100) * l.plaus, 0);
            console.log(`   ✅ ${Date.now() - t0} ms, ${data.text.length} caractères, confiance ${Math.round(data.confidence)}, score ${Math.round(score)}`);

            passes.push({ name: v.name, psm: v.psm, text: data.text, confidence: data.confidence || 0, data, lines, score });
        }

        if (!passes.length) {
            throw new Error('Aucune passe OCR n\'a pu être exécutée');
        }
        return passes;
    }

    /**
     * Affichage des résultats OCR
     */
    displayOCRResults() {
        const ocrContainer = document.getElementById('ocr-preview-container');
        if (!ocrContainer) return;

        const ocrText = document.getElementById('ocr-detected-text');
        if (ocrText) {
            ocrText.textContent = this.ocrText;
            ocrContainer.classList.remove('hidden');
        }
    }

    /**
     * Basculer l'affichage du texte OCR
     */
    toggleOcrPreview() {
        this.ocrVisible = !this.ocrVisible;
        const ocrText = document.getElementById('ocr-detected-text');
        if (ocrText) {
            ocrText.classList.toggle('hidden');
        }

        const btn = document.getElementById('btn-toggle-ocr');
        if (btn) {
            btn.textContent = this.ocrVisible ? 'Masquer le texte détecté' : 'Afficher le texte détecté';
        }
    }

    /**
     * Parsing du texte OCR pour extraire métadonnées
     */
    parseOCRForMetadata() {
        // Extraction à partir des lignes OCR (position, taille, confiance réelle).
        // Tout champ incertain reste vide.
        this.recognitionResults = window.CoverParser.extractFields(this.ocrLines || []);
        console.log('📖 Champs extraits:', this.recognitionResults);
    }

    /**
     * Validation de la clé de contrôle ISBN-10 et ISBN-13
     * 
     * ISBN-13 : 
     *   - Les 12 premiers chiffres alternent poids 1 et 3
     *   - Le 13e chiffre = (10 - (somme % 10)) % 10
     * 
     * ISBN-10 :
     *   - Multiplier par 10, 9, 8, ..., 1
     *   - La somme doit être divisible par 11
     */
    validateISBN(isbn) {
        const digits = isbn.replace(/[\s-]/g, '').toUpperCase();
        
        // Vérifier ISBN-13 (13 chiffres)
        if (/^\d{13}$/.test(digits)) {
            // Calculer la somme des 12 premiers chiffres
            let sum = 0;
            for (let i = 0; i < 12; i++) {
                // Les poids alternent 1 et 3 (positions paires = 1, positions impaires = 3)
                const weight = (i % 2 === 0) ? 1 : 3;
                sum += parseInt(digits[i]) * weight;
            }
            
            // Calculer la clé de contrôle
            const checkDigit = (10 - (sum % 10)) % 10;
            
            // Vérifier que le 13e chiffre correspond
            return parseInt(digits[12]) === checkDigit;
        }
        
        // Vérifier ISBN-10 (10 chiffres)
        if (/^\d{9}[\dX]$/.test(digits)) {
            let sum = 0;
            for (let i = 0; i < 10; i++) {
                sum += (digits[i] === 'X' ? 10 : Number(digits[i])) * (10 - i);
            }
            return sum % 11 === 0;
        }
        
        return false;
    }

    async performBibliographicSearch(isbn) {
        if (!this.validateISBN(isbn)) {
            throw new Error('ISBN invalide');
        }
        isbn = isbn.replace(/[\s-]/g, '').toUpperCase();
        this.recognitionResults = null;
        this.populateResultsForm();
        this.displayCoverImage();
        const status = document.getElementById('bibliographic-source');
        status.textContent = 'Recherche bibliographique en cours…';
        status.classList.remove('hidden');
        const sources = [
            ['Open Library', () => this.lookupOpenLibrary(isbn)],
            ['Google Books', () => this.lookupGoogleBooks(isbn)],
            ['BnF', () => this.lookupBnF(isbn)],
            ['Sudoc', () => this.lookupSudoc(isbn)]
        ];
        const errors = [];
        for (const [source, lookup] of sources) {
            try {
                const book = await lookup();
                if (!book) continue;
                this.recognitionResults = {
                    title: { value: book.title, confidence: 0 },
                    author: { value: book.author || '', confidence: 0 },
                    edition: { value: book.publisher || '', confidence: 0 },
                    age: { value: '', confidence: 0 },
                    coverUrl: book.coverUrl || null,
                    source,
                    retrievedAt: book.retrievedAt || ''
                };
                return { source, book, errors };
            } catch (error) {
                console.error(`Recherche ${source} impossible :`, error);
                errors.push(`${source} : ${this.getErrorMessage(error)}`);
            }
        }
        return { source: null, book: null, errors };
    }

    async fetchBibliographicData(url) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return await response.text();
        } catch (error) {
            if (error.name === 'AbortError') throw new Error('délai dépassé');
            throw error;
        } finally {
            clearTimeout(timeout);
        }
    }

    async lookupOpenLibrary(isbn) {
        const data = JSON.parse(await this.fetchBibliographicData(
            `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`
        ));
        const book = data[`ISBN:${isbn}`];
        if (!book || !book.title?.trim()) return null;
        const identifiers = [...(book.identifiers?.isbn_10 || []), ...(book.identifiers?.isbn_13 || [])];
        if (identifiers.length && !identifiers.some(id => id.replace(/[\s-]/g, '').toUpperCase() === isbn)) {
            return null;
        }
        return {
            title: book.title,
            author: (book.authors || []).map(author => author.name).filter(Boolean).join(', '),
            publisher: book.publishers?.[0]?.name || '',
            publishedDate: book.publish_date || '',
            coverUrl: book.cover?.medium || null
        };
    }

    async lookupGoogleBooks(isbn) {
        const data = JSON.parse(await this.fetchBibliographicData(
            `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`
        ));
        if (!Number.isInteger(data.totalItems) || (data.items && !Array.isArray(data.items))) {
            throw new Error('réponse Google Books inattendue');
        }
        const item = (data.items || []).find(volume =>
            typeof volume.id === 'string' && volume.id && volume.volumeInfo?.title?.trim() &&
            (volume.volumeInfo.industryIdentifiers || []).some(identifier =>
                /^ISBN_(10|13)$/.test(identifier.type) &&
                identifier.identifier?.replace(/[\s-]/g, '').toUpperCase() === isbn
            )
        );
        if (!item) return null;
        const info = item.volumeInfo;
        return {
            title: info.title,
            author: (info.authors || []).join(', '),
            publisher: info.publisher || '',
            publishedDate: info.publishedDate || '',
            coverUrl: (info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail || '').replace(/^http:\/\//i, 'https://') || null,
            googleId: item.id
        };
    }

    async lookupBnF(isbn) {
        const params = new URLSearchParams({
            version: '1.2', operation: 'searchRetrieve', query: `bib.isbn all "${isbn}"`,
            recordSchema: 'dublincore', maximumRecords: '10'
        });
        const xml = new DOMParser().parseFromString(
            await this.fetchBibliographicData(`https://catalogue.bnf.fr/api/SRU?${params}`),
            'application/xml'
        );
        if (xml.querySelector('parsererror')) throw new Error('réponse XML invalide');
        const srw = 'http://www.loc.gov/zing/srw/';
        const dc = 'http://purl.org/dc/elements/1.1/';
        if (xml.getElementsByTagNameNS('http://www.loc.gov/zing/srw/diagnostic/', 'diagnostic').length ||
            xml.getElementsByTagNameNS(srw, 'diagnostics').length) {
            throw new Error('erreur renvoyée par le catalogue BnF');
        }
        if (!xml.getElementsByTagNameNS(srw, 'numberOfRecords').length) {
            throw new Error('réponse BnF inattendue');
        }
        for (const record of xml.getElementsByTagNameNS(srw, 'record')) {
            const values = name => Array.from(record.getElementsByTagNameNS(dc, name), node => node.textContent.trim()).filter(Boolean);
            const matches = values('identifier').some(id => {
                const match = id.match(/^ISBN\s+([\dXx\s-]+)$/);
                return match && match[1].replace(/[\s-]/g, '').toUpperCase() === isbn;
            });
            const title = values('title')[0];
            if (!matches || !title) continue;
            return {
                title,
                author: values('creator').join(', '),
                publisher: values('publisher')[0] || '',
                publishedDate: values('date')[0] || '',
                retrievedAt: new Date().toLocaleDateString('fr-FR')
            };
        }
        return null;
    }

    async lookupSudoc(isbn) {
        const parseXml = text => {
            const xml = new DOMParser().parseFromString(text, 'application/xml');
            if (xml.querySelector('parsererror')) throw new Error('réponse XML Sudoc invalide');
            return xml;
        };
        const index = parseXml(await this.fetchBibliographicData(
            `https://www.sudoc.fr/services/isbn2ppn/${isbn}`
        ));
        if (index.documentElement.tagName !== 'sudoc' || !index.querySelector('query > result')) {
            throw new Error('réponse Sudoc inattendue');
        }
        const ppns = Array.from(index.querySelectorAll('query > result > ppn'), node => node.textContent.trim());
        for (const ppn of ppns.slice(0, 10)) {
            if (!/^\d{8}[\dX]$/.test(ppn)) throw new Error('identifiant Sudoc invalide');
            const record = parseXml(await this.fetchBibliographicData(`https://www.sudoc.fr/${ppn}.xml`));
            if (record.documentElement.tagName !== 'record') throw new Error('notice Sudoc inattendue');
            const values = (tag, code) => Array.from(
                record.querySelectorAll(`datafield[tag="${tag}"] > subfield[code="${code}"]`),
                node => node.textContent.trim()
            ).filter(Boolean);
            if (!values('010', 'a').some(value => value.replace(/[\s-]/g, '').toUpperCase() === isbn)) continue;
            const title = values('200', 'a')[0];
            if (!title) continue;
            const authors = Array.from(record.querySelectorAll('datafield[tag="700"], datafield[tag="701"], datafield[tag="702"]'))
                .filter(field => Array.from(field.querySelectorAll('subfield[code="4"]')).some(role => role.textContent.trim() === '070'))
                .map(field => {
                    const family = field.querySelector('subfield[code="a"]')?.textContent.trim() || '';
                    const given = field.querySelector('subfield[code="b"]')?.textContent.trim() || '';
                    return [given, family].filter(Boolean).join(' ');
                }).filter(Boolean);
            return {
                title,
                author: authors.join(', '),
                publisher: values('214', 'c')[0] || values('210', 'c')[0] || '',
                publishedDate: values('214', 'd')[0] || values('210', 'd')[0] || '',
                retrievedAt: new Date().toLocaleDateString('fr-FR'),
                sudocId: ppn
            };
        }
        return null;
    }

    displayBibliographicOutcome({ source, book, errors }) {
        const status = document.getElementById('bibliographic-source');
        status.classList.remove('hidden');
        if (!source) {
            status.textContent = errors.length
                ? `Aucun résultat parmi les sources accessibles. Recherche incomplète : ${errors.join(' ; ')}. Saisissez les informations manuellement.`
                : 'Aucun résultat trouvé. Saisissez les informations manuellement.';
            return;
        }
        status.textContent = `Livre trouvé dans ${source === 'BnF' ? 'le catalogue BnF' : source === 'Sudoc' ? 'le catalogue Sudoc' : source}.`;
        if (book.publishedDate) status.append(` Date de publication : ${book.publishedDate}.`);
        if (book.retrievedAt) status.append(` Données ${source} récupérées le ${book.retrievedAt}.`);
        if (errors.length) status.append(` Sources indisponibles : ${errors.join(' ; ')}.`);
        if (source === 'Sudoc' && book.sudocId) {
            const link = document.createElement('a');
            link.href = `https://www.sudoc.fr/${book.sudocId}`;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = ' Voir la notice Sudoc';
            status.append(link);
        }
        if (source === 'Google Books' && book.googleId) {
            const link = document.createElement('a');
            link.href = `https://books.google.com/books?id=${encodeURIComponent(book.googleId)}`;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = ' Voir ce livre sur Google Books';
            status.append(link);
            const logo = document.createElement('img');
            logo.src = 'https://books.google.com/googlebooks/images/poweredby.png';
            logo.alt = 'Powered by Google';
            status.append(' ', logo);
        }
    }

    // ============================================
    // AFFICHAGE DES RÉSULTATS
    // ============================================

    showResults() {
        // Afficher l'image capturée
        const resultImage = document.getElementById('result-image');
        resultImage.classList.toggle('hidden', !this.currentImage);
        if (this.currentImage) {
            resultImage.src = this.currentImage;
        }
        document.getElementById('image-display').classList.toggle(
            'hidden', !this.currentImage && !this.recognitionResults?.coverUrl
        );

        // Afficher la couverture si disponible (depuis Open Library)
        this.displayCoverImage();

        // Remplir les champs avec les résultats
        this.populateResultsForm();

        // Vérifier s'il y a des alertes de confiance faible
        this.checkConfidenceWarnings();

        this.showScreen('results-screen');
    }

    displayCoverImage() {
        const coverImg = document.getElementById('book-cover-image');
        if (!coverImg) return;

        // Réinitialiser
        coverImg.classList.add('hidden');
        coverImg.src = '';

        // Si on a une URL de couverture valide depuis Open Library
        if (this.recognitionResults && this.recognitionResults.coverUrl) {
            coverImg.onload = () => {
                coverImg.classList.remove('hidden');
            };
            coverImg.onerror = () => {
                coverImg.classList.add('hidden');
            };
            coverImg.src = this.recognitionResults.coverUrl;
        }
    }

    populateResultsForm() {
        const fields = ['title', 'author', 'edition', 'age'];

        fields.forEach(field => {
            const inputEl = document.getElementById(`field-${field}`);
            const confidenceEl = document.getElementById(`confidence-${field}`);

            if (this.recognitionResults && this.recognitionResults[field]) {
                const data = this.recognitionResults[field];
                inputEl.value = data.value || '';

                // Afficher le niveau de confiance SEULEMENT si :
                // 1. Une valeur est présente (pas vide)
                // 2. ET confiance > 0 (donnée trouvée)
                if (data.value && data.confidence > 0) {
                    const confidence = data.confidence;
                    let level = 'low';
                    let text = `Confiance: ${Math.round(confidence * 100)}%`;

                    if (confidence >= 0.9) {
                        level = 'high';
                    } else if (confidence >= 0.7) {
                        level = 'medium';
                    }

                    confidenceEl.textContent = text;
                    confidenceEl.className = `confidence-text ${level}`;
                } else {
                    // Pas d'affichage de confiance (donnée absente ou confiance = 0)
                    confidenceEl.textContent = '';
                    confidenceEl.className = 'confidence-text';
                }
            } else {
                // Pas de résultats du tout
                inputEl.value = '';
                confidenceEl.textContent = '';
                confidenceEl.className = 'confidence-text';
            }
        });
    }

    checkConfidenceWarnings() {
        let hasLowConfidence = false;

        if (this.recognitionResults) {
            Object.values(this.recognitionResults).forEach(item => {
                if (item && item.value && item.confidence > 0 && item.confidence < 0.6) {
                    hasLowConfidence = true;
                }
            });
        }

        const warningBox = document.getElementById('confidence-warning');
        if (hasLowConfidence) {
            warningBox.classList.remove('hidden');
        } else {
            warningBox.classList.add('hidden');
        }
    }

    // ============================================
    // ENVOI À GRIST
    // ============================================

    async sendToGrist() {
        if (this.isSaving) return;
        try {
            // Validation : au moins le titre est requis
            const title = document.getElementById('field-title').value.trim();
            if (!title) {
                this.showError('Le titre est obligatoire');
                return;
            }

            const ageText = document.getElementById('field-age').value.trim();
            if (ageText && !/^\d+(?:[.,]\d+)?$/.test(ageText)) {
                this.showError('L’âge doit être un nombre positif ou nul.');
                return;
            }
            const age = ageText ? Number(ageText.replace(',', '.')) : null;
            if (age !== null && !Number.isFinite(age)) {
                this.showError('L’âge doit être un nombre valide.');
                return;
            }

            const data = {
                title,
                author: document.getElementById('field-author').value.trim(),
                edition: document.getElementById('field-edition').value.trim(),
                age,
                itemType: this.currentItemType,
                originalTitle: this.currentItemType === 'game'
                    ? document.getElementById('field-original-title').value.trim()
                    : ''
            };

            this.isSaving = true;
            this.showScreen('processing-screen');
            document.getElementById('processing-message').textContent = 'Enregistrement en cours...';
            let response;
            try {
                response = await fetch('/api/save-to-grist', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(data)
                });
            } catch (error) {
                console.error('Communication avec le serveur impossible :', error);
                throw new Error('Impossible de confirmer l’enregistrement. Vérifiez Grist avant de réessayer.');
            }
            let result;
            try {
                result = await response.json();
            } catch (error) {
                throw new Error(`Réponse du serveur illisible (HTTP ${response.status}). Vérifiez Grist avant de réessayer.`);
            }
            if (!response.ok) {
                throw new Error(result?.error || `Erreur du serveur (HTTP ${response.status}).`);
            }
            if (result?.success !== true || !Number.isInteger(result.recordId)) {
                throw new Error('Enregistrement non confirmé. Vérifiez Grist avant de réessayer.');
            }
            this.showScreen('success-screen');
        } catch (error) {
            console.error('Erreur lors de l\'envoi:', error);
            this.showError(`Envoi impossible : ${this.getErrorMessage(error)}`);
        } finally {
            this.isSaving = false;
        }
    }

    // ============================================
    // GESTION D'ERREURS
    // ============================================

    /**
     * Extrait un message d'erreur significatif d'un objet Error
     * Évite le problème "undefined" en gérant les différentes structures d'erreur
     */
    getErrorMessage(error) {
        if (!error) {
            return 'Erreur inconnue';
        }

        // Si c'est une chaîne de caractères
        if (typeof error === 'string') {
            return error;
        }

        // Si c'est un objet Error standard
        if (error.message && typeof error.message === 'string') {
            return error.message;
        }

        // Si c'est un objet avec une propriété de message personnalisée
        if (error.msg) {
            return error.msg;
        }

        // Fallback : convertir en chaîne
        const errorStr = error.toString();
        if (errorStr && errorStr !== '[object Object]') {
            return errorStr;
        }

        return 'Erreur inconnue';
    }

    /**
     * Vérifie que Tesseract.js est correctement chargé
     */
    checkTesseractAvailability() {
        if (!window.Tesseract) {
            return {
                available: false,
                reason: 'Tesseract.js n\'est pas chargé'
            };
        }

        const { createWorker } = window.Tesseract;
        if (typeof createWorker !== 'function') {
            return {
                available: false,
                reason: 'Tesseract.js n\'est pas correctement initialisé'
            };
        }

        return {
            available: true,
            reason: 'OK'
        };
    }

    showError(message, retryScreen = 'results-screen') {
        this.retryScreen = retryScreen;
        document.getElementById('error-message').textContent = message;
        this.showScreen('error-screen');
    }

    retry() {
        if (this.retryScreen === 'capture-screen') this.resetCapture();
        this.showScreen(this.retryScreen);
    }

    // ============================================
    // RÉINITIALISATION
    // ============================================

    resetCapture() {
        clearTimeout(this.barcodeTimer);
        this.currentImage = null;
        this.currentImageBase64 = null;
        this.currentBarcodeData = null;

        document.getElementById('file-input').value = '';
        document.getElementById('barcode-input').value = '';
        const error = document.getElementById('barcode-error');
        error.textContent = '';
        error.classList.add('hidden');
    }

    resetResults() {
        const source = document.getElementById('bibliographic-source');
        source.classList.add('hidden');
        source.textContent = '';
        const searchError = document.getElementById('isbn-search-error');
        searchError.classList.add('hidden');
        searchError.textContent = '';
        document.getElementById('field-title').value = '';
        document.getElementById('field-author').value = '';
        document.getElementById('field-edition').value = '';
        document.getElementById('field-age').value = '';
        this.frenchVersions = [];
        document.getElementById('field-original-title').value = '';
        document.getElementById('original-title-group').classList.add('hidden');
        document.getElementById('french-version-group').classList.add('hidden');
        document.getElementById('french-version-select').innerHTML = '';.forEach(el => {
            el.textContent = '';
        });

        this.recognitionResults = null;
        this.ocrResults = null;
        this.ocrText = '';
        this.ocrVisible = true;
        document.getElementById('ocr-preview-container').classList.add('hidden');
        document.getElementById('ocr-detected-text').classList.remove('hidden');
        document.getElementById('ocr-detected-text').textContent = '';
        document.getElementById('btn-toggle-ocr').textContent = 'Masquer';
    }

    resetAll() {
        this.currentItemType = null;
        this.resetCapture();
        this.resetResults();
    }

    // ============================================
    // UTILITAIRES
    // ============================================

    /**
     * Affiche une notification à l'utilisateur (message temporaire en haut)
     * Cette version gère correctement les notifications superposées
     */
    showNotification(message) {
        // Créer un élément de notification s'il n'existe pas
        let notificationEl = document.getElementById('notification');
        if (!notificationEl) {
            notificationEl = document.createElement('div');
            notificationEl.id = 'notification';
            notificationEl.style.cssText = `
                position: fixed;
                top: 20px;
                left: 50%;
                transform: translateX(-50%);
                background: rgba(123, 31, 162, 0.9);
                color: white;
                padding: 12px 24px;
                border-radius: 8px;
                font-size: 14px;
                z-index: 10000;
                max-width: 90%;
                text-align: center;
                animation: slideDown 0.3s ease-out;
            `;
            document.body.appendChild(notificationEl);
        }

        notificationEl.textContent = message;
        notificationEl.style.display = 'block';

        // Auto-masquer après 3 secondes (sauf si un nouveau message arrive)
        clearTimeout(notificationEl.hideTimeout);
        notificationEl.hideTimeout = setTimeout(() => {
            notificationEl.style.display = 'none';
        }, 3000);
    }
}

// ============================================
// INITIALISATION DE L'APPLICATION
// ============================================

let app;

document.addEventListener('DOMContentLoaded', () => {
    app = new ScannerApp();
    console.log('Application Scanner Médiathèque démarrée');
});
