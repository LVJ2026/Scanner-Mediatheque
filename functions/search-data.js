/**
 * Cloudflare Pages Function - Recherche de données
 * Route : /api/search-data
 * 
 * Recherche des informations complémentaires dans les bases de données
 */

export async function onRequest(context) {
    const { request, env } = context;

    if (request.method !== 'POST') {
        return new Response('Method not allowed', { status: 405 });
    }

    try {
        const body = await request.json();
        const { title, author, barcode, itemType } = body;

        if (!title && !barcode) {
            return new Response(
                JSON.stringify({ error: 'Title or barcode required' }),
                { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
        }

        let searchResult = {
            title: '',
            author: '',
            edition: '',
            age: '',
            source: null,
        };

        // Architecture pour les futures implémentations :
        
        if (itemType === 'book') {
            // Recherche dans Google Books API (gratuit)
            // Ou OpenLibrary API (gratuit)
            // Ou ISBN API si barcode fourni
            console.log('Searching book:', { title, author, barcode });
        } else if (itemType === 'game') {
            // Recherche dans Board Game Geek API
            // Ou Ludopedia
            console.log('Searching game:', { title, barcode });
        }

        return new Response(
            JSON.stringify(searchResult),
            { 
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            }
        );

    } catch (error) {
        console.error('Search data error:', error);
        return new Response(
            JSON.stringify({ error: error.message }),
            { 
                status: 500,
                headers: { 'Content-Type': 'application/json' }
            }
        );
    }
}
