import * as THREE from 'three';
import Utils from '../../../utils';

const AVATARS = "https://hitbox.blob.core.windows.net/options/";
const AVATAR_COUNT = 40;
const INK = '#1d1d1b';

export function hash(text){
    let h = 0;
    for(let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    return Math.abs(h);
}

export function canvasTexture(canvas){
    const texture = new THREE.CanvasTexture(canvas);
    texture.premultiplyAlpha = true;
    texture.anisotropy = 4;
    return texture;
}

export function makeCanvas(width, height = width){
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

// ---- built-in faces, drawn to sit alongside the avatar set (400 unit square) ----

function eye(ctx, x, y, lookX, lookY, openness = 1){
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.ellipse(0, 0, 57, 62 * openness, 0, 0, 7);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.arc(lookX, lookY, 24, 0, 7);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lookX - 9, lookY - 9, 8, 0, 7);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(0, 0, 57, 62 * openness, 0, 0, 7);
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.restore();
}

function stroke(ctx, width, ...points){
    ctx.beginPath();
    ctx.lineWidth = width;
    ctx.moveTo(points[0], points[1]);
    ctx.quadraticCurveTo(points[2], points[3], points[4], points[5]);
    ctx.stroke();
}

const EXPRESSIONS = {
    // The face from the logo.
    grin: ctx => {
        eye(ctx, 137, 172, 17, 10);
        eye(ctx, 263, 172, 14, 10);
        stroke(ctx, 24, 76, 84, 122, 94, 168, 114);
        stroke(ctx, 24, 324, 84, 278, 94, 232, 114);
        ctx.beginPath();
        ctx.moveTo(108, 258);
        ctx.quadraticCurveTo(200, 286, 292, 258);
        ctx.quadraticCurveTo(286, 346, 200, 348);
        ctx.quadraticCurveTo(114, 346, 108, 258);
        ctx.fillStyle = INK;
        ctx.fill();
        ctx.lineWidth = 12;
        ctx.stroke();
        ctx.save();
        ctx.clip();
        ctx.fillStyle = '#fff';
        ctx.fillRect(100, 250, 200, 42);
        ctx.fillStyle = '#e05a55';
        ctx.beginPath();
        ctx.ellipse(200, 350, 54, 32, 0, 0, 7);
        ctx.fill();
        ctx.restore();
    },
    worried: ctx => {
        eye(ctx, 137, 170, 4, 20);
        eye(ctx, 263, 170, -4, 20);
        stroke(ctx, 14, 88, 98, 118, 66, 158, 66);
        stroke(ctx, 14, 242, 66, 282, 66, 312, 98);
        ctx.beginPath();
        ctx.lineWidth = 14;
        ctx.moveTo(130, 312);
        [160, 190, 220, 250, 274].forEach((x, i) => ctx.lineTo(x, i % 2 ? 314 : 290));
        ctx.stroke();
    },
    hurt: ctx => {
        ctx.lineWidth = 18;
        ctx.beginPath();
        ctx.moveTo(84, 120); ctx.lineTo(170, 165); ctx.lineTo(84, 210);
        ctx.moveTo(316, 120); ctx.lineTo(230, 165); ctx.lineTo(316, 210);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(200, 300, 58, 38, 0, 0, 7);
        ctx.fillStyle = INK;
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(200, 318, 34, 16, 0, 0, 7);
        ctx.fillStyle = '#e05a55';
        ctx.fill();
    },
    dead: ctx => {
        ctx.lineWidth = 20;
        ctx.beginPath();
        [137, 263].forEach(x => {
            ctx.moveTo(x - 38, 130); ctx.lineTo(x + 38, 206);
            ctx.moveTo(x + 38, 130); ctx.lineTo(x - 38, 206);
        });
        ctx.stroke();
        stroke(ctx, 16, 136, 310, 200, 262, 264, 310);
    }
};

// The avatar art leaves a wide margin; the box has bevels for that.
function zoomIn(ctx, size){
    ctx.translate(size / 2, size / 2);
    ctx.scale(1.12, 1.12);
    ctx.translate(-size / 2, -size / 2);
}

function drawExpression(name, size){
    const canvas = makeCanvas(size);
    const ctx = canvas.getContext('2d');
    ctx.scale(size / 400, size / 400);
    zoomIn(ctx, 400);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    EXPRESSIONS[name](ctx);
    return canvasTexture(canvas);
}

// ---- battle damage, shared by everyone: cracks, scuffs and plasters ----

function drawDamage(stage, size){
    const canvas = makeCanvas(size);
    const ctx = canvas.getContext('2d');
    ctx.scale(size / 400, size / 400);
    ctx.lineCap = ctx.lineJoin = 'round';
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

    const crack = (x, y, angle, length) => {
        const points = [[x, y]];
        const steps = 5;
        for(let i = 1; i <= steps; i++){
            const a = angle + (random() - 0.5) * 1.5;
            x += Math.cos(a) * length / steps;
            y += Math.sin(a) * length / steps;
            points.push([x, y]);
        }
        const shape = (offset, scale) => {
            ctx.beginPath();
            points.forEach(([px, py], i) => {
                const w = scale * (1 - i / steps);
                ctx.lineTo(px - Math.sin(angle) * w + offset, py + Math.cos(angle) * w + offset);
            });
            points.slice().reverse().forEach(([px, py], i) => {
                const w = scale * i / steps;
                ctx.lineTo(px + Math.sin(angle) * w + offset, py - Math.cos(angle) * w + offset);
            });
            ctx.closePath();
            ctx.fill();
        };
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        shape(4, 9);
        ctx.fillStyle = 'rgba(25,20,30,0.85)';
        shape(0, 8);
    };
    const scuff = (x, y, angle) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.strokeStyle = 'rgba(25,20,30,0.3)';
        ctx.lineWidth = 7;
        for(let i = 0; i < 3; i++){
            ctx.beginPath();
            ctx.moveTo(i * 5, i * 13);
            ctx.lineTo(46 - i * 9, i * 13);
            ctx.stroke();
        }
        ctx.restore();
    };
    const plaster = (x, y, angle) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.fillStyle = 'rgba(25,20,30,0.9)';
        Utils.roundRect(ctx, -56, -23, 112, 46, 22, true, false);
        ctx.fillStyle = '#f3c69b';
        Utils.roundRect(ctx, -51, -18, 102, 36, 17, true, false);
        ctx.fillStyle = '#fbe3cb';
        ctx.fillRect(-18, -18, 36, 36);
        ctx.fillStyle = '#d29a6b';
        [-40, -30, 30, 40].forEach(dx => [-7, 7].forEach(dy => ctx.fillRect(dx - 2, dy - 2, 4, 4)));
        ctx.restore();
    };

    crack(398, 60, 2.7, 110);
    scuff(24, 330, -0.5);
    if(stage > 0){
        crack(2, 215, -0.35, 90);
        crack(330, 398, -1.9, 100);
        scuff(320, 330, 0.7);
    }
    if(stage > 1){
        crack(70, 2, 1.2, 120);
        crack(398, 250, 3.5, 110);
        scuff(200, 24, 0.2);
        plaster(338, 52, 0.75);
    }
    if(stage > 2){
        crack(2, 90, 0.5, 130);
        crack(130, 398, -1.2, 130);
        crack(398, 160, 2.9, 90);
        plaster(62, 338, 0.6);
    }
    return canvasTexture(canvas);
}

// ---- players' own pictures ----

function loadImage(url){
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = url;
    });
}

// Firefox won't draw an SVG to a canvas unless it states a width and height,
// and the avatars only have a viewBox.
function sizeSvg(text){
    const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
    if(svg.nodeName !== 'svg') throw new Error('not an SVG');
    const box = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const known = box.length === 4 && box[2] > 0 && box[3] > 0;
    ['width', 'height'].forEach((side, i) => {
        const stated = svg.getAttribute(side);
        if(!stated || stated.includes('%')) svg.setAttribute(side, known ? box[i + 2] : 512);
    });
    return new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
}

async function fetchPicture(url){
    const response = await fetch(url, { credentials: 'omit' });
    if(!response.ok) throw new Error('no picture');
    let picture = await response.blob();
    if(picture.type.includes('svg') || /\.svg(\?|#|$)/i.test(url)) picture = sizeSvg(await new Response(picture).text());
    const address = URL.createObjectURL(picture);
    try {
        return await loadImage(address);
    } finally {
        URL.revokeObjectURL(address);
    }
}

// Avatar images by player name, with the built-in faces to fall back on.
class Faces {
    constructor(mobile){
        this.size = mobile ? 256 : 512;
        this.avatars = new Map();
        this.expressions = {};
        this.damage = [0, 1, 2, 3].map(stage => drawDamage(stage, this.size));
    }

    expression(name){
        if(!this.expressions[name]) this.expressions[name] = drawExpression(name, this.size);
        return this.expressions[name];
    }

    // The player's own picture, or null while there isn't one.
    avatar(player){
        const name = player.name || "";
        let avatar = this.avatars.get(name);
        if(!avatar && !player.id){
            avatar = this.load(name, AVATARS + (hash(name) % AVATAR_COUNT + 1) + ".svg");
        }
        return avatar ? avatar.texture : null;
    }

    load(name, url){
        const old = this.avatars.get(name);
        const avatar = { texture: old ? old.texture : null };
        this.avatars.set(name, avatar);
        // A fresh address stops the browser reusing a copy it cached for a
        // plain <img>, which WebGL isn't allowed to read.
        const address = /^(data|blob):/.test(url) ? url : Utils.updateQueryStringParameter(url, 'etag', Utils.uuidv4());
        fetchPicture(address).catch(() => loadImage(address)).then(image => {
            if(this.disposed || this.avatars.get(name) !== avatar) return;
            const texture = this.rasterise(image);
            if(avatar.texture) avatar.texture.dispose();
            avatar.texture = texture;
        }).catch(() => { });    // missing or unreadable: keep the face we have
        return avatar;
    }

    rasterise(image){
        const size = this.size;
        const canvas = makeCanvas(size);
        const ctx = canvas.getContext('2d');
        const w = image.naturalWidth || size, h = image.naturalHeight || size;
        const fit = size / Math.min(w, h);
        const draw = () => ctx.drawImage(image, (size - w * fit) / 2, (size - h * fit) / 2, w * fit, h * fit);
        draw();
        const corners = [[0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.88]];
        const solid = corners.every(([u, v]) => ctx.getImageData(Math.floor(u * size), Math.floor(v * size), 1, 1).data[3] > 200);
        if(solid){
            // A photo rather than a cut-out face: frame it in the box's colour.
            ctx.globalCompositeOperation = 'destination-in';
            Utils.roundRect(ctx, size * 0.11, size * 0.11, size * 0.78, size * 0.78, size * 0.1, true, false);
        } else {
            ctx.clearRect(0, 0, size, size);
            zoomIn(ctx, size);
            draw();
        }
        return canvasTexture(canvas);
    }

    change(avatar){
        if(!avatar || !avatar.name || typeof avatar.url !== "string" || !avatar.url) return;
        this.load(avatar.name, avatar.url);
    }

    // Forget pictures of people who have left.
    prune(inUse){
        if(this.avatars.size <= 60) return;
        this.avatars.forEach((avatar, name) => {
            if(inUse(name)) return;
            if(avatar.texture) avatar.texture.dispose();
            this.avatars.delete(name);
        });
    }

    dispose(){
        this.disposed = true;
        this.avatars.forEach(a => a.texture && a.texture.dispose());
        Object.keys(this.expressions).forEach(k => this.expressions[k].dispose());
        this.damage.forEach(t => t.dispose());
    }
}

export default Faces;
