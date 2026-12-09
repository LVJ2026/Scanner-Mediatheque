import test from 'node:test';
import assert from 'node:assert/strict';
import { isGenericVersionName, usableFrenchTitle, onRequest, pickFrenchTitleFromResults, extractProductTitle } from '../functions/api/lookup-game.js';

const GENERIC_NAMES = [
    'Multilingual edition',
    'Multilingual version',
    'International edition',
    'French edition',
    'French version',
    'Édition multilingue',
    'Version multilingue',
    'Édition française',
    'Version française'
];

const ORIGINAL = 'Schlaubär lernt zählen';

test('chaque désignation générique est exclue, quels que soient casse, accents et espaces', () => {
    for (const name of GENERIC_NAMES) {
        for (const variant of [name, name.toUpperCase(), name.toLowerCase(), `  ${name.replace(/ /g, '   ')}  `,
            name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')]) {
            assert.equal(isGenericVersionName(variant), true, variant);
            assert.equal(usableFrenchTitle(variant, ORIGINAL), null, variant);
        }
    }
});

test('un vrai titre français est accepté, le titre original répété est refusé', () => {
    assert.equal(usableFrenchTitle('L\'ours savant apprend à compter', ORIGINAL), 'L\'ours savant apprend à compter');
    assert.equal(usableFrenchTitle(' schlaubär  LERNT zählen ', ORIGINAL), null);
});

function bggXml(versionNames) {
    const versions = versionNames.map((name, i) => `<item type="boardgameversion" id="${i + 10}">
        <name type="primary" sortindex="1" value="${name}"/><yearpublished value="2012"/>
        <link type="boardgamepublisher" id="1" value="HABA"/><link type="language" id="2184" value="French"/></item>`).join('');
    return `<items><item type="boardgame" id="1"><name type="primary" value="${ORIGINAL}"/><minage value="3"/>
        <link type="boardgamepublisher" id="1" value="HABA"/><versions>${versions}</versions></item></items>`;
}

async function lookup(versionNames) {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => url.includes('gameupc')
        ? new Response(JSON.stringify({ bgg_info_status: 'verified', bgg_info: [{ id: 1, name: ORIGINAL, confidence: 99 }] }))
        : new Response(bggXml(versionNames));
    try {
        const response = await onRequest({
            request: new Request('http://localhost/api/lookup-game?ean=4006381333931'),
            env: { BGG_API_TOKEN: 'test' }
        });
        return await response.json();
    } finally {
        globalThis.fetch = realFetch;
    }
}

test('version française générique : titre et titre original conservés, éditeur gardé, avertissement', async () => {
    for (const name of GENERIC_NAMES) {
        const result = await lookup([name]);
        assert.equal(result.title, ORIGINAL, name);
        assert.equal(result.originalTitle, ORIGINAL, name);
        assert.equal(result.publisher, 'HABA', name);
        assert.deepEqual(result.frenchVersions, [], name);
        assert.match(result.warnings.join(' '), /version française existe.*titre commercial n’est pas confirmé/, name);
    }
});

test('un vrai titre de version française est proposé, le titre original reste distinct', async () => {
    const result = await lookup(['L\'ours savant apprend à compter']);
    assert.equal(result.title, 'L\'ours savant apprend à compter');
    assert.equal(result.originalTitle, ORIGINAL);
    assert.equal(result.publisher, 'HABA');
    assert.deepEqual(result.warnings, []);
});

const EAN = '4006381333931';
const FRENCH = 'L\'ours savant apprend à compter';
const hit = (url, title, extra = EAN) => ({ title, url, description: `Jeu HABA ${extra}` });
const ctx = { ean: EAN, originalTitle: ORIGINAL, publisher: 'HABA' };
const source = (url, title, description) => ({ url, title, description });

test('règle A : source spécialisée associant titre original + éditeur + titre français, sans EAN', () => {
    const labelled = source('https://www.philibert.fr/p/schlaubar', `${FRENCH} - Philibert`,
        `Jeu HABA. Titre original : ${ORIGINAL}. Dès 3 ans.`);
    assert.equal(pickFrenchTitleFromResults([labelled], ctx).title, FRENCH);

    const inline = source('https://www.tric-trac.net/fiche', 'Fiche du jeu',
        `${ORIGINAL} (titre français : ${FRENCH}) édité par HABA.`);
    assert.equal(pickFrenchTitleFromResults([inline], ctx).title, FRENCH);
});

test('règle B : deux domaines indépendants, titre identique, identité confirmée sans EAN', () => {
    const results = [
        source('https://a-jeux.fr/1', `${FRENCH} | A Jeux`, `HABA – ${ORIGINAL}, jeu pour enfants.`),
        source('https://b-ludo.com/2', `${FRENCH.toUpperCase()} - B Ludo`, `Éditeur HABA, titre allemand ${ORIGINAL}.`)
    ];
    assert.equal(pickFrenchTitleFromResults(results, ctx).title, FRENCH);
});

test('faux positifs : preuves insuffisantes ou douteuses rejetées', () => {
    // Source non spécialisée seule, même avec association explicite
    const blog = source('https://random-blog.com/x', `${FRENCH} - Blog`, `Titre original : ${ORIGINAL}. HABA.`);
    assert.equal(pickFrenchTitleFromResults([blog], ctx), null);
    // Deux domaines mais rien ne confirme l'identité du jeu (ni EAN, ni titre original + éditeur)
    const noIdentity = [source('https://a.fr/1', `${FRENCH} - A`, 'Un joli jeu.'), source('https://b.fr/1', `${FRENCH} - B`, 'Un joli jeu.')];
    assert.equal(pickFrenchTitleFromResults(noIdentity, ctx), null);
    // Même domaine répété : pas indépendant
    const sameDomain = [hit('https://a.fr/1', `${FRENCH} - A`), hit('https://www.a.fr/2', `${FRENCH} - A`)];
    assert.equal(pickFrenchTitleFromResults(sameDomain, ctx), null);
    // Titres concurrents à égalité
    const tie = [hit('https://a.fr/1', 'Titre Un - A'), hit('https://b.fr/1', 'Titre Un - B'), hit('https://c.fr/1', 'Titre Deux - C'), hit('https://d.fr/1', 'Titre Deux - D')];
    assert.equal(pickFrenchTitleFromResults(tie, ctx), null);
    // Associations explicites contradictoires
    const conflict = [
        source('https://www.philibert.fr/p/1', `${FRENCH} - Philibert`, `Titre original : ${ORIGINAL}. HABA.`),
        source('https://www.tric-trac.net/2', 'Autre titre - Tric Trac', `Titre original : ${ORIGINAL}. HABA.`)
    ];
    assert.equal(pickFrenchTitleFromResults(conflict, ctx), null);
    // Petites annonces, pages de catalogue, nom d'éditeur, titre contenant l'original
    const junk = [
        hit('https://www.ebay.fr/1', `${FRENCH} - eBay`), hit('https://www.leboncoin.fr/1', `${FRENCH} - leboncoin`),
        hit('https://c.fr/1', 'Jeux de société HABA - Catalogue'), hit('https://d.fr/1', 'HABA'),
        hit('https://e.fr/1', `${ORIGINAL} HABA 1234`), hit('https://f.fr/1', `${ORIGINAL} HABA 1234`)
    ];
    assert.equal(pickFrenchTitleFromResults(junk, ctx), null);
});

test('extraction du titre produit : suffixes de site retirés', () => {
    assert.equal(extractProductTitle(`${FRENCH} - Philibert`), FRENCH);
    assert.equal(extractProductTitle(`${FRENCH} | Amazon.fr`), FRENCH);
});

test('titre français retenu seulement si 2 domaines différents concordent', () => {
    const two = [hit('https://www.philibert.fr/p/1', `${FRENCH} - Philibert`), hit('https://www.king-jouet.com/p/2', `${FRENCH.toUpperCase()} | King Jouet`)];
    assert.equal(pickFrenchTitleFromResults(two, ctx).title, FRENCH);
    assert.equal(pickFrenchTitleFromResults([two[0], hit('https://www.philibert.fr/p/9', `${FRENCH} - Philibert`)], ctx), null);
    assert.equal(pickFrenchTitleFromResults([two[0]], ctx), null);
});

test('résultats sans EAN, titre original ou désignation générique : rejetés', () => {
    const noEan = [hit('https://a.fr/1', FRENCH, ''), hit('https://b.fr/1', FRENCH, '')];
    assert.equal(pickFrenchTitleFromResults(noEan, ctx), null);
    const generic = [hit('https://a.fr/1', 'Multilingual edition - A'), hit('https://b.fr/1', 'Édition française | B')];
    assert.equal(pickFrenchTitleFromResults(generic, ctx), null);
    const original = [hit('https://a.fr/1', `${ORIGINAL} - A`), hit('https://b.fr/1', `${ORIGINAL} | B`)];
    assert.equal(pickFrenchTitleFromResults(original, ctx), null);
});

test('recherche Tavily : une seule requête basic de 5 résultats max, titre français proposé ou titre original conservé', async () => {
    const realFetch = globalThis.fetch;
    let tavilyCalls = [];
    const run = async (tavilyResponse) => {
        tavilyCalls = [];
        globalThis.fetch = async (url, options) => {
            if (url.includes('gameupc')) return new Response(JSON.stringify({ bgg_info_status: 'verified', bgg_info: [{ id: 1, name: ORIGINAL, confidence: 99 }] }));
            if (url.includes('tavily')) {
                tavilyCalls.push({ url, options });
                return tavilyResponse();
            }
            return new Response(bggXml(['Multilingual edition']));
        };
        const response = await onRequest({
            request: new Request(`http://localhost/api/lookup-game?ean=${EAN}`),
            env: { BGG_API_TOKEN: 'test', TAVILY_API_KEY: 'tvly-test' }
        });
        return response.json();
    };
    const tavilyResults = (...items) => () => new Response(JSON.stringify({
        results: items.map(({ title, url, description }) => ({ title, url, content: description }))
    }));
    try {
        const found = await run(tavilyResults(hit('https://a.fr/1', `${FRENCH} - A`), hit('https://b.fr/1', `${FRENCH} | B`)));
        assert.equal(found.title, FRENCH);
        assert.equal(found.originalTitle, ORIGINAL);
        assert.equal(found.publisher, 'HABA');
        assert.equal(tavilyCalls.length, 1);
        assert.equal(tavilyCalls[0].url, 'https://api.tavily.com/search');
        assert.equal(tavilyCalls[0].options.method, 'POST');
        assert.equal(tavilyCalls[0].options.headers.Authorization, 'Bearer tvly-test');
        const body = JSON.parse(tavilyCalls[0].options.body);
        assert.equal(body.search_depth, 'basic');
        assert.equal(body.max_results, 5);
        assert.match(body.query, new RegExp(EAN));
        for (const part of ['HABA', 'titre français', 'jeu de société', 'édition française', 'nom commercial']) assert.match(body.query, new RegExp(part));
        assert.equal(body.query.includes(ORIGINAL), false);

        const noEan = await run(tavilyResults(source('https://www.philibert.fr/p/1', `${FRENCH} - Philibert`,
            `Jeu HABA. Titre original : ${ORIGINAL}.`)));
        assert.equal(noEan.title, FRENCH);
        assert.equal(noEan.originalTitle, ORIGINAL);
        assert.equal(tavilyCalls.length, 1);

        const single = await run(tavilyResults(hit('https://a.fr/1', `${FRENCH} - A`)));
        assert.equal(single.title, ORIGINAL);
        assert.equal(single.originalTitle, ORIGINAL);
        assert.equal(tavilyCalls.length, 1);

        const failed = await run(() => new Response('{}', { status: 429 }));
        assert.equal(failed.title, ORIGINAL);
        assert.equal(failed.originalTitle, ORIGINAL);
        assert.equal(tavilyCalls.length, 1);
    } finally {
        globalThis.fetch = realFetch;
    }
});
