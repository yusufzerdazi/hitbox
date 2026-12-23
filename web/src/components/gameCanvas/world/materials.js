import * as THREE from 'three';
import { seeded, between } from './random';

const canvasTexture = (width, height, paint) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paint(canvas.getContext('2d'), width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
};

// Textures multiply the vertex colours, so they are near-white with shading.
// UVs are in game units; SOIL_TILE / BRICK_TILE say how many units one repeat spans.
export const SOIL_TILE = 512;
export const BRICK_TILE = 480;

function paintSoil(ctx, size){
    const rng = seeded(11);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    const wave = (x, phase, amp) => Math.sin(x / size * Math.PI * 2 + phase) * amp + Math.sin(x / size * Math.PI * 6 + phase * 2) * amp * 0.4;
    [[70, 34, 0.93], [205, 20, 0.9], [300, 58, 0.95], [430, 26, 0.91]].forEach(([y, thickness, shade], i) => {
        const v = Math.round(shade * 255);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.beginPath();
        for(let x = 0; x <= size; x += 8) ctx.lineTo(x, y + wave(x, i * 1.9, 9));
        for(let x = size; x >= 0; x -= 8) ctx.lineTo(x, y + thickness + wave(x, i * 1.9 + 0.7, 7));
        ctx.fill();
    });
    for(let i = 0; i < 90; i++){
        const r = between(rng, 2, 6), x = between(rng, r, size - r), y = between(rng, r, size - r);
        ctx.fillStyle = rng() > 0.45 ? 'rgba(0,0,0,0.09)' : 'rgba(255,240,215,0.5)';
        ctx.beginPath();
        ctx.ellipse(x, y, r * 1.5, r, 0, 0, Math.PI * 2);
        ctx.fill();
    }
}

// Broken into plates, each its own shade, with a bright upper edge and a dark crack
// round it. Worked out per pixel, so kept small.
function paintRock(ctx, size){
    const rng = seeded(23), across = 6;
    const plates = [];
    for(let i = 0; i < across * across; i++){
        plates.push({ x: (i % across + between(rng, 0.05, 0.95)) / across * size, y: (Math.floor(i / across) + between(rng, 0.05, 0.95)) / across * size, shade: between(rng, 0.8, 0.98) });
    }
    const wrap = d => d - size * Math.round(d / size);
    const image = ctx.createImageData(size, size);
    for(let py = 0; py < size; py++) for(let px = 0; px < size; px++){
        // Wider than they are tall, like layers.
        let near = Infinity, next = Infinity, plate = null, dy = 0;
        for(let i = 0; i < plates.length; i++){
            const ax = wrap(px - plates[i].x) * 0.72, ay = wrap(py - plates[i].y) * 1.25;
            const d = Math.sqrt(ax * ax + ay * ay);
            if(d < near){ next = near; near = d; plate = plates[i]; dy = ay; }
            else if(d < next) next = d;
        }
        const edge = next - near;
        const shade = edge < 1.6 ? 0.56 : edge < 4.5 ? plate.shade + (dy < 0 ? 0.13 : -0.12) : plate.shade - dy * 0.0016;
        const i = (py * size + px) * 4;
        image.data[i] = image.data[i + 1] = image.data[i + 2] = Math.min(1, shade) * 255;
        image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
}

function paintBricks(ctx, size){
    const rng = seeded(5);
    ctx.fillStyle = '#c3c6d6';
    ctx.fillRect(0, 0, size, size);
    const rows = 8, height = size / rows, gap = 5;
    for(let row = 0; row < rows; row++){
        const width = size / 4, shift = row % 2 ? width / 2 : 0;
        for(let i = -1; i < 4; i++){
            // The brick crossing the seam must match on both sides.
            const v = 232 + ((row * 37 + ((i + 4) % 4) * 53) % 23);
            const x = i * width + shift + gap / 2, y = row * height + gap / 2, w = width - gap, h = height - gap;
            ctx.fillStyle = `rgb(${v},${v},${v})`;
            ctx.fillRect(x, y, w, h);
            ctx.fillStyle = 'rgba(255,255,255,0.7)';
            ctx.fillRect(x, y, w, 4);
            ctx.fillStyle = 'rgba(20,24,60,0.12)';
            ctx.fillRect(x, y + h - 5, w, 5);
        }
    }
    for(let i = 0; i < 40; i++){
        ctx.fillStyle = 'rgba(20,24,60,0.07)';
        ctx.fillRect(between(rng, 0, size - 20), between(rng, 0, size - 8), between(rng, 6, 18), between(rng, 3, 7));
    }
}

function paintNet(ctx, size){
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(size, size);
    ctx.moveTo(size, 0); ctx.lineTo(0, size);
    ctx.stroke();
}

function paintGlow(ctx, width, height){
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, 'rgba(255,255,255,0)');
    gradient.addColorStop(0.55, 'rgba(255,255,255,0.35)');
    gradient.addColorStop(1, 'rgba(255,255,255,1)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
}

const DAMAGED = new THREE.Color(0xd8552b);

// Everything the world is drawn with. Damageable platforms ask for their own
// copies, which share the compiled program.
class Materials {
    constructor(){
        this.time = { value: 0 };
        this.textures = {
            soil: canvasTexture(512, 512, paintSoil),
            rock: canvasTexture(256, 256, paintRock),
            brick: canvasTexture(512, 512, paintBricks),
            net: canvasTexture(64, 64, paintNet),
            glow: canvasTexture(4, 128, paintGlow),
        };
        this.textures.soil.repeat.setScalar(1 / SOIL_TILE);
        this.textures.rock.repeat.setScalar(1 / SOIL_TILE);
        this.textures.brick.repeat.setScalar(1 / BRICK_TILE);
        this.textures.glow.wrapT = THREE.ClampToEdgeWrapping;
        this.undamaged = { value: 0 };
        this.painted = this.makePainted();
        // This three.js can't share a material between plain and instanced meshes.
        this.instanced = this.makePainted();
        this.soil = this.makeSoil("soil");
        this.rock = this.makeSoil("rock");
        this.brick = new THREE.MeshLambertMaterial({ vertexColors: true, map: this.textures.brick });
        this.crack = new THREE.MeshBasicMaterial({ color: 0x24110a, side: THREE.DoubleSide });
        this.net = new THREE.MeshBasicMaterial({ map: this.textures.net, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });
    }

    makePainted(damage = this.undamaged){
        return this.paintable({ vertexColors: true }, damage);
    }

    // `kind` is "soil" or "rock".
    makeSoil(kind, damage = this.undamaged){
        return this.paintable({ vertexColors: true, map: this.textures[kind] }, damage);
    }

    // Lambert plus wind sway and a scorched tint for damaged platforms.
    paintable(options, damage){
        const material = new THREE.MeshLambertMaterial(options);
        const time = this.time;
        material.onBeforeCompile = shader => {
            shader.uniforms.uTime = time;
            shader.uniforms.uDamage = damage;
            shader.uniforms.uDamaged = { value: DAMAGED };
            shader.vertexShader = 'attribute float sway;\nuniform float uTime;\n' + shader.vertexShader.replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                transformed.x += sway * (sin(uTime * 1.7 + position.x * 0.012) + 0.5 * sin(uTime * 3.1 + position.x * 0.05));`
            );
            shader.fragmentShader = 'uniform float uDamage;\nuniform vec3 uDamaged;\n' + shader.fragmentShader.replace(
                '#include <color_fragment>',
                `#include <color_fragment>
                float light = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
                diffuseColor.rgb = mix(diffuseColor.rgb, uDamaged * (0.35 + light), uDamage);`
            );
        };
        return material;
    }

    glow(colour, opacity){
        return new THREE.MeshBasicMaterial({
            color: colour, map: this.textures.glow, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false
        });
    }

    dispose(){
        Object.values(this.textures).forEach(t => t.dispose());
        [this.painted, this.instanced, this.soil, this.rock, this.brick, this.crack, this.net].forEach(m => m.dispose());
    }
}

export default Materials;
