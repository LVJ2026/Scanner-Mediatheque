/**
 * Extraction des champs (titre, auteur, éditeur, âge) depuis les lignes OCR.
 * Règle : aucune donnée inventée. Un champ incertain reste vide.
 * La confiance affichée est dérivée de la confiance Tesseract des lignes retenues.
 */
(function (root) {
    'use strict';

    const MIN_LINE_CONF = 50;     // en dessous, la ligne est ignorée
    const MIN_FIELD_CONF = 0.55;  // en dessous, le champ reste vide
    const AUTHOR_CONF_CAP = 0.85; // l'auteur repose en plus sur une heuristique de forme

    // Éditeurs reconnus uniquement s'ils sont réellement lus sur la couverture
    const PUBLISHERS = [
        'Nathan', 'Hachette', 'Hachette Éducation', 'Gallimard', 'Gallimard Jeunesse', 'Hatier', 'Bordas',
        'Magnard', 'Retz', 'Dunod', 'ESF Sciences Humaines', 'ESF', 'Bayard', 'Casterman', 'Flammarion',
        'Seuil', 'Actes Sud', 'Albin Michel', 'Belin', 'Delagrave', 'Didier', 'Canopé', 'Armand Colin',
        'Le Robert', 'Larousse', 'Milan', 'Syros', 'Père Castor', 'L\'école des loisirs', 'Folio', 'Pocket',
        'J\'ai lu', 'Le Livre de Poche', 'Livre de Poche', 'Fayard', 'Grasset', 'Mango', 'Rageot', 'Scholastic',
        'Tourbillon', 'Usborne', 'Hélium', 'Sarbacane', 'Rue du monde', 'Nathan Jeunesse', 'Bayard Jeunesse',
        'Oskar', 'Lito', 'Play Bac', 'Fleurus', 'Auzou', 'Glénat', 'Dargaud', 'Delcourt', 'Soleil', 'Dupuis',
        'Lombard', 'Pearson', 'Vuibert', 'Ellipses', 'Eyrolles', 'Marabout', 'Solar', 'Albin Michel Jeunesse',
        'Rocher', 'Plon', 'Stock', 'Lattès', 'Robert Laffont', 'Julliard', 'Minuit', 'POL', 'Payot',
        'Éditions de l\'Opportun', 'Chronique sociale', 'Accès Éditions', 'Hachette Livre'
    ];

    const NAME_STOP = new Set(['le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'et', 'en', 'au', 'aux', 'sur',
        'ses', 'nos', 'vos', 'leurs', 'comment', 'pourquoi', 'guide', 'livre', 'roman', 'jeu', 'edition',
        'editions', 'collection', 'tome', 'ans', 'prix', 'nouveau', 'nouvelle']);
    const NAME_PARTICLES = new Set(['de', 'du', 'van', 'von', 'der', 'den', 'di', 'da', 'del', 'le', 'la', 'el', 'al']);

    const UPPER = 'A-ZÀ-ÖØ-Þ';
    const LOWER = 'a-zà-öø-ÿœ';

    function stripAccents(s) {
        return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    function norm(s) {
        return stripAccents(s).toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function cleanText(s) {
        return s
            .replace(/[^0-9A-Za-zÀ-ÖØ-öø-ÿŒœ'’&:.,!?\- ]+/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/^[\s\-.,:;'’]+|[\s\-,:;]+$/g, '')
            .trim();
    }

    function letterCount(s) {
        return (s.match(new RegExp(`[${UPPER}${LOWER}]`, 'g')) || []).length;
    }

    /** Plausibilité : part de mots d'au moins 2 lettres + présence d'un mot >= 3 lettres */
    function plausibility(text) {
        const tokens = text.split(' ').filter(Boolean);
        if (!tokens.length) return 0;
        const letters = letterCount(text);
        if (letters / text.replace(/ /g, '').length < 0.7) return 0;
        const words = tokens.map(t => letterCount(t));
        if (!words.some(n => n >= 3)) return 0;
        return words.filter(n => n >= 2).length / tokens.length;
    }

    function prepareLines(rawLines) {
        const out = [];
        for (const l of rawLines) {
            const text = cleanText(l.text || '');
            const conf = Number(l.confidence);
            if (!text || !(conf >= MIN_LINE_CONF)) continue;
            const plaus = plausibility(text);
            if (plaus < 0.5) continue;
            const b = l.bbox;
            out.push({
                text, conf, plaus,
                bbox: b ? { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 } : null,
                height: b ? b.y1 - b.y0 : 0
            });
        }
        return out;
    }

    function iou(a, b) {
        const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
        const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
        const inter = ix * iy;
        const union = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter;
        return union > 0 ? inter / union : 0;
    }

    /** Fusionne les lignes issues de plusieurs passes : à zone égale, garde la meilleure */
    function dedupe(lines) {
        const sorted = [...lines].sort((a, b) => (b.conf * b.plaus) - (a.conf * a.plaus));
        const kept = [];
        for (const l of sorted) {
            const dup = kept.some(k =>
                norm(k.text) === norm(l.text) ||
                (k.bbox && l.bbox && iou(k.bbox, l.bbox) > 0.4));
            if (!dup) kept.push(l);
        }
        return kept;
    }

    /** Regroupe les mots/segments situés sur la même ligne visuelle */
    function mergeSameRow(lines) {
        const withBox = lines.filter(l => l.bbox).sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
        const rows = [];
        for (const l of withBox) {
            const row = rows.find(r => {
                const ov = Math.min(r.bbox.y1, l.bbox.y1) - Math.max(r.bbox.y0, l.bbox.y0);
                const minH = Math.min(r.height, l.height) || 1;
                const gap = l.bbox.x0 - r.bbox.x1;
                return ov / minH > 0.6 && gap > -5 && gap < Math.max(r.height, l.height) * 2 &&
                    Math.abs(r.height - l.height) / Math.max(r.height, l.height) < 0.4;
            });
            if (row) {
                row.text += ' ' + l.text;
                row.conf = (row.conf * row.n + l.conf) / (row.n + 1);
                row.plaus = (row.plaus * row.n + l.plaus) / (row.n + 1);
                row.n++;
                row.bbox = {
                    x0: Math.min(row.bbox.x0, l.bbox.x0), y0: Math.min(row.bbox.y0, l.bbox.y0),
                    x1: Math.max(row.bbox.x1, l.bbox.x1), y1: Math.max(row.bbox.y1, l.bbox.y1)
                };
                row.height = row.bbox.y1 - row.bbox.y0;
            } else {
                rows.push({ ...l, n: 1 });
            }
        }
        return rows.concat(lines.filter(l => !l.bbox).map(l => ({ ...l, n: 1 })));
    }

    // ---------- Éditeur ----------
    function findPublisher(lines) {
        const known = PUBLISHERS.map(p => ({ label: p, key: norm(p) })).sort((a, b) => b.key.length - a.key.length);
        let best = null;
        for (const l of lines) {
            const n = ` ${norm(l.text)} `;
            for (const p of known) {
                if (n.includes(` ${p.key} `)) {
                    const confidence = (l.conf / 100) * (p.key.length < 4 ? 0.8 : 1);
                    if (!best || confidence > best.confidence) best = { value: p.label, confidence, line: l };
                    break;
                }
            }
            const m = l.text.match(new RegExp(`^[ÉéEe]ditions?\\s+(?:de\\s+|du\\s+|des\\s+|l['’]\\s*)?([${UPPER}][\\w${UPPER}${LOWER}\\- ]{2,30})$`));
            if (m && (!best || l.conf / 100 > best.confidence + 0.05)) {
                best = { value: l.text.replace(/^[Éé]ditions?\s+/i, 'Éditions ').trim(), confidence: l.conf / 100, line: l };
            }
        }
        return best;
    }

    // ---------- Auteur ----------
    const NAME_TOKEN = new RegExp(`^(?:[${UPPER}][${LOWER}'’\\-]+|[${UPPER}'’\\-]{2,}|[${UPPER}]\\.)$`);

    function isNamePart(text) {
        const tokens = text.split(' ').filter(Boolean);
        if (tokens.length < 2 || tokens.length > 4) return false;
        return tokens.every((t, i) => {
            const low = norm(t);
            if (i > 0 && i < tokens.length - 1 && NAME_PARTICLES.has(low)) return true;
            if (NAME_STOP.has(low)) return false;
            return NAME_TOKEN.test(t) && letterCount(t) >= 2 || /^[A-ZÀ-ÖØ-Þ]\.$/.test(t);
        });
    }

    /** Retourne le texte du ou des auteurs si la ligne a la forme d'un nom de personne */
    function parseAuthorLine(text) {
        let t = text.replace(/^(?:un livre |un roman |texte |textes |illustrations? |écrit |ecrit )?(?:de|par|d'|d’)\s+/i, '').replace(/^auteur\s*:\s*/i, '').trim();
        const hadPrefix = t !== text;
        const parts = t.split(/\s+(?:et|&)\s+|\s*,\s*/).map(p => p.trim()).filter(Boolean);
        if (!parts.length || !parts.every(isNamePart)) return null;
        return { value: parts.join(', '), hadPrefix };
    }

    function findAuthor(lines, excluded) {
        let best = null;
        for (const l of lines) {
            if (excluded.has(l)) continue;
            const a = parseAuthorLine(l.text);
            if (!a || l.conf < 60) continue;
            const confidence = Math.min(l.conf / 100, AUTHOR_CONF_CAP) * (a.hadPrefix ? 1 : 0.9);
            if (!best || (a.hadPrefix && !best.hadPrefix) || (a.hadPrefix === best.hadPrefix && confidence > best.confidence)) {
                best = { value: a.value, confidence, hadPrefix: a.hadPrefix, line: l };
            }
        }
        return best;
    }

    // ---------- Titre ----------
    function findTitle(lines, excluded) {
        const cand = lines.filter(l => !excluded.has(l) && l.height > 0);
        if (!cand.length) {
            // pas de géométrie : aucune base fiable pour distinguer le titre
            return null;
        }
        const top = [...cand].sort((a, b) => b.height - a.height)[0];
        const group = cand.filter(l =>
            Math.abs(l.height - top.height) / top.height <= 0.3 &&
            Math.abs((l.bbox.y0 + l.bbox.y1) / 2 - (top.bbox.y0 + top.bbox.y1) / 2) <= top.height * 4)
            .sort((a, b) => a.bbox.y0 - b.bbox.y0);

        // garder uniquement les lignes contiguës (écart vertical <= 1,5 x hauteur)
        const chain = [top];
        let changed = true;
        while (changed) {
            changed = false;
            for (const l of group) {
                if (chain.includes(l)) continue;
                const near = chain.some(c => {
                    const gap = Math.max(l.bbox.y0 - c.bbox.y1, c.bbox.y0 - l.bbox.y1);
                    return gap <= top.height * 1.5;
                });
                if (near) { chain.push(l); changed = true; }
            }
        }
        chain.sort((a, b) => a.bbox.y0 - b.bbox.y0);
        const chars = chain.reduce((s, l) => s + l.text.length, 0);
        const confidence = chain.reduce((s, l) => s + l.conf * l.text.length, 0) / chars / 100;
        return { value: chain.map(l => l.text).join(' '), confidence, lines: chain };
    }

    // ---------- Âge ----------
    function findAge(lines) {
        const patterns = [
            /(?:à partir de|a partir de|dès|des)\s+(\d{1,2})\s*ans/i,
            /\b(\d{1,2})\s*\+/,
            /\b(\d{1,2})\s*ans\s*(?:et\s*\+|\+)/i
        ];
        for (const l of lines) {
            for (const p of patterns) {
                const m = l.text.match(p);
                if (m && +m[1] >= 1 && +m[1] <= 18) return { value: m[1], confidence: l.conf / 100 };
            }
        }
        return null;
    }

    /**
     * @param {Array<{text:string,confidence:number,bbox?:object}>} rawLines lignes OCR (toutes passes)
     */
    function extractFields(rawLines) {
        const empty = () => ({ value: '', confidence: 0 });
        const result = { title: empty(), author: empty(), edition: empty(), age: empty() };
        const lines = mergeSameRow(dedupe(prepareLines(rawLines || [])));
        if (!lines.length) return result;

        const excluded = new Set();
        const publisher = findPublisher(lines);
        if (publisher && publisher.confidence >= MIN_FIELD_CONF) {
            result.edition = { value: publisher.value, confidence: publisher.confidence };
            excluded.add(publisher.line);
        }

        const age = findAge(lines);
        if (age && age.confidence >= MIN_FIELD_CONF) result.age = age;

        // Une ligne "de Prénom Nom" est un auteur certain ; ne jamais la prendre pour le titre
        let author = findAuthor(lines, excluded);
        if (author) excluded.add(author.line);

        let title = findTitle(lines, excluded);

        // Nom d'auteur écrit plus grand que le titre : le nom serait pris pour le titre
        if (title && !author && title.lines.length === 1 && parseAuthorLine(title.value)) {
            const others = lines.filter(l => l !== title.lines[0] && !excluded.has(l));
            const alt = findTitle(others, new Set());
            if (alt && alt.lines[0].height >= title.lines[0].height * 0.4 && !parseAuthorLine(alt.value)) {
                const a = parseAuthorLine(title.value);
                author = { value: a.value, confidence: Math.min(title.confidence, AUTHOR_CONF_CAP) * 0.9, line: title.lines[0] };
                title = alt;
            }
        }

        if (author && author.confidence >= MIN_FIELD_CONF) {
            result.author = { value: author.value, confidence: author.confidence };
        }
        if (title && title.confidence >= MIN_FIELD_CONF) {
            result.title = { value: title.value, confidence: title.confidence };
        }
        return result;
    }

    root.CoverParser = { extractFields, prepareLines, plausibility, parseAuthorLine, findPublisher, _norm: norm };
})(typeof window !== 'undefined' ? window : globalThis);
