import * as THREE from 'three';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils';
import { PALETTE } from '../constants';

export const BODY = { width: 48, height: 47, depth: 42, radius: 7 };
export const SEGMENT = 13;          // thigh and shin length
export const LIMB_RADIUS = 3.7;
export const ANKLE = 8;             // ankle height above the sole
export const TOE = 12;              // ankle to toe / heel, along the shoe
export const HEEL = 6;

// Box with rounded edges. `front` is 1 on the +z face, which carries the
// avatar, and uv is planar on each side so art isn't stretched by the bevel.
export function roundedBox(width, height, depth, radius, bevel = 3, flat = 3){
    const segments = 2 * bevel + flat;
    const geometry = new THREE.BoxBufferGeometry(2, 2, 2, segments, segments, segments);
    const position = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    const uv = geometry.attributes.uv;
    const half = [width / 2, height / 2, depth / 2];
    const front = new Float32Array(position.count);

    // Even grid lines become: evenly spaced angles in the bevels, plus a few
    // lines across the flat part.
    const place = (t, h) => {
        const i = Math.round((t + 1) / 2 * segments);
        const inner = h - radius;
        if(i <= bevel) return -inner - radius * Math.tan((bevel - i) / bevel * Math.PI / 4);
        if(i >= segments - bevel) return inner + radius * Math.tan((i - segments + bevel) / bevel * Math.PI / 4);
        return -inner + 2 * inner * (i - bevel) / flat;
    };
    const p = new THREE.Vector3(), core = new THREE.Vector3(), n = new THREE.Vector3();
    for(let i = 0; i < position.count; i++){
        const nx = Math.abs(normal.getX(i)), ny = Math.abs(normal.getY(i));
        front[i] = normal.getZ(i) > 0.5 ? 1 : 0;
        const sign = normal.getX(i) + normal.getY(i) + normal.getZ(i);
        p.set(place(position.getX(i), half[0]), place(position.getY(i), half[1]), place(position.getZ(i), half[2]));
        core.set(
            THREE.MathUtils.clamp(p.x, radius - half[0], half[0] - radius),
            THREE.MathUtils.clamp(p.y, radius - half[1], half[1] - radius),
            THREE.MathUtils.clamp(p.z, radius - half[2], half[2] - radius)
        );
        n.subVectors(p, core).normalize();
        p.copy(core).addScaledVector(n, radius);
        position.setXYZ(i, p.x, p.y, p.z);
        normal.setXYZ(i, n.x, n.y, n.z);
        const across = nx > 0.5 ? -p.z * sign / depth : p.x / width * (ny > 0.5 ? 1 : sign);
        const up = ny > 0.5 ? -p.z * sign / depth : p.y / height;
        uv.setXY(i, across + 0.5, up + 0.5);
    }
    geometry.setAttribute('front', new THREE.BufferAttribute(front, 1));
    return geometry;
}

// Vertex colour plus how far to replace it with the instance's own colour.
function paint(geometry, colour, tint){
    const count = geometry.attributes.position.count;
    const c = new THREE.Color(colour);
    const colours = new Float32Array(count * 3);
    const mask = new Float32Array(count).fill(tint);
    for(let i = 0; i < count; i++) c.toArray(colours, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.setAttribute('tintMask', new THREE.BufferAttribute(mask, 1));
    geometry.deleteAttribute('uv');
    geometry.deleteAttribute('front');
    return geometry;
}

function merge(parts){
    const merged = BufferGeometryUtils.mergeBufferGeometries(parts);
    parts.forEach(p => p.dispose());
    return merged;
}

// Joint to joint along +y, starting at the origin, with a ball at each end so
// thigh and shin read as one bending leg.
export function limb(mobile){
    const sides = mobile ? 8 : 12;
    const points = [];
    for(let i = 0; i <= 4; i++){
        const a = -Math.PI / 2 + i / 4 * Math.PI / 2;
        points.push(new THREE.Vector2(Math.max(Math.cos(a) * LIMB_RADIUS, 0.001), Math.sin(a) * LIMB_RADIUS));
    }
    for(let i = 0; i <= 4; i++){
        const a = i / 4 * Math.PI / 2;
        points.push(new THREE.Vector2(Math.max(Math.cos(a) * LIMB_RADIUS, 0.001), SEGMENT + Math.sin(a) * LIMB_RADIUS));
    }
    return paint(new THREE.LatheBufferGeometry(points, sides), 0xffffff, 1);
}

// A chunky trainer pointing along +x with its ankle at the origin.
export function shoe(){
    const length = TOE + HEEL + 2;
    const middle = (TOE - HEEL) / 2;
    const sole = roundedBox(length + 1.5, 4.4, 13, 2, 2, 1);
    sole.translate(middle, -ANKLE + 2.2, 0);

    const upper = roundedBox(length - 1, 10, 11, 4, 3, 2);
    const p = upper.attributes.position;
    for(let i = 0; i < p.count; i++){
        const forward = THREE.MathUtils.smoothstep(p.getX(i), -3, length / 2);
        if(p.getY(i) > -2) p.setY(i, -2 + (p.getY(i) + 2) * (1 - 0.5 * forward));
        p.setZ(i, p.getZ(i) * (1 + 0.1 * forward));
    }
    upper.computeVertexNormals();
    upper.translate(middle, -ANKLE + 7.4, 0);

    const toe = roundedBox(7, 5, 12.4, 2.4, 2, 1);
    toe.translate(TOE - 2.4, -ANKLE + 5, 0);

    const cuff = new THREE.TorusBufferGeometry(3.4, 2.1, 8, 14);
    cuff.rotateX(Math.PI / 2);
    cuff.translate(-0.4, 2.8, 0);

    return merge([
        paint(sole, PALETTE.cream, 0),
        paint(upper, 0xffffff, 1),
        paint(toe, PALETTE.cream, 0),
        paint(cuff, PALETTE.cream, 0)
    ]);
}

export function sweatDrop(){
    const geometry = new THREE.SphereBufferGeometry(2.6, 10, 8);
    const p = geometry.attributes.position;
    for(let i = 0; i < p.count; i++){
        const y = p.getY(i);
        if(y <= 0) continue;
        const pinch = 1 - 0.75 * y / 2.6;
        p.setXYZ(i, p.getX(i) * pinch, y * 1.9, p.getZ(i) * pinch);
    }
    geometry.computeVertexNormals();
    return paint(geometry, 0xffffff, 1);
}

// Unit quad lying on the ground.
export function groundQuad(){
    const geometry = new THREE.PlaneBufferGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);
    return geometry;
}
