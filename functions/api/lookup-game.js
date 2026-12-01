/**
 * Cloudflare Pages Function - Recherche d'un jeu par EAN-13
 * Route : /api/lookup-game?ean=<EAN-13>
 *
 * 1. GameUPC (GET {base}/upc/{ean}, clé facultative dans l'en-tête x-api-key)
 * 2. BoardGameGeek XML API2 (GET /xmlapi2/thing?id=, en-tête Authorization: Bearer <jeton>)
 */

const GAMEUPC_DEFAULT_BASE = 'https://api.gameupc.com/v1';
const BGG_THING_URL = 'https://boardgamegeek.com/xmlapi2/thing';
const MIN_CONFIDENCE = 50;

function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
}

function isValidEan13(code) {
    if (!/^\d{13}$/.test(code)) return false;
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
    return Number(code[12]) === (10 - (sum % 10)) % 10;
}

function decodeXml(value) {
    return value
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

function attribute(tag, name) {
    const match = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
    return match ? decodeXml(match[1]) : null;
}

// Extrait titre, éditeur et âge minimal de la réponse XML de BGG (<name>, <link type="boardgamepublisher">, <minage>).
function parseBggThing(xml) {
    const tags = xml.match(/<(?:name|minage|link)\s[^>]*>/g) || [];
    let title = null;
    let age = null;
    let publisher = null;
    for (const tag of tags) {
        if (tag.startsWith('<name') && attribute(tag, 'type') === 'primary' && !title) {
            title = attribute(tag, 'value');
        } else if (tag.startsWith('<minage') && age === null) {
            const value = Number(attribute(tag, 'value'));
            if (Number.isFinite(value) && value > 0) age = value;
        } else if (tag.startsWith('<link') && attribute(tag, 'type') === 'boardgamepublisher' && !publisher) {
            publisher = attribute(tag, 'value');
        }
    }
    return { title, publisher, age };
}

async function fetchBgg(bggId, token) {
    const response = await fetch(`${BGG_THING_URL}?id=${encodeURIComponent(bggId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`BGG HTTP ${response.status}`);
    return parseBggThing(await response.text());
}

export async function onRequest({ request, env }) {
    if (request.method !== 'GET') {
        return jsonResponse({ error: 'Méthode non autorisée.' }, 405);
    }

    const ean = (new URL(request.url).searchParams.get('ean') || '').trim();
    if (!isValidEan13(ean)) {
        return jsonResponse({ error: 'EAN-13 invalide.' }, 400);
    }

    const base = (env.GAMEUPC_BASE_URL || GAMEUPC_DEFAULT_BASE).replace(/\/+$/, '');
    const headers = { Accept: 'application/json' };
    if (env.GAMEUPC_API_KEY) headers['x-api-key'] = env.GAMEUPC_API_KEY;

    let upc;
    try {
        const response = await fetch(`${base}/upc/${encodeURIComponent(ean)}`, {
            headers,
            signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) {
            console.error(`GameUPC HTTP ${response.status}`, (await response.text()).slice(0, 500));
            const message = response.status === 429
                ? 'GameUPC est surchargé. Réessayez dans un instant.'
                : `GameUPC a refusé la recherche (HTTP ${response.status}).`;
            return jsonResponse({ error: message }, 502);
        }
        upc = await response.json();
    } catch (error) {
        console.error('GameUPC injoignable :', error);
        return jsonResponse({ error: 'GameUPC est injoignable.' }, 502);
    }

    const candidates = Array.isArray(upc?.bgg_info) ? upc.bgg_info : [];
    const best = candidates[0];
    const status = upc?.bgg_info_status ?? upc?.bgg_status;
    const verified = status === 'verified';
    const reliable = best && (verified || Number(best.confidence) >= MIN_CONFIDENCE);

    if (!reliable) {
        return jsonResponse({
            found: false,
            ean,
            suggestions: candidates.slice(0, 3).map(item => item.name).filter(Boolean)
        });
    }

    const result = {
        found: true,
        ean,
        verified,
        title: best.name || upc.name || '',
        publisher: '',
        age: null,
        bggUrl: best.page_url || null,
        warnings: []
    };

    if (env.BGG_API_TOKEN) {
        try {
            const bgg = await fetchBgg(best.id, env.BGG_API_TOKEN);
            if (bgg.title) result.title = bgg.title;
            if (bgg.publisher) result.publisher = bgg.publisher;
            result.age = bgg.age;
        } catch (error) {
            console.error('BGG indisponible :', error);
            result.warnings.push('Éditeur et âge indisponibles (BoardGameGeek).');
        }
    } else {
        result.warnings.push('Éditeur et âge non récupérés : BGG_API_TOKEN non configuré.');
    }

    return jsonResponse(result);
}
