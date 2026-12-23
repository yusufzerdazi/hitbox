import * as THREE from 'three';
import { GROUND_BACK, GROUND_FRONT, WATER_Y } from '../constants';
import Builder from './builder';
import { toColumns, toLoops, toShapes, toSurfaces } from './outline';
import { bush, crystals, flower, pit, rock, tuft } from './parts';
import { between, pick, seeded, wobble } from './random';

const CAP = 20;                 // grass thickness above the drips
const OVERHANG = 5;             // sideways, past the collision edge
const BEVEL = 10;
const UNDERCUT = 26;            // floating ground leans back to here, clearing heads that bump its underside
const UNDERWATER = 320;         // how far ground that meets the sea goes below it

const THEMES = {
    meadow: { grass: 0x55d35c, light: 0x86e65f, dark: 0x2ba850, soil: 0xa8714a, deep: 0x6b4129, shade: 0x4a2b1c, stones: [0xb98a63, 0xa08672, 0x865c40], plants: true, craters: false, drip: 1 },
    moon: { grass: 0xb9bac0, light: 0xdcdde1, dark: 0x83858e, soil: 0x6a6b80, deep: 0x2b2a40, shade: 0x26263a, stones: [0x9fa1b0, 0x82849a, 0x5a5b72], crystals: [0x8ff0ff, 0xb9a8ff, 0x5cc8f5], plants: false, craters: true, drip: 0.3 },
    snow: { grass: 0xe6f1fd, light: 0xffffff, dark: 0x9fc6e8, soil: 0x93bedd, deep: 0x4a7da8, shade: 0x5d8fb8, stones: [0xc9e4f6, 0xaed2eb, 0x7fb2d6], plants: false, craters: false, drip: 1.25 },
    volcano: { grass: 0x54464f, light: 0x7d6a72, dark: 0x2e252b, soil: 0x43343b, deep: 0x8a2a14, shade: 0x1d1519, stones: [0xff7a1f, 0x64525a, 0x362b31], plants: false, craters: false, drip: 0.6 },
};
const PLAIN = ["plants", "craters", "drip"];       // the entries that aren't colours

const themes = {};
const themeFor = name => {
    if(!themes[name]){
        const paint = hex => new THREE.Color(hex);
        const theme = THEMES[name] || THEMES.meadow;
        themes[name] = Object.keys(theme).reduce((all, k) => ({
            ...all, [k]: Array.isArray(theme[k]) ? theme[k].map(paint) : PLAIN.includes(k) ? theme[k] : paint(theme[k])
        }), {});
    }
    return themes[name];
};

export const sinkIntoSea = p => p.y + p.height >= WATER_Y - 5 ? UNDERWATER : 0;

export function toShape(p){
    const top = -p.y, bottom = -(p.y + p.height);
    const flat = p.type !== "slope";
    return {
        x0: p.x, x1: p.x + p.width,
        top0: flat || p.direction === "up-left" ? top : bottom,
        top1: flat || p.direction !== "up-left" ? top : bottom,
        bottom: bottom - sinkIntoSea(p)
    };
}

// One connected piece of ground. Geometry is relative to `origin`, so the piece
// can shake about its own middle.
export function buildGround(shapes, { isBlocked, avoid = [], mobile, theme: themeName = "meadow" }){
    const theme = themeFor(themeName);
    const x0 = Math.min(...shapes.map(s => s.x0)), x1 = Math.max(...shapes.map(s => s.x1));
    const top = Math.max(...shapes.map(s => Math.max(s.top0, s.top1))), bottom = Math.min(...shapes.map(s => s.bottom));
    const origin = { x: (x0 + x1) / 2, y: top };
    const local = shapes.map(s => ({
        x0: s.x0 - origin.x, x1: s.x1 - origin.x, top0: s.top0 - top, top1: s.top1 - top, bottom: s.bottom - top
    }));
    const rng = seeded(x0 * 3.1 + top);
    const columns = toColumns(local);
    const surfaces = toSurfaces(columns, (x, y) => isBlocked(x + origin.x, y + origin.y));

    // Where the front face is at a given height below the top.
    const undercut = bottom > -WATER_Y ? UNDERCUT : 0;
    const face = y => GROUND_FRONT - undercut * THREE.MathUtils.clamp(-y / (top - bottom), 0, 1);

    const builder = new Builder();
    surfaces.forEach(surface => {
        growGrass(builder, surface, theme, rng, face);
        plant(builder, surface, theme, rng, mobile, avoid.map(([a, b]) => [a - origin.x, b - origin.x]));
    });
    embedStones(builder, columns, theme, rng, face);

    return {
        origin, x0, x1, top, bottom, face,
        soil: buildSoil(columns, theme, top - bottom, face),
        detail: builder.build()
    };
}

function buildSoil(columns, theme, height, face){
    // Sits just under the grass so the two never fight.
    const sunk = columns.map(c => ({ ...c, runs: c.runs.map(r => ({ bottom: r.bottom, top0: r.top0 - 6, top1: r.top1 - 6 })) }));
    const geometry = extrude(toShapes(toLoops(sunk), p => 24), GROUND_FRONT, GROUND_BACK, BEVEL);
    const position = geometry.attributes.position;
    for(let i = 0; i < position.count; i++){
        if(position.getZ(i) > 0) position.setZ(i, position.getZ(i) + face(position.getY(i)) - GROUND_FRONT);
    }
    geometry.computeVertexNormals();
    paintByHeight(geometry, y => THREE.MathUtils.clamp(-y / Math.max(height, 520), 0, 1), theme.soil, theme.deep);
    return geometry;
}

export function extrude(shapes, front, back, bevel){
    const geometry = new THREE.ExtrudeBufferGeometry(shapes, {
        depth: front - back - 2 * bevel, curveSegments: 5,
        bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2,
        UVGenerator: WORLD_UVS
    });
    geometry.translate(0, 0, back + bevel);
    return geometry;
}

const at = (vertices, i) => ({ x: vertices[i * 3], y: vertices[i * 3 + 1], z: vertices[i * 3 + 2] });
const WORLD_UVS = {
    generateTopUV: (geometry, vertices, ...corners) => corners.map(i => at(vertices, i)).map(p => new THREE.Vector2(p.x, p.y)),
    generateSideWallUV: (geometry, vertices, ...corners) => {
        const points = corners.map(i => at(vertices, i));
        const steep = Math.abs(points[0].x - points[1].x) < Math.abs(points[0].y - points[1].y);
        return points.map(p => steep ? new THREE.Vector2(p.z, p.y) : new THREE.Vector2(p.x, p.z));
    }
};

export function paintByHeight(geometry, fraction, high, low){
    const p = geometry.attributes.position;
    const colours = new Float32Array(p.count * 3);
    const mix = new THREE.Color();
    for(let i = 0; i < p.count; i++) mix.copy(high).lerp(low, fraction(p.getY(i))).toArray(colours, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
}

// Height and smoothed normal of a surface at any x. Heights are exactly the
// collision line; only the shading is rounded off.
function sampler(points){
    const slopes = points.slice(1).map((p, i) => (p.y - points[i].y) / (p.x - points[i].x));
    const corner = i => (slopes[Math.max(i - 1, 0)] + slopes[Math.min(i, slopes.length - 1)]) / 2;
    let segment = 0;
    return x => {
        while(segment < slopes.length - 1 && x > points[segment + 1].x) segment++;
        while(segment > 0 && x < points[segment].x) segment--;
        const a = points[segment], b = points[segment + 1];
        const reach = Math.min(70, (b.x - a.x) / 2);
        const cx = THREE.MathUtils.clamp(x, a.x, b.x);
        let slope = slopes[segment];
        if(cx < a.x + reach) slope += (corner(segment) - slope) * (1 - (cx - a.x) / reach);
        else if(cx > b.x - reach) slope += (corner(segment + 1) - slope) * (1 - (b.x - cx) / reach);
        return { y: a.y + slopes[segment] * (cx - a.x), slope };
    };
}

// The grass cap: a flat top that rolls over the front edge into uneven drips.
function growGrass(builder, { points, openLeft, openRight }, theme, rng, face){
    const start = points[0].x - (openLeft ? OVERHANG : 0), end = points[points.length - 1].x + (openRight ? OVERHANG : 0);
    const sample = sampler(points);

    const stations = [];
    let x = start;
    while(x < end){
        let width = between(rng, 30, 66);
        if(end - x - width < 26) width = end - x;
        const length = (between(rng, 9, 24) + (rng() > 0.8 ? 16 : 0)) * theme.drip;
        const middle = x + width / 2;
        for(let i = 0; i < 7; i++){
            const u = -Math.cos(i / 7 * Math.PI);
            stations.push({ x: middle + u * width / 2, drip: Math.sqrt(1 - u * u), length });
        }
        x += width;
    }
    stations.push({ x: end, drip: 0, length: 0 });
    // Kinks in the ground need a station of their own to stay exact.
    points.slice(1, -1).forEach(p => {
        const i = stations.findIndex(s => s.x >= p.x);
        if(i > 0 && stations[i].x - p.x > 0.5 && p.x - stations[i - 1].x > 0.5){
            const a = stations[i - 1], b = stations[i], t = (p.x - a.x) / (b.x - a.x);
            stations.splice(i, 0, { x: p.x, drip: a.drip + (b.drip - a.drip) * t, length: Math.max(a.length, b.length) });
        } else if(i > 0){
            (stations[i].x - p.x <= 0.5 ? stations[i] : stations[i - 1]).x = p.x;
        }
    });

    const positions = [], slopes = [], ring = 11;
    stations.forEach(station => {
        const { y, slope } = sample(station.x);
        const edge = Math.min(openLeft ? station.x - start : Infinity, openRight ? end - station.x : Infinity);
        const rounding = edge < 12 ? 12 - Math.sqrt(144 - (12 - edge) * (12 - edge)) : 0;
        const p = station.drip, hang = CAP + station.length * p, h = y - rounding * 0.7;
        slopes.push(slope);
        [
            [GROUND_BACK - 6, -34], [GROUND_BACK - 6, -8], [GROUND_BACK + 6, 0], [-140, 0], [-50, 0], [GROUND_FRONT - 18, 0], [GROUND_FRONT - 3, -2.5],
            [GROUND_FRONT + 5 + 2 * p, -9], [GROUND_FRONT + 8 + 4 * p, -CAP * 0.8 - station.length * 0.3 * p],
            [GROUND_FRONT + 6 + 3 * p, -hang * 0.92], [face(h - hang - 3) - 1, -hang - 3]
        ].forEach(([z, dy]) => positions.push(station.x, h + dy, z));
        station.y = y;
        station.bottom = h - hang;
    });
    const indices = [];
    for(let i = 0; i + 1 < stations.length; i++){
        for(let j = 0; j + 1 < ring; j++){
            const a = i * ring + j, b = a + ring;
            indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const normals = geometry.attributes.normal;

    const from = builder.count;
    const paint = new THREE.Color();
    for(let i = 0; i < stations.length; i++){
        const length = Math.hypot(slopes[i], 1);
        for(let j = 0; j < ring; j++){
            const k = i * ring + j;
            const flat = j >= 2 && j <= 6;
            const px = positions[k * 3], pz = positions[k * 3 + 2];
            if(j >= 9) paint.copy(theme.dark);
            else if(j === 8) paint.copy(theme.grass).lerp(theme.dark, 0.35);
            else if(j >= 6) paint.copy(theme.light);
            else paint.copy(theme.grass).lerp(theme.light, 0.55 * wobble(px * 1.3 + pz * 2.2) + (j === 5 ? 0.2 : 0));
            builder.vertex(px, positions[k * 3 + 1], pz,
                flat ? -slopes[i] / length : normals.getX(k), flat ? 1 / length : normals.getY(k), flat ? 0 : normals.getZ(k), paint);
        }
    }
    indices.forEach(i => builder.indices.push(from + i));

    // Close both ends.
    [[0, -1], [stations.length - 1, 1]].forEach(([i, side]) => {
        const first = builder.count;
        for(let j = 0; j < ring; j++){
            const k = (i * ring + j) * 3;
            builder.vertex(positions[k], positions[k + 1], positions[k + 2], side, 0, 0, j >= 8 ? theme.dark : theme.grass);
        }
        for(let j = 1; j + 1 < ring; j++){
            if(side > 0) builder.triangle(first, first + j, first + j + 1);
            else builder.triangle(first, first + j + 1, first + j);
        }
    });

    // A crisp painted shadow under the drips.
    let previous = null;
    stations.forEach(({ x: sx, y, bottom }) => {
        const cx = THREE.MathUtils.clamp(sx, points[0].x + 8, points[points.length - 1].x - 8);
        const upper = builder.vertex(cx, y - 14, face(y - 14) + 0.8, 0, 0, 1, theme.shade);
        const lower = builder.vertex(cx, bottom - 11, face(bottom - 11) + 0.8, 0, 0, 1, theme.shade);
        if(previous){
            builder.triangle(previous.lower, lower, upper);
            builder.triangle(previous.lower, upper, previous.upper);
        }
        previous = { upper, lower };
    });
}

// Everything tall grows behind the lane. In front of it only low sprigs, so
// legs always show.
function plant(builder, { points }, theme, rng, mobile, avoid){
    if(!theme.plants) return litter(builder, points, theme, rng, mobile);
    const sample = sampler(points);
    const last = points[points.length - 1].x - 24;
    const spacing = mobile ? 1.8 : 1;
    const taken = x => avoid.some(([a, b]) => x > a && x < b);
    for(let x = points[0].x + between(rng, 24, 60); x < last; x += between(rng, 28, 95) * spacing){
        if(taken(x)) continue;
        const { y } = sample(x), z = between(rng, -205, -75), roll = rng();
        if(roll < 0.5) tuft(builder, rng, x, y, z, between(rng, 18, 34), theme.light, theme.dark);
        else if(roll < 0.76) flower(builder, rng, x, y, z, between(rng, 20, 36));
        else if(roll < 0.9) rock(builder, rng, x, y + 2, z, between(rng, 7, 16));
        else bush(builder, rng, x, y - 4, Math.min(z, -130), between(rng, 26, 42), theme.grass, theme.dark);
    }
    for(let x = points[0].x + 20; x < last; x += between(rng, 50, 170) * spacing){
        if(taken(x)) continue;
        const { y } = sample(x);
        tuft(builder, rng, x, y - 1, GROUND_FRONT - between(rng, 6, 14), between(rng, 7, 10), theme.light, theme.dark);
    }
}

// What lies about where nothing grows: loose rock, and craters on the moon.
function litter(builder, points, theme, rng, mobile){
    const sample = sampler(points);
    const end = points[points.length - 1].x;
    for(let x = points[0].x + between(rng, 30, 90); x < end - 50; x += between(rng, 60, 170) * (mobile ? 1.6 : 1)){
        const z = between(rng, -200, -70), size = Math.min(between(rng, 14, 44), (x - points[0].x) * 0.7, (end - x) * 0.7);
        const { y, slope } = sample(x);
        if(theme.craters && rng() < 0.62){
            const flat = Math.abs(sample(x - size).y + slope * size - y) + Math.abs(sample(x + size).y - slope * size - y);
            // On a bend the rim would float.
            if(flat < 3) pit(builder, x, y, THREE.MathUtils.clamp(z, GROUND_BACK + size, -50 - size * 0.6), size, -Math.PI / 2, Math.atan(slope), theme);
        }
        else rock(builder, rng, x, y + 1, z, between(rng, 6, 19), 0.7, pick(rng, theme.stones));
    }
}

function embedStones(builder, columns, theme, rng, face){
    const left = columns[0].x0 + 34, right = columns[columns.length - 1].x1 - 46;
    columns.forEach(({ x0, x1, runs }) => runs.forEach(run => {
        const tallest = Math.min(Math.max(run.top0, run.top1) - run.bottom, 900);
        const count = (x1 - x0) * tallest / 21000;
        for(let i = 0; i < Math.floor(count) + (rng() < count % 1 ? 1 : 0); i++){
            const size = between(rng, 7, 22), x = THREE.MathUtils.clamp(between(rng, x0, x1), left, right);
            const top = run.top0 + (run.top1 - run.top0) * (x - x0) / (x1 - x0);
            const y = top - 70 - rng() * tallest, paint = pick(rng, theme.stones);
            if(y < run.bottom + 30) continue;
            if(theme.crystals && rng() > 0.45){
                // Mostly bare rock, with something shining in it now and then.
                if(rng() > 0.7) crystals(builder, rng, x, y, face(y) + 1, size * 1.3, theme.crystals);
                continue;
            }
            rock(builder, rng, x, y, face(y) - size * 0.35, size, 0.7, paint);
            if(rng() > 0.6) rock(builder, rng, x + size * 1.3, y - size * 0.4, face(y) - size * 0.2, size * 0.5, 0.7, paint);
        }
    }));
}
