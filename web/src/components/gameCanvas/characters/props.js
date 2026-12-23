import * as THREE from 'three';
import { BALL_SIZE, PALETTE, TEAM_COLOURS } from '../constants';
import { outlineMaterial } from './materials';
import { canvasTexture, makeCanvas } from './faces';
import { quad } from './label';
import Pointer from '../pointer';

const { clamp, lerp } = THREE.MathUtils;

function softTexture(draw, width, height = width){
    const canvas = makeCanvas(width, height);
    draw(canvas.getContext('2d'), width, height);
    const texture = canvasTexture(canvas);
    texture.premultiplyAlpha = false;
    return texture;
}

function glowTexture(){
    return softTexture((ctx, size) => {
        const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
    }, 128);
}

function beamTexture(){
    return softTexture((ctx, w, h) => {
        const image = ctx.createImageData(w, h);
        for(let y = 0; y < h; y++) for(let x = 0; x < w; x++){
            const i = (y * w + x) * 4;
            const across = 1 - Math.abs(x / (w - 1) * 2 - 1);
            image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
            image.data[i + 3] = 255 * across * across * Math.pow(y / h, 1.6);
        }
        ctx.putImageData(image, 0, 0);
    }, 32, 128);
}

function light(texture, colour, opacity){
    return new THREE.MeshBasicMaterial({ map: texture, color: colour, opacity, transparent: true, depthWrite: false });
}

// ---- Tag: the halo ----

export function haloSize(view){
    return Math.max(1, 0.75 / view.scale);
}

class Halo {
    constructor(shop){
        this.parent = shop.group;
        this.group = new THREE.Group();
        this.ring = new THREE.Mesh(
            new THREE.TorusBufferGeometry(25, 4.2, 14, 44),
            new THREE.MeshPhongMaterial({ color: PALETTE.halo, emissive: 0xb87a00, specular: 0xffffff, shininess: 90 })
        );
        this.edge = outlineMaterial(shop.outline);
        this.edge.color.set(0x8a5200);
        this.ring.add(new THREE.Mesh(this.ring.geometry, this.edge));
        this.ring.castShadow = true;
        this.glowMap = glowTexture();
        this.beamMap = beamTexture();
        this.glow = new THREE.Mesh(quad, light(this.glowMap, 0xffe04a, 0.8));
        this.beam = new THREE.Mesh(quad, light(this.beamMap, 0xffe680, 0.6));
        this.group.add(this.beam, this.glow, this.ring);
        this.parent.add(this.group);
        this.x = null;
    }

    update(frame, rig){
        this.group.visible = !!rig;
        if(!rig){
            this.x = null;
            return;
        }
        const size = this.follow(frame, rig);
        const { time } = frame;
        this.ring.rotation.set(Math.PI / 2 + 0.3 + Math.sin(time * 2) * 0.1, Math.sin(time * 1.6) * 0.12, 0);
        this.glow.position.z = -30;
        this.glow.scale.setScalar(120 + Math.sin(time * 5) * 8);
        const tall = rig.loose ? 800 : 300;
        this.beam.position.set(0, tall / 2, -34);
        this.beam.scale.set(rig.loose ? 80 : 56, tall, 1);
        return size;
    }

    follow({ time, dt, view }, rig){
        const x = rig.x - Math.sin(rig.angle || 0) * 26, y = rig.head + (rig.flat.value > 0.5 ? 20 : 15);
        // Glides across when it changes hands, then sticks.
        if(this.x === null || this.owner !== rig){
            this.travel = this.x === null ? 0 : 1;
            this.fromX = this.x === null ? x : this.x;
            this.fromY = this.x === null ? y : this.y;
            this.owner = rig;
        }
        this.travel = Math.max(0, this.travel - dt * 4);
        this.x = lerp(x, this.fromX, this.travel * this.travel);
        this.y = lerp(y, this.fromY, this.travel * this.travel);
        // Never smaller than about 40px across, however far away.
        const size = haloSize(view) * (1 + this.travel * 0.6);
        this.group.position.set(this.x, this.y + Math.sin(time * 3) * 2 + (size - 1) * 14, 0);
        this.group.scale.setScalar(size);
        return size;
    }

    dispose(){
        this.parent.remove(this.group);
        this.ring.geometry.dispose();
        [this.ring, this.glow, this.beam].forEach(m => m.material.dispose());
        [this.edge, this.glowMap, this.beamMap].forEach(m => m.dispose());
    }
}

// ---- Time Bomb ----

const FUSE = 26;

// Carried like the halo, but swelling and flashing faster as time runs out.
class Bomb extends Halo {
    constructor(shop){
        super(shop);
        this.group.remove(this.ring);
        this.bomb = new THREE.Group();
        const add = (geometry, material, y) => {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.y = y;
            mesh.castShadow = true;
            this.bomb.add(mesh);
            return mesh;
        };
        this.shell = new THREE.MeshPhongMaterial({ color: 0x2a2a38, specular: 0xaaaacc, shininess: 60 });
        this.cord = new THREE.MeshPhongMaterial({ color: 0xd9b98a });
        this.ball = add(new THREE.SphereBufferGeometry(24, 22, 16), this.shell, 20);
        this.ink = outlineMaterial(shop.outline);
        this.ball.add(new THREE.Mesh(this.ball.geometry, this.ink));
        add(new THREE.CylinderBufferGeometry(8, 9, 9, 12), this.shell, 45);
        this.fuse = add(new THREE.CylinderBufferGeometry(2.4, 2.4, FUSE, 6).translate(0, FUSE / 2, 0), this.cord, 48);
        this.spark = new THREE.Mesh(quad, light(this.glowMap, 0xffd34d, 1));
        this.bomb.add(this.spark);
        this.group.add(this.bomb);
        this.beam.material.color.set(0xff5a36);
        this.glow.material.color.set(0xff3b20);
        this.beat = 0;
    }

    update(frame, rig){
        super.update(frame, rig);
        if(!rig) return;
        const { time, dt } = frame;
        const left = THREE.MathUtils.clamp(frame.timeLeft === undefined ? 10 : frame.timeLeft, 0, 12);
        const panic = 1 - left / 12;
        this.beat += dt * lerp(1.3, 7, panic * panic);
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(this.beat * Math.PI * 2), 3);
        this.shell.emissive.setRGB(0.85 * pulse, 0.06 * pulse, 0.02 * pulse);
        this.bomb.scale.setScalar(1 + 0.16 * pulse * (0.4 + panic) + 0.25 * Math.max(0, 1 - left / 2));
        this.bomb.rotation.z = Math.sin(time * 17) * 0.09 * panic;
        const burnt = Math.max(0.2, 1 - panic * 0.8);
        this.fuse.scale.y = burnt;
        this.spark.position.set(0, 48 + FUSE * burnt, 6);
        this.spark.rotation.z = time * 13;
        this.spark.scale.setScalar(34 + 16 * Math.sin(time * 41) * Math.sin(time * 27));
        this.glow.position.y = 20;
        this.glow.material.opacity = 0.35 + 0.6 * pulse;
    }

    dispose(){
        super.dispose();
        this.bomb.children.forEach(m => { if(m !== this.spark) m.geometry.dispose(); });
        [this.shell, this.cord, this.ink, this.spark.material].forEach(m => m.dispose());
    }
}

// ---- Capture the flag ----

const CLOTH = { width: 62, height: 40 };

function compileCloth(shader){
    shader.uniforms.uWave = this.wave;
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
            uniform vec3 uWave;     // time, stream direction, strength
            vec3 ripple(vec2 at){
                float free = at.x;
                float swing = sin(at.x * 6.5 - uWave.x * 7.0 + at.y * 1.2);
                return vec3(
                    at.x * ${CLOTH.width.toFixed(1)} * uWave.y * (1.0 - 0.12 * free),
                    (at.y - 1.0) * ${CLOTH.height.toFixed(1)} + sin(at.x * 5.0 - uWave.x * 6.0) * 3.0 * free - (1.0 - uWave.z) * 16.0 * free * free,
                    swing * (4.0 + 7.0 * free) * free);
            }`)
        .replace('#include <beginnormal_vertex>', `
            vec3 there = ripple(uv);
            vec3 objectNormal = normalize(cross(ripple(uv + vec2(0.02, 0.0)) - there, ripple(uv + vec2(0.0, 0.02)) - there));
            if(objectNormal.z < 0.0) objectNormal = -objectNormal;`)
        .replace('#include <begin_vertex>', 'vec3 transformed = there;');
}

class Flag {
    constructor(shop, player){
        this.parent = shop.group;
        const colour = TEAM_COLOURS[player.colour] || player.colour;
        this.group = new THREE.Group();
        this.pole = new THREE.Group();
        this.group.add(this.pole);
        this.edge = outlineMaterial(shop.outline);
        this.materials = {
            wood: new THREE.MeshPhongMaterial({ color: PALETTE.cream, specular: 0x222222 }),
            gold: new THREE.MeshPhongMaterial({ color: PALETTE.halo, emissive: 0x553300, specular: 0x888888, shininess: 60 }),
            cloth: new THREE.MeshPhongMaterial({ color: colour, specular: 0x222222, side: THREE.DoubleSide }),
            base: new THREE.MeshPhongMaterial({ color: colour, specular: 0x222222 })
        };
        this.geometries = {
            pole: new THREE.CylinderBufferGeometry(2.6, 2.6, 112, 10).translate(0, 56, 0),
            knob: new THREE.SphereBufferGeometry(5.2, 14, 10).translate(0, 114, 0),
            base: new THREE.CylinderBufferGeometry(15, 19, 7, 20).translate(0, 3.5, 0),
            cloth: new THREE.PlaneBufferGeometry(1, 1, 18, 6)
        };
        this.emblem = this.drawEmblem();
        this.materials.cloth.map = this.emblem;
        this.materials.cloth.wave = { value: new THREE.Vector3(0, 1, 1) };
        this.materials.cloth.onBeforeCompile = compileCloth;
        const add = (geometry, material, outlined, parent) => {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.castShadow = true;
            if(outlined) mesh.add(new THREE.Mesh(geometry, this.edge));
            parent.add(mesh);
            return mesh;
        };
        add(this.geometries.pole, this.materials.wood, true, this.pole);
        add(this.geometries.knob, this.materials.gold, true, this.pole);
        this.cloth = add(this.geometries.cloth, this.materials.cloth, false, this.pole);
        this.cloth.position.y = 107;
        this.cloth.frustumCulled = false;
        this.base = add(this.geometries.base, this.materials.base, true, this.group);
        this.parent.add(this.group);
        this.stream = 1;
        this.wind = 0;
    }

    // White star and border over the team colour (the map multiplies).
    drawEmblem(){
        const canvas = makeCanvas(256);
        const ctx = canvas.getContext('2d');
        ctx.scale(1, 256 / 168);
        ctx.fillStyle = '#e4e4ea';
        ctx.fillRect(0, 0, 256, 168);
        ctx.fillStyle = '#fff';
        ctx.fillRect(9, 9, 238, 150);
        ctx.fillStyle = '#7a7a86';
        ctx.beginPath();
        for(let i = 0; i < 10; i++){
            const r = i % 2 ? 22 : 50, a = i * Math.PI / 5 - Math.PI / 2;
            ctx.lineTo(128 + Math.cos(a) * r, 86 + Math.sin(a) * r);
        }
        ctx.fill();
        return canvasTexture(canvas);
    }

    update(frame, player, x, y, shop){
        const { time, dt } = frame;
        const carrier = player.attachedToPlayer ? shop.rigNamed(player.attachedToPlayer) : null;
        let speed = 0;
        if(carrier){
            speed = carrier.speed * carrier.heading;
            // Planted in the top of the carrier's head, leaning with them.
            this.group.position.set(carrier.x - Math.sin(carrier.angle || 0) * 44, carrier.head - 6, -10);
        } else {
            this.group.position.set(x + 25, -y, -8);
        }
        this.base.visible = !carrier;
        const wind = clamp(Math.abs(speed) / 14, 0, 1);
        const blend = 1 - Math.exp(-dt * 8);
        this.wind += (wind - this.wind) * blend;
        const stream = Math.abs(speed) > 2 ? -Math.sign(speed) : (this.stream >= 0 ? 1 : -1);
        this.stream += (stream - this.stream) * blend;
        const lean = carrier ? (carrier.angle || 0) - speed * 0.004 : 0;
        this.pole.rotation.z += (lean + Math.sin(time * 1.5) * 0.02 - this.pole.rotation.z) * blend;
        this.materials.cloth.wave.value.set(time * (1 + this.wind), Math.abs(this.stream) < 0.15 ? 0.15 : this.stream, 0.45 + 0.55 * this.wind);
        this.group.visible = player.alive !== false;
    }

    dispose(){
        this.parent.remove(this.group);
        Object.keys(this.materials).forEach(k => this.materials[k].dispose());
        Object.keys(this.geometries).forEach(k => this.geometries[k].dispose());
        this.emblem.dispose();
        this.edge.dispose();
    }
}

// ---- Collect the Boxes: the loot box ----

class Orb {
    constructor(shop){
        this.parent = shop.group;
        this.group = new THREE.Group();
        this.art = this.drawSide();
        this.material = new THREE.MeshPhongMaterial({ map: this.art, emissive: 0x6b4300, specular: 0x666666, shininess: 60 });
        this.edge = outlineMaterial(shop.outline);
        this.box = new THREE.Mesh(shop.bodyGeometry, this.material);
        this.box.add(new THREE.Mesh(shop.bodyGeometry, this.edge));
        this.box.castShadow = true;
        this.glowMap = glowTexture();
        this.beamMap = beamTexture();
        this.glow = new THREE.Mesh(quad, light(this.glowMap, 0xffd23f, 0.9));
        this.beam = new THREE.Mesh(quad, light(this.beamMap, 0xffdf6b, 0.75));
        this.group.add(this.beam, this.glow, this.box);
        this.parent.add(this.group);
        this.pop = 1;
    }

    drawSide(){
        const canvas = makeCanvas(256);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#d98a00';
        ctx.fillRect(0, 0, 256, 256);
        ctx.fillStyle = '#ffc928';
        ctx.fillRect(34, 34, 188, 188);
        ctx.fillStyle = '#fff3c4';
        [[24, 24], [232, 24], [24, 232], [232, 232]].forEach(([x, y]) => {
            ctx.beginPath();
            ctx.arc(x, y, 9, 0, 7);
            ctx.fill();
        });
        ctx.font = "bold 170px 'Arial Rounded MT Bold', Arial, sans-serif";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 22;
        ctx.strokeStyle = '#8a4b00';
        ctx.strokeText('?', 128, 138);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('?', 128, 138);
        return canvasTexture(canvas);
    }

    update(frame, player, x, y){
        const { time, dt, view } = frame;
        if(this.lastX !== undefined && Math.abs(this.lastX - x) > 100) this.pop = 0;
        this.lastX = x;
        this.pop = Math.min(1, this.pop + dt * 3);
        const grow = this.pop < 1 ? 1 - Math.pow(1 - this.pop, 3) * Math.cos(this.pop * 9) : 1;
        // Never less than about 26px on screen.
        const size = Math.max(0.88, 0.5 / view.scale) * grow;
        this.group.position.set(x + 25, -y + 40 + Math.sin(time * 2.6) * 6 + (size - 1) * 20, 0);
        this.box.scale.setScalar(size * (1 + 0.03 * Math.sin(time * 5.2)));
        this.box.rotation.set(0.28, time * 1.7, 0);
        this.glow.position.z = -34;
        this.glow.scale.setScalar(140 * size + Math.sin(time * 4) * 10);
        this.beam.position.set(0, 330, -38);
        this.beam.scale.set(70 * size, 700, 1);
        this.group.visible = player.alive !== false;
    }

    dispose(){
        this.parent.remove(this.group);
        [this.material, this.edge, this.art, this.glowMap, this.beamMap, this.glow.material, this.beam.material].forEach(m => m.dispose());
    }
}

// ---- Football ----

// Truncated icosahedron: each direction belongs to whichever of the 12
// pentagon or 20 hexagon planes it leaves the solid through.
function drawPanels(width, height){
    const phi = (1 + Math.sqrt(5)) / 2;
    const planes = [];
    [[0, 1, phi], [1, phi, 0], [phi, 0, 1]].forEach(([a, b, c]) => {
        [1, -1].forEach(s => [1, -1].forEach(t => {
            const v = a === 0 ? [0, s * b, t * c] : c === 0 ? [s * a, t * b, 0] : [s * a, 0, t * c];
            planes.push({ n: new THREE.Vector3(...v).normalize(), d: 1, pentagon: true });
        }));
    });
    const inverse = 1 / phi;
    [1, -1].forEach(s => [1, -1].forEach(t => {
        [1, -1].forEach(u => planes.push({ n: new THREE.Vector3(s, t, u) }));
        planes.push({ n: new THREE.Vector3(0, s * phi, t * inverse) });
        planes.push({ n: new THREE.Vector3(s * inverse, 0, t * phi) });
        planes.push({ n: new THREE.Vector3(s * phi, t * inverse, 0) });
    }));
    planes.forEach(p => {
        p.n.normalize();
        if(!p.pentagon) p.d = 0.9743;
    });

    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(width, height);
    const seam = 0.022;
    for(let j = 0; j < height; j++){
        const theta = (j + 0.5) / height * Math.PI;
        for(let i = 0; i < width; i++){
            const around = (i + 0.5) / width * Math.PI * 2;
            const x = -Math.cos(around) * Math.sin(theta), y = Math.cos(theta), z = Math.sin(around) * Math.sin(theta);
            let first = 0, second = 0, pentagon = false;
            for(let k = 0; k < planes.length; k++){
                const { n, d } = planes[k];
                const facing = (x * n.x + y * n.y + z * n.z) / d;
                if(facing > first){
                    second = first;
                    first = facing;
                    pentagon = !!planes[k].pentagon;
                } else if(facing > second) second = facing;
            }
            const line = THREE.MathUtils.smoothstep(first - second, seam * 0.45, seam);
            const puff = THREE.MathUtils.smoothstep(first - second, seam, 0.12);
            const c = pentagon ? [44, 44, 60] : [250, 250, 246];
            const at = (j * width + i) * 4;
            for(let k = 0; k < 3; k++) image.data[at + k] = lerp(70, c[k] * (0.86 + 0.14 * puff), line);
            image.data[at + 3] = 255;
        }
    }
    ctx.putImageData(image, 0, 0);
    return canvasTexture(canvas);
}

class Ball {
    constructor(shop){
        this.parent = shop.group;
        this.art = drawPanels(shop.mobile ? 512 : 1024, shop.mobile ? 256 : 512);
        this.geometry = new THREE.SphereBufferGeometry(BALL_SIZE / 2, 48, 32);
        this.material = new THREE.MeshPhongMaterial({ map: this.art, specular: 0x444444, shininess: 50 });
        this.edge = outlineMaterial(shop.outline);
        this.pivot = new THREE.Group();
        this.mesh = new THREE.Mesh(this.geometry, this.material);
        // Off-axis so no seam lines up with the spin.
        this.mesh.rotation.set(0.5, 0.4, 0.2);
        this.mesh.castShadow = true;
        this.hull = new THREE.Mesh(this.geometry, this.edge);
        this.pivot.add(this.mesh);
        this.group = new THREE.Group();
        this.group.add(this.pivot, this.hull);
        this.parent.add(this.group);
        this.angle = 0;
        this.squash = 0;
        this.vy = 0;
    }

    update(frame, player, x, y, shop){
        const { dt } = frame;
        const width = player.width || BALL_SIZE, height = player.height || BALL_SIZE;
        this.angle += ((player.angle || 0) - this.angle) * (1 - Math.exp(-dt * 30));
        const vy = player.yVelocity || 0;
        if(this.vy > 3 && vy < this.vy - 5) this.squash = clamp((this.vy - vy) / 60, 0, 0.22);
        this.vy = vy;
        this.squash *= Math.exp(-dt * 11);
        this.pivot.rotation.z = -this.angle;
        const sy = 1 - this.squash;
        this.group.scale.set(1 + this.squash * 0.6, sy, 1);
        this.group.position.set(x + width / 2, -y + height / 2 * sy, 0);
        shop.addShadow(x + width / 2, y, width * 0.95, 110);
    }

    dispose(){
        this.parent.remove(this.group);
        [this.geometry, this.material, this.edge, this.art].forEach(m => m.dispose());
    }
}

// ---- Breakout: the ball, and the bat that keeps it up ----

const TRAIL = 7;
const BAT = { width: 250, height: 40, depth: 110, proud: 26 };

class Breaker {
    constructor(shop){
        this.parent = shop.group;
        this.sphere = new THREE.SphereBufferGeometry(0.5, 32, 22);
        this.shell = new THREE.MeshPhongMaterial({ color: 0xf4f6ff, emissive: 0x3a4468, specular: 0xffffff, shininess: 90 });
        this.edge = outlineMaterial(shop.outline);
        this.ball = new THREE.Mesh(this.sphere, this.shell);
        this.ball.castShadow = true;
        this.hull = new THREE.Mesh(this.sphere, this.edge);
        this.glowMap = glowTexture();
        this.glow = new THREE.Mesh(quad, light(this.glowMap, 0x9fe8ff, 0.75));
        this.ghosts = Array.from({ length: TRAIL }, (_, i) => new THREE.Mesh(quad, light(this.glowMap, 0x9fe8ff, 0.42 * (1 - i / TRAIL))));
        this.past = [];
        // Rounded ends in another colour, like the original.
        this.grip = new THREE.MeshPhongMaterial({ color: 0xe8453c, emissive: 0x4a100c, specular: 0x999999, shininess: 60 });
        this.metal = new THREE.MeshPhongMaterial({ color: 0xd5dbe8, specular: 0xffffff, shininess: 80 });
        this.middle = new THREE.CylinderBufferGeometry(1, 1, 1, 20).rotateZ(Math.PI / 2);
        this.bat = new THREE.Group();
        const bar = new THREE.Mesh(this.middle, this.metal);
        bar.scale.set(BAT.width - 90, BAT.height / 2, BAT.depth / 2);
        this.bat.add(bar);
        [-1, 1].forEach(side => {
            const sleeve = new THREE.Mesh(this.middle, this.grip), end = new THREE.Mesh(this.sphere, this.grip);
            sleeve.scale.set(34, BAT.height / 2 + 2, BAT.depth / 2 + 2);
            sleeve.position.x = side * (BAT.width / 2 - 45);
            end.scale.set(56, BAT.height + 4, BAT.depth + 4);
            end.position.x = side * (BAT.width / 2 - 28);
            this.bat.add(sleeve, end);
        });
        this.bat.children.forEach(m => { m.castShadow = true; });
        this.parent.add(this.glow, ...this.ghosts, this.ball, this.hull, this.bat);
        this.dip = 0;
        this.pointer = new Pointer(this.parent);
        this.pointer.arrow.material.color.set(0xffffff);
        this.pointer.arrow.material.emissive.set(0x3f8fb0);
    }

    update(frame, player, x, y){
        const { dt, time, waterY } = frame;
        const size = player.width || 90, vy = player.yVelocity || 0;
        const cx = x + size / 2, cy = -y + size / 2;
        this.ball.position.set(cx, cy, 0);
        this.hull.position.copy(this.ball.position);
        this.ball.scale.setScalar(size);
        this.hull.scale.setScalar(size);
        this.glow.position.set(cx, cy, -40);
        this.glow.scale.setScalar(size * (2.1 + 0.1 * Math.sin(time * 9)));

        // It usually comes from below, out of sight.
        this.pointer.update(frame, cx, -cy, size, size);

        // Where it's been, a set distance apart however fast the screen draws.
        const last = this.past[0];
        if(!last || Math.hypot(last.x - cx, last.y - cy) > 24){
            this.past.unshift({ x: cx, y: cy });
            this.past.length = Math.min(this.past.length, TRAIL + 1);
        }
        this.ghosts.forEach((ghost, i) => {
            const at = this.past[i + 1];
            ghost.visible = !!at;
            if(!at) return;
            ghost.position.set(at.x, at.y, -42 - i);
            ghost.scale.setScalar(size * (1.5 - i / TRAIL));
        });

        // Keeps up with the ball, more closely the nearer it is to coming down.
        if(this.batX === undefined) this.batX = cx;
        const away = Math.max(0, waterY - y);
        this.batX += (cx - this.batX) * (1 - Math.exp(-dt * lerp(26, 2.5, clamp(away / 900, 0, 1))));
        if(this.vy > 4 && vy < 0 && away < 160) this.dip = 1;
        this.vy = vy;
        this.dip *= Math.exp(-dt * 8);
        this.bat.position.set(this.batX, -waterY + BAT.proud - BAT.height / 2 - this.dip * 16 + Math.sin(time * 2) * 2, 0);
    }

    dispose(){
        this.parent.remove(this.glow, ...this.ghosts, this.ball, this.hull, this.bat);
        this.pointer.dispose();
        [this.sphere, this.middle, this.shell, this.edge, this.grip, this.metal, this.glowMap, this.glow.material, ...this.ghosts.map(g => g.material)].forEach(m => m.dispose());
    }
}

export { Bomb, Ball, Breaker, Flag, Halo, Orb };
