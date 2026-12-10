import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/save-to-grist.js';

test('enregistre une armoire facultative uniquement pour les jeux', async () => {
    const originalFetch = globalThis.fetch;
    const savedFields = [];
    globalThis.fetch = async (_url, options) => {
        savedFields.push(JSON.parse(options.body).records[0].fields);
        return new Response(JSON.stringify({ records: [{ id: 1 }] }));
    };
    const env = { GRIST_API_KEY: 'test', GRIST_DOC_ID: 'test', GRIST_TABLE_ID: 'test' };
    const save = body => onRequest({
        request: new Request('https://example.test/api/save-to-grist', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: 'Titre', author: '', edition: '', age: null, ...body })
        }),
        env
    });

    try {
        assert.equal((await save({ itemType: 'game', armoire: '  01  ' })).status, 200);
        assert.equal(savedFields[0].Armoire, '01');
        assert.equal((await save({ itemType: 'game', armoire: '  ' })).status, 200);
        assert.equal('Armoire' in savedFields[1], false);
        assert.equal((await save({ itemType: 'game' })).status, 200);
        assert.equal('Armoire' in savedFields[2], false);
        assert.equal((await save({ itemType: 'book', armoire: '02' })).status, 200);
        assert.equal('Armoire' in savedFields[3], false);
        assert.equal((await save({ itemType: 'game', armoire: 2 })).status, 400);
        assert.equal(savedFields.length, 4);
    } finally {
        globalThis.fetch = originalFetch;
    }
});
