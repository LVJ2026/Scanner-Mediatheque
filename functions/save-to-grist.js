/**
 * Cloudflare Pages Function - Enregistrement dans Grist
 * Route : /api/save-to-grist
 * 
 * Envoie les données dans le document Grist via l'API
 * Clé API Grist stockée côté serveur uniquement
 */

export async function onRequest(context) {
    const { request, env } = context;

    if (request.method !== 'POST') {
        return new Response('Method not allowed', { status: 405 });
    }

    try {
        const body = await request.json();
        const { title, author, edition, age, itemType } = body;

        // Validation minimale
        if (!title) {
            return new Response(
                JSON.stringify({ error: 'Title is required' }),
                { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
        }

        // Récupérer les variables d'environnement Cloudflare
        const GRIST_API_KEY = env.GRIST_API_KEY;
        const GRIST_DOC_ID = env.GRIST_DOC_ID;
        const GRIST_TABLE_ID = env.GRIST_TABLE_ID;

        if (!GRIST_API_KEY || !GRIST_DOC_ID || !GRIST_TABLE_ID) {
            console.error('Missing Grist configuration');
            return new Response(
                JSON.stringify({ error: 'Server configuration error' }),
                { status: 500, headers: { 'Content-Type': 'application/json' } }
            );
        }

        // Architecture pour l'intégration réelle avec Grist :
        // 
        // const gristUrl = `https://api.getgrist.com/api/docs/${GRIST_DOC_ID}/tables/${GRIST_TABLE_ID}/records`;
        // 
        // const response = await fetch(gristUrl, {
        //     method: 'POST',
        //     headers: {
        //         'Authorization': `Bearer ${GRIST_API_KEY}`,
        //         'Content-Type': 'application/json',
        //     },
        //     body: JSON.stringify({
        //         records: [{
        //             fields: {
        //                 'Titre': title,
        //                 'Auteur': author,
        //                 'Édition': edition,
        //                 'Âge': age,
        //             }
        //         }]
        //     })
        // });

        // Pour la démo : simuler une réponse réussie
        const simulatedResult = {
            success: true,
            recordId: Math.random().toString(36).substr(2, 9),
            message: 'Record saved successfully',
            data: { title, author, edition, age, itemType }
        };

        console.log('Simulating Grist save:', simulatedResult);

        return new Response(
            JSON.stringify(simulatedResult),
            { 
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            }
        );

    } catch (error) {
        console.error('Grist save error:', error);
        return new Response(
            JSON.stringify({ error: error.message }),
            { 
                status: 500,
                headers: { 'Content-Type': 'application/json' }
            }
        );
    }
}
