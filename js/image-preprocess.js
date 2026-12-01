/**
 * Prétraitement d'image pour l'OCR des couvertures
 * Recadrage des bords uniformes, niveaux de gris, étirement du contraste,
 * netteté, inversion et binarisation adaptative.
 * Les fonctions de pixels travaillent sur { data (RGBA), width, height }.
 */
(function (root) {
    'use strict';

    const MAX_SIDE = 1800;  // plus grand côté après redimensionnement
    const MIN_WIDTH = 1000; // les petites images sont agrandies pour l'OCR

    function toGray(img) {
        const { data, width, height } = img;
        const gray = new Uint8ClampedArray(width * height);
        for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
            gray[i] = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
        }
        return { gray, width, height };
    }

    /** Étire les niveaux entre les percentiles 1 % et 99 % */
    function autoContrast(g) {
        const hist = new Uint32Array(256);
        g.gray.forEach(v => hist[v]++);
        const total = g.gray.length;
        let acc = 0, lo = 0, hi = 255;
        for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * 0.01) { lo = i; break; } }
        acc = 0;
        for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= total * 0.01) { hi = i; break; } }
        if (hi - lo < 20) return g; // image quasi uniforme : ne rien amplifier
        const scale = 255 / (hi - lo);
        const out = new Uint8ClampedArray(g.gray.length);
        for (let i = 0; i < out.length; i++) out[i] = (g.gray[i] - lo) * scale;
        return { gray: out, width: g.width, height: g.height };
    }

    /** Masque de netteté (noyau 3x3), mélangé à l'original */
    function sharpen(g, amount = 0.7) {
        const { gray, width: w, height: h } = g;
        const out = new Uint8ClampedArray(gray.length);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { out[i] = gray[i]; continue; }
                const lap = 5 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
                out[i] = gray[i] * (1 - amount) + lap * amount;
            }
        }
        return { gray: out, width: w, height: h };
    }

    function invert(g) {
        const out = new Uint8ClampedArray(g.gray.length);
        for (let i = 0; i < out.length; i++) out[i] = 255 - g.gray[i];
        return { gray: out, width: g.width, height: g.height };
    }

    /** Binarisation adaptative (moyenne locale via image intégrale) */
    function adaptiveThreshold(g, windowSize, ratio = 0.9) {
        const { gray, width: w, height: h } = g;
        const integral = new Float64Array((w + 1) * (h + 1));
        for (let y = 1; y <= h; y++) {
            let rowSum = 0;
            for (let x = 1; x <= w; x++) {
                rowSum += gray[(y - 1) * w + (x - 1)];
                integral[y * (w + 1) + x] = integral[(y - 1) * (w + 1) + x] + rowSum;
            }
        }
        const half = Math.max(2, Math.floor(windowSize / 2));
        const out = new Uint8ClampedArray(gray.length);
        for (let y = 0; y < h; y++) {
            const y0 = Math.max(0, y - half), y1 = Math.min(h - 1, y + half);
            for (let x = 0; x < w; x++) {
                const x0 = Math.max(0, x - half), x1 = Math.min(w - 1, x + half);
                const area = (x1 - x0 + 1) * (y1 - y0 + 1);
                const sum = integral[(y1 + 1) * (w + 1) + x1 + 1] - integral[y0 * (w + 1) + x1 + 1]
                    - integral[(y1 + 1) * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
                out[y * w + x] = gray[y * w + x] < (sum / area) * ratio ? 0 : 255;
            }
        }
        return { gray: out, width: w, height: h };
    }

    /**
     * Rectangle de la zone "riche en détails" (couverture) : on retire les
     * bords uniformes (table, mur...). Prudent : ne recadre que si le gain est
     * net et si la zone conservée reste >= 50 % de l'image.
     */
    function findContentBox(g) {
        const { gray, width: w, height: h } = g;
        const colEnergy = new Float64Array(w);
        const rowEnergy = new Float64Array(h);
        for (let y = 1; y < h; y++) {
            for (let x = 1; x < w; x++) {
                const i = y * w + x;
                const e = Math.abs(gray[i] - gray[i - 1]) + Math.abs(gray[i] - gray[i - w]);
                colEnergy[x] += e;
                rowEnergy[y] += e;
            }
        }
        const span = (energy, len) => {
            const sorted = Array.from(energy).sort((a, b) => a - b);
            const ref = sorted[Math.floor(len * 0.75)] || 0;
            const threshold = ref * 0.25;
            let start = 0, end = len - 1;
            while (start < len && energy[start] <= threshold) start++;
            while (end > start && energy[end] <= threshold) end--;
            return [start, end];
        };
        const [x0, x1] = span(colEnergy, w);
        const [y0, y1] = span(rowEnergy, h);
        const mx = Math.round(w * 0.02), my = Math.round(h * 0.02);
        const box = {
            x: Math.max(0, x0 - mx),
            y: Math.max(0, y0 - my),
            w: Math.min(w, x1 + mx) - Math.max(0, x0 - mx),
            h: Math.min(h, y1 + my) - Math.max(0, y0 - my)
        };
        const kept = (box.w * box.h) / (w * h);
        if (box.w <= 0 || box.h <= 0 || kept < 0.5 || kept > 0.92) return null;
        return box;
    }

    function grayToDataUrl(g, quality = 0.92) {
        const canvas = document.createElement('canvas');
        canvas.width = g.width;
        canvas.height = g.height;
        const ctx = canvas.getContext('2d');
        const out = ctx.createImageData(g.width, g.height);
        for (let i = 0, p = 0; i < g.gray.length; i++, p += 4) {
            out.data[p] = out.data[p + 1] = out.data[p + 2] = g.gray[i];
            out.data[p + 3] = 255;
        }
        ctx.putImageData(out, 0, 0);
        return canvas.toDataURL('image/jpeg', quality);
    }

    function loadImage(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Impossible de charger l\'image pour le prétraitement'));
            img.src = src;
        });
    }

    /**
     * Prépare les variantes d'image pour l'OCR.
     * @returns {Promise<{width:number,height:number,crop:object|null,variants:Array}>}
     */
    async function buildVariants(src) {
        const img = await loadImage(src);

        // 1. Redimensionnement initial (plus grand côté <= MAX_SIDE, largeur >= MIN_WIDTH)
        let scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
        if (img.width * scale < MIN_WIDTH) scale = Math.min(MIN_WIDTH / img.width, 2.5);
        let canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        let ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        // 2. Recadrage des bords uniformes
        let gray = autoContrast(toGray(ctx.getImageData(0, 0, canvas.width, canvas.height)));
        const box = findContentBox(gray);
        if (box) {
            const cropped = document.createElement('canvas');
            cropped.width = box.w;
            cropped.height = box.h;
            cropped.getContext('2d', { willReadFrequently: true }).drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
            canvas = cropped;
            ctx = canvas.getContext('2d', { willReadFrequently: true });
            gray = autoContrast(toGray(ctx.getImageData(0, 0, canvas.width, canvas.height)));
        }

        // 3. Variantes
        const sharp = sharpen(gray);
        const windowSize = Math.round(canvas.width / 12);
        return {
            width: canvas.width,
            height: canvas.height,
            crop: box,
            variants: [
                { name: 'contraste', psm: '3', dataUrl: grayToDataUrl(sharp) },
                { name: 'contraste-texte-épars', psm: '11', dataUrl: grayToDataUrl(sharp) },
                { name: 'inversé', psm: '11', dataUrl: grayToDataUrl(invert(sharp)) },
                { name: 'binarisé', psm: '11', dataUrl: grayToDataUrl(adaptiveThreshold(sharp, windowSize), 0.95) }
            ]
        };
    }

    root.ImagePreprocess = { toGray, autoContrast, sharpen, invert, adaptiveThreshold, findContentBox, buildVariants };
})(typeof window !== 'undefined' ? window : globalThis);
