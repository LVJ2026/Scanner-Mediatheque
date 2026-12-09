import test from 'node:test';
import assert from 'node:assert/strict';
import { isGenericVersionName, usableFrenchTitle, onRequest } from '../functions/api/lookup-game.js';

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
