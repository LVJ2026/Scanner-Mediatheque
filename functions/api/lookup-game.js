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

const GENERIC_VERSION_WORDS = new Set([
    'french', 'francais', 'francaise', 'france', 'fr', 'vf', 'edition', 'editions', 'version', 'versions',
    'language', 'languages', 'langue', 'langues', 'multilingual', 'multilingue', 'multilingues', 'multi',
    'international', 'internationale'
]);
const NEUTRAL_WORDS = new Set(['ed', 'the', 'la', 'le', 'l', 'de', 'en', 'et', 'and']);

// Comparaison insensible à la casse, aux accents, à la ponctuation et aux espaces superflus.
export function normalizeText(value) {
    return String(value ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

// Désignation générique : uniquement des mots de désignation (+ mots neutres ou nombres) et au moins un mot de désignation.
export function isGenericVersionName(name) {
    const words = normalizeText(name).split(' ').filter(Boolean);
    return words.some(word => GENERIC_VERSION_WORDS.has(word))
        && words.every(word => GENERIC_VERSION_WORDS.has(word) || NEUTRAL_WORDS.has(word) || /^\d+$/.test(word));
}

// Le nom d'une version BGG est un champ libre : on ne l'accepte comme titre français
// que s'il n'est ni générique (« French edition »), ni identique au titre original.
export function usableFrenchTitle(versionName, originalTitle) {
    const cleaned = String(versionName ?? '')
        .replace(/\s*[([]([^)\]]*)[)\]]\s*$/, (whole, inner) => (isGenericVersionName(inner) ? '' : whole))
        .trim();
    if (!cleaned || isGenericVersionName(cleaned)) return null;
    if (originalTitle && normalizeText(cleaned) === normalizeText(originalTitle)) return null;
    return cleaned;
}

// Versions dont la langue (<link type="language">) est « French », avec nom, éditeur et année rattachés à la même version.
// Données brutes : la classification (titre exploitable ou non) est faite à chaque requête, hors cache.
function parseFrenchVersions(xml) {
    const items = xml.match(/<item\s[^>]*type="boardgameversion"[^>]*>[\s\S]*?<\/item>/g) || [];
    const versions = [];
    for (const item of items) {
        const tags = item.match(/<(?:name|yearpublished|link)\s[^>]*>/g) || [];
        let name = null;
        let year = null;
        let publisher = null;
        let french = false;
        for (const tag of tags) {
            if (tag.startsWith('<name') && attribute(tag, 'type') === 'primary' && !name) {
                name = attribute(tag, 'value');
            } else if (tag.startsWith('<yearpublished') && year === null) {
                year = Number(attribute(tag, 'value')) || null;
            } else if (tag.startsWith('<link')) {
                const type = attribute(tag, 'type');
                if (type === 'language' && normalizeText(attribute(tag, 'value')) === 'french') french = true;
                else if (type === 'boardgamepublisher' && !publisher) publisher = attribute(tag, 'value');
            }
        }
        if (!french || !name) continue;
        if (publisher && /^\(?(?:uncredited|web|unknown)\)?/i.test(publisher)) publisher = null;
        versions.push({ name, publisher: publisher || '', year });
    }
    return versions;
}

export function classifyFrenchVersions(versions, originalTitle) {
    const unconfirmed = [];
    const confirmed = [];
    const seen = new Set();
    for (const { name, publisher, year } of versions) {
        const title = usableFrenchTitle(name, originalTitle);
        if (!title) {
            unconfirmed.push({ publisher });
            continue;
        }
        const key = `${normalizeText(title)}|${normalizeText(publisher)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        confirmed.push({ title, publisher, year });
    }
    return { confirmed, unconfirmed };
}

// Extrait titre, éditeur et âge minimal de la réponse XML de BGG (<name>, <link type="boardgamepublisher">, <minage>).
function parseBggThing(fullXml) {
    const xml = fullXml.replace(/<versions>[\s\S]*<\/versions>/, '');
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
    return { title, publisher, age, frenchVersions: parseFrenchVersions(fullXml) };
}

const BGG_CACHE_TTL = 7 * 24 * 3600;

const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
const WEB_CACHE_TTL = 30 * 24 * 3600;
const MIN_AGREEING_DOMAINS = 2;

function registrableDomain(url) {
    try {
        return new URL(url).hostname.replace(/^www\./, '').split('.').slice(-2).join('.');
    } catch {
        return null;
    }
}

// Titre d'une fiche produit : premier segment du titre de page (les suffixes de site viennent après), sans mention générique.
export function extractProductTitle(pageTitle) {
    const first = String(pageTitle ?? '').split(/\s+[|–—-]\s+/)[0]
        .replace(/\s*[([][^)\]]*(?:jeu|ans|joueurs?|\d+\s*€)[^)\]]*[)\]]\s*$/i, '')
        .replace(/\s+(?:jeu de soci[ée]t[ée]|jeu éducatif|jeu d'ambiance)\s*$/i, '')
        .trim();
    return first.length >= 3 && first.length <= 120 ? first : null;
}

// Un titre n'est retenu que si au moins 2 domaines distincts donnent le même titre, dans des résultats qui
// mentionnent l'EAN ; les titres génériques et le titre original répété sont toujours rejetés.
export function pickFrenchTitleFromResults(results, { ean, originalTitle }) {
    const votes = new Map();
    for (const item of results) {
        const text = normalizeText(`${item.title} ${item.description} ${item.url}`);
        const domain = registrableDomain(item.url);
        const title = extractProductTitle(item.title);
        if (!text.replace(/ /g, '').includes(ean) || !domain || !title) continue;
        const usable = usableFrenchTitle(title, originalTitle);
        if (!usable) continue;
        const key = normalizeText(usable);
        const vote = votes.get(key) || { title: usable, domains: new Set() };
        vote.domains.add(domain);
        votes.set(key, vote);
    }
    const winners = [...votes.values()].filter(v => v.domains.size >= MIN_AGREEING_DOMAINS)
        .sort((a, b) => b.domains.size - a.domains.size);
    if (!winners.length) return null;
    if (winners.length > 1 && winners[0].domains.size === winners[1].domains.size) return null;
    return { title: winners[0].title, domains: [...winners[0].domains] };
}

async function tavilySearch(query, apiKey) {
    const response = await fetch(TAVILY_SEARCH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ query, search_depth: 'basic', max_results: 5 }),
        signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`Tavily HTTP ${response.status}`);
    const data = await response.json();
    return (data?.results || []).map(r => ({
        title: r.title || '', description: r.content || '', url: r.url || ''
    }));
}

// Recherche Web complémentaire : une seule requête Tavily par EAN, résultat (même négatif) mis en cache 30 jours.
// Un échec n'est pas mis en cache et n'entraîne aucune seconde requête.
export async function findFrenchTitleOnWeb({ ean, originalTitle, apiKey }) {
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const cacheKey = new Request(`https://cache.scanner-mediatheque.invalid/web-title-v2/${encodeURIComponent(ean)}`);
    if (cache) {
        try {
            const hit = await cache.match(cacheKey);
            if (hit) return (await hit.json()).match;
        } catch (error) {
            console.error('Lecture du cache impossible :', error);
        }
    }

    const results = await tavilySearch(`${ean} jeu de société`, apiKey);
    const match = pickFrenchTitleFromResults(results, { ean, originalTitle });

    if (cache) {
        try {
            await cache.put(cacheKey, new Response(JSON.stringify({ match }), {
                headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${WEB_CACHE_TTL}` }
            }));
        } catch (error) {
            console.error('Écriture du cache impossible :', error);
        }
    }
    return match;
}

// Une seule requête BGG par jeu (versions=1), mise en cache 7 jours ; en cas de 429 on n'insiste pas.
async function fetchBgg(bggId, token) {
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const cacheKey = new Request(`https://cache.scanner-mediatheque.invalid/bgg-thing-v2/${encodeURIComponent(bggId)}`);
    if (cache) {
        try {
            const hit = await cache.match(cacheKey);
            if (hit) return await hit.json();
        } catch (error) {
            console.error('Lecture du cache impossible :', error);
        }
    }

    const response = await fetch(`${BGG_THING_URL}?id=${encodeURIComponent(bggId)}&versions=1`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`BGG HTTP ${response.status}`);
    const parsed = parseBggThing(await response.text());

    if (cache) {
        try {
            await cache.put(cacheKey, new Response(JSON.stringify(parsed), {
                headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${BGG_CACHE_TTL}` }
            }));
        } catch (error) {
            console.error('Écriture du cache impossible :', error);
        }
    }
    return parsed;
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
        originalTitle: best.name || upc.name || '',
        publisher: '',
        age: null,
        bggUrl: best.page_url || null,
        frenchVersions: [],
        warnings: []
    };

    if (env.BGG_API_TOKEN) {
        try {
            const bgg = await fetchBgg(best.id, env.BGG_API_TOKEN);
            if (bgg.title) {
                result.title = bgg.title;
                result.originalTitle = bgg.title;
            }
            if (bgg.publisher) result.publisher = bgg.publisher;
            result.age = bgg.age;
            const french = classifyFrenchVersions(bgg.frenchVersions, result.originalTitle);
            result.frenchVersions = french.confirmed;
            if (french.confirmed.length === 1) {
                const [version] = french.confirmed;
                result.title = version.title;
                if (version.publisher) result.publisher = version.publisher;
            } else if (!french.confirmed.length && french.unconfirmed.length) {
                const publishers = [...new Set(french.unconfirmed.map(v => v.publisher).filter(Boolean))];
                if (publishers.length === 1) result.publisher = publishers[0];
                result.warnings.push('Une version française existe sur BoardGameGeek mais son titre commercial n’est pas confirmé : titre original conservé.');
            }
            if (!french.confirmed.length && env.TAVILY_API_KEY) {
                try {
                    const web = await findFrenchTitleOnWeb({
                        ean, originalTitle: result.originalTitle, apiKey: env.TAVILY_API_KEY
                    });
                    if (web) {
                        result.title = web.title;
                        result.warnings.push(`Titre français proposé d’après le Web (${web.domains.join(', ')}) : vérifiez-le.`);
                    }
                } catch (error) {
                    console.error('Recherche Web indisponible :', error);
                }
            }
        } catch (error) {
            console.error('BGG indisponible :', error);
            result.warnings.push('Éditeur et âge indisponibles (BoardGameGeek).');
        }
    } else {
        result.warnings.push('Éditeur et âge non récupérés : BGG_API_TOKEN non configuré.');
    }

    return jsonResponse(result);
}
