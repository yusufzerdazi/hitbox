import * as THREE from 'three';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils';

// Small deterministic generator, so the scenery is the same for everyone.
export function seededRandom(seed){
    let s = seed;
    return () => {
        s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function roundedBox(width, height, depth, radius, segments = 2){
    const n = segments * 2 + 1;
    const geometry = new THREE.BoxBufferGeometry(1, 1, 1, n, n, n);
    const position = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    const r = Math.min(radius, width / 2, height / 2, depth / 2);
    const inner = new THREE.Vector3(width / 2 - r, height / 2 - r, depth / 2 - r);
    const p = new THREE.Vector3(), core = new THREE.Vector3();
    // The middle segment of each side is the flat face; the rest wrap the edge.
    const spread = (v, half) => {
        const step = Math.round((v + 0.5) * n);
        const t = step <= segments ? step / segments - 1 : (step - segments - 1) / segments;
        return step <= segments ? -half + r * Math.tan(t * Math.PI / 4) : half + r * Math.tan(t * Math.PI / 4);
    };
    for(let i = 0; i < position.count; i++){
        p.set(
            spread(position.getX(i), inner.x),
            spread(position.getY(i), inner.y),
            spread(position.getZ(i), inner.z)
        );
        core.copy(p).clamp(inner.clone().negate(), inner);
        p.sub(core).normalize();
        normal.setXYZ(i, p.x, p.y, p.z);
        position.setXYZ(i, core.x + p.x * r, core.y + p.y * r, core.z + p.z * r);
    }
    return geometry;
}

// Merge [{ geometry, part, at: [x, y, z], turn, flat }] into one geometry whose
// `part` attribute picks a colour slot in the scenery material.
export function assemble(pieces){
    const geometries = pieces.map(({ geometry, part = 0, at = [0, 0, 0], turn = 0, flat }) => {
        let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
        geometry.dispose();
        if(flat) g.computeVertexNormals();
        g.deleteAttribute('uv');
        if(turn) g.rotateZ(turn);
        g.translate(at[0], at[1], at[2]);
        g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(part), 1));
        return g;
    });
    const merged = BufferGeometryUtils.mergeBufferGeometries(geometries);
    geometries.forEach(g => g.dispose());
    return merged;
}
