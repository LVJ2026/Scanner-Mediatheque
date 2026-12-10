/**
 * Cloudflare Pages Function - Enregistrement dans Grist
 * Route : /api/save-to-grist
 */

function jsonResponse(data, status) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });
}

export async function onRequest({ request, env }) {
    if (request.method !== 'POST') {
        return jsonResponse({ error: 'Méthode non autorisée.' }, 405);
    }

    let body;
    try {
        body = await request.json();
    } catch (error) {
        return jsonResponse({ error: 'Données JSON invalides.' }, 400);
    }

    if (!body || typeof body.title !== 'string' || !body.title.trim() ||
        typeof body.author !== 'string' || typeof body.edition !== 'string' ||
        !['book', 'game'].includes(body.itemType) ||
        (body.itemType === 'game' && body.armoire !== undefined && typeof body.armoire !== 'string') ||
        (body.age !== null && (typeof body.age !== 'number' || !Number.isFinite(body.age) || body.age < 0))) {
        return jsonResponse({ error: 'Données invalides : vérifiez le titre, la catégorie et l’âge.' }, 400);
    }

    const { GRIST_API_KEY, GRIST_DOC_ID, GRIST_TABLE_ID } = env;
    if (!GRIST_API_KEY || !GRIST_DOC_ID || !GRIST_TABLE_ID) {
        console.error('Configuration Grist manquante.');
        return jsonResponse({ error: 'Configuration Grist manquante sur le serveur.' }, 500);
    }

    const url = `https://grist.numerique.gouv.fr/api/docs/${encodeURIComponent(GRIST_DOC_ID)}/tables/${encodeURIComponent(GRIST_TABLE_ID)}/records`;
    let response;
    try {
        response = await fetch(url, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${GRIST_API_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                records: [{
                    fields: {
                        Categorie: body.itemType === 'book' ? 'livre' : 'jeu',
                        Titre: body.title.trim(),
                        Auteur: body.author.trim(),
                        Edition: body.edition.trim(),
                        Age: body.age,
                        // Colonne Titre_original : envoyée uniquement quand un titre original est fourni (jeux)
                        ...(typeof body.originalTitle === 'string' && body.originalTitle.trim()
                            ? { Titre_original: body.originalTitle.trim() }
                            : {}),
                        ...(body.itemType === 'game' && typeof body.armoire === 'string' && body.armoire.trim()
                            ? { ARMOIRE: body.armoire.trim() }
                            : {})
                    }
                }]
            })
        });
    } catch (error) {
        console.error('Communication Grist impossible :', error);
        return jsonResponse({ error: 'Impossible de confirmer l’enregistrement. Vérifiez Grist avant de réessayer.' }, 502);
    }

    if (!response.ok) {
        let detail;
        try {
            detail = await response.text();
            for (const secret of [
                GRIST_API_KEY,
                encodeURIComponent(GRIST_API_KEY),
                JSON.stringify(GRIST_API_KEY).slice(1, -1)
            ]) {
                detail = detail.split(secret).join('[MASQUÉ]');
            }
        } catch {
            detail = 'Impossible de lire la réponse de Grist.';
        }

        console.error(`Enregistrement Grist refusé : HTTP ${response.status}`, detail);

        const message = response.status === 400
            ? 'Requête Grist invalide (HTTP 400). Vérifiez les colonnes et consultez les logs serveur.'
            : response.status >= 500
                ? `Erreur Grist (HTTP ${response.status}). Vérifiez Grist avant de réessayer.`
                : `Grist a refusé l’enregistrement (HTTP ${response.status}).`;
        return jsonResponse({ error: message }, 502);
    }

    let result;
    try {
        result = await response.json();
    } catch (error) {
        console.error('Réponse Grist illisible :', error);
        return jsonResponse({ error: 'Impossible de confirmer l’enregistrement. Vérifiez Grist avant de réessayer.' }, 502);
    }
    if (!Number.isInteger(result?.records?.[0]?.id)) {
        console.error('Réponse Grist sans identifiant d’enregistrement.');
        return jsonResponse({ error: 'Impossible de confirmer l’enregistrement. Vérifiez Grist avant de réessayer.' }, 502);
    }

    return jsonResponse({ success: true, recordId: result.records[0].id }, 200);
}
