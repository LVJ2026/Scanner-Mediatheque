/**
 * Cloudflare Pages Function - Recherche Open Library
 * Route : /api/search-book
 * 
 * Cette fonction est OPTIONNELLE et gratuite.
 * Elle permet de chercher des informations sur un livre via ISBN
 * en utilisant l'API publique gratuite d'Open Library.
 * 
 * L'application est conçue pour fonctionner entièrement côté navigateur
 * avec Tesseract.js (OCR) et ZXing.js (code-barres).
 * Cette fonction n'est utilisée que pour enrichir les données.
 */

export async function onRequest(context) {
    const { request } = context;

    if (request.method !== 'POST') {
        return new Response('Method not allowed', { status: 405 });
    }

    try {
        const body = await request.json();
        const isbn = body.isbn?.trim();

        if (!isbn) {
            return new Response(
                JSON.stringify({ error: 'ISBN requis' }),
                { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
        }

        // Appel à Open Library API (gratuite, publique)
        const response = await fetch(
            `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`
        );

        if (!response.ok) {
            return new Response(
                JSON.stringify({ error: 'Erreur lors de la recherche' }),
                { status: response.status, headers: { 'Content-Type': 'application/json' } }
            );
        }

        const data = await response.json();
        const bookKey = `ISBN:${isbn}`;
        const bookData = data[bookKey];

        if (!bookData) {
            return new Response(
                JSON.stringify({ error: 'Livre non trouvé' }),
                { status: 404, headers: { 'Content-Type': 'application/json' } }
            );
        }

        // Transformer les données Open Library
        const result = {
            title: bookData.title || '',
            author: bookData.authors?.[0]?.name || '',
            edition: bookData.publishers?.[0]?.name || '',
            publishYear: bookData.publish_date || '',
            pages: bookData.number_of_pages || '',
            source: 'Open Library'
        };

        return new Response(
            JSON.stringify(result),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
        );

    } catch (error) {
        console.error('Search error:', error);
        return new Response(
            JSON.stringify({ error: 'Erreur interne du serveur' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
    }
}
