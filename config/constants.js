/**
 * Constantes partagées et configuration côté client
 * Les clés secrètes ne doivent JAMAIS être ici
 */

export const APP_CONFIG = {
    name: 'SCANNER MÉDIATHÈQUE',
    version: '1.0.0',
    
    // Types d'articles supportés
    ITEM_TYPES: {
        BOOK: 'book',
        GAME: 'game',
    },

    // Niveaux de confiance pour la reconnaissance
    CONFIDENCE_LEVELS: {
        HIGH: 0.8,
        MEDIUM: 0.5,
        LOW: 0.3,
    },

    // URLs des API (à configurer avec les clés en Cloudflare Functions)
    API_ENDPOINTS: {
        ANALYZE_IMAGE: '/api/analyze-image',
        SEARCH_DATA: '/api/search-data',
        SAVE_TO_GRIST: '/api/save-to-grist',
    },

    // Configuration des bases de données bibliographiques
    BOOK_SOURCES: {
        // À implémenter : Google Books, OpenLibrary, etc.
    },

    // Configuration des bases de données ludiques
    GAME_SOURCES: {
        // À implémenter : Ludopedia, Board Game Geek, etc.
    },
};

export default APP_CONFIG;
