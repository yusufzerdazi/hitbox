import * as THREE from 'three';
import { roundedBox } from '../backdrop/shapes';
import { between, pick } from './random';

// Small hand-made models that get baked into a Builder.

const ROCK = roundedBox(1.7, 1.7, 1.7, 0.55, 1);
export const BLOB = new THREE.SphereBufferGeometry(1, 10, 8);
// Foliage is made of soft cubes, like the characters and the far scenery.
export const PUFF = roundedBox(2, 2, 2, 0.62, 2);
const SMALL_BLOB = new THREE.SphereBufferGeometry(1, 6, 4);
const BLADE = (() => {
    const geometry = new THREE.ConeBufferGeometry(1, 1, 3);
    geometry.translate(0, 0.5, 0);
    return geometry;
})();
export const CYLINDER = new THREE.CylinderBufferGeometry(1, 1, 1, 14);

const matrix = new THREE.Matrix4();
const euler = new THREE.Euler();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const place = new THREE.Vector3();

// The result is reused by the next call.
export function transform(x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0){
    return matrix.compose(place.set(x, y, z), quaternion.setFromEuler(euler.set(rx, ry, rz)), scale.set(sx, sy, sz));
}

const colour = hex => new THREE.Color(hex);
const STONES = [0x9b8f86, 0xb3a596, 0x857a78].map(colour);
const PETALS = [0xffffff, 0xff8fc0, 0xffd84d, 0xb79bff].map(colour);
const STEM = colour(0x2fa84a);
const POLLEN = colour(0xffc02e);

export function rock(builder, rng, x, y, z, size, flatten = 0.7, paint = pick(rng, STONES)){
    builder.add(ROCK, transform(x, y, z, size, size * flatten, size * 0.8, rng() * 3, rng() * 3, rng() * 0.5), paint);
}

// A few spikes growing out of one spot, towards the camera.
const SPIKE = new THREE.OctahedronBufferGeometry(1, 0);
export function crystals(builder, rng, x, y, z, size, paints){
    const lean = between(rng, 0, Math.PI * 2);
    [[0, 1], [-0.75, 0.68], [0.8, 0.56]].forEach(([turn, length], i) => {
        const a = lean + turn, long = size * length;
        builder.add(SPIKE, transform(x - Math.sin(a) * long * 0.8, y + Math.cos(a) * long * 0.8, z, size * 0.24, long, size * 0.24, 0.35, 0.5 * i, a),
            paints[i % paints.length]);
    });
}

// A small crater: a dark dish with a pale raised rim. `tilt` lays it down
// (0 faces the camera), `lean` follows a slope.
const RIM = new THREE.TorusBufferGeometry(1, 0.2, 5, 16);
const DISH = new THREE.CircleBufferGeometry(1, 16);
export function pit(builder, x, y, z, size, tilt, lean, theme){
    // Laid flat, the shape's own depth points up.
    const place = (depth) => {
        const at = new THREE.Matrix4().makeRotationZ(lean).multiply(new THREE.Matrix4().makeRotationX(tilt));
        at.scale(scale.set(size, size, depth));
        return at.setPosition(x, y, z);
    };
    const shade = new THREE.Color();
    builder.add(RIM, place(size * 0.55), tilt ? theme.light : theme.grass);
    const dish = place(1);
    dish.setPosition(x + (tilt ? -Math.sin(lean) * 0.9 : 0), y + (tilt ? 0.9 : 0), z + (tilt ? 0 : 0.9));
    builder.add(DISH, dish, (px, py) => shade.copy(theme.dark).lerp(theme.shade, THREE.MathUtils.clamp(0.45 + py * 0.5 - px * 0.3, 0, 1)));
}

export function tuft(builder, rng, x, y, z, height, light, dark){
    const blades = 5;
    for(let i = 0; i < blades; i++){
        const lean = (i / (blades - 1) - 0.5) * 1.1 + between(rng, -0.1, 0.1);
        const h = height * between(rng, 0.7, 1) * (1 - Math.abs(lean) * 0.5);
        builder.add(BLADE, transform(x + lean * height * 0.3, y - 1, z + between(rng, -4, 4), height * 0.11, h, height * 0.11, 0, rng() * 3, -lean),
            (px, py) => py > 0.5 ? light : dark, height * 0.1);
    }
}

export function flower(builder, rng, x, y, z, height){
    const petals = pick(rng, PETALS), size = height * 0.17, bend = 0.035 * height;
    builder.add(BLADE, transform(x, y - 1, z, 1.6, height, 1.6), STEM, bend);
    const heads = new THREE.Matrix4();
    for(let i = 0; i < 5; i++){
        const a = i / 5 * Math.PI * 2;
        heads.copy(transform(x + Math.cos(a) * size, y + height + Math.sin(a) * size, z + 2, size * 0.75, size * 0.75, size * 0.4));
        addSwaying(builder, SMALL_BLOB, heads, petals, bend);
    }
    heads.copy(transform(x, y + height, z + 4, size * 0.6, size * 0.6, size * 0.5));
    addSwaying(builder, SMALL_BLOB, heads, POLLEN, bend);
}

// Moves as one piece rather than bending.
function addSwaying(builder, geometry, at, paint, sway){
    const from = builder.sways.length;
    builder.add(geometry, at, paint);
    for(let i = from; i < builder.sways.length; i++) builder.sways[i] = sway;
}

export function bush(builder, rng, x, y, z, size, light, dark){
    const lobes = [[-0.62, 0.36, 0.5, 0.42], [0.66, 0.3, 0.44, 0.36], [0.04, 0.56, 0.56, 0.62]];
    const shade = new THREE.Color();
    lobes.forEach(([dx, dy, w, h], i) => {
        const s = size * between(rng, 0.92, 1.1);
        builder.add(PUFF, transform(x + dx * size, y + dy * size, z + (i === 2 ? -8 : 8), w * s, h * s, w * s * 0.8, 0, between(rng, -0.25, 0.25), 0),
            (px, py) => shade.copy(dark).lerp(light, THREE.MathUtils.clamp(py * 0.55 + 0.6, 0, 1)));
    });
}
