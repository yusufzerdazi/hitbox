import * as THREE from 'three';

// Collects many small painted parts into one vertex-coloured geometry, so a
// whole house or meadow costs a single draw call.

// A box with its edges cut off, as polygons of { signs, axis } corners.
const BOX_POLYGONS = (() => {
    const corner = (signs, axis) => ({ signs, axis });
    const place = ({ signs, axis }) => new THREE.Vector3(...signs.map((s, k) => s * (k === axis ? 1 : 0.7)));
    const polygon = (normal, points) => {
        const n = new THREE.Vector3(...normal).normalize();
        const centre = points.reduce((sum, p) => sum.add(place(p)), new THREE.Vector3()).divideScalar(points.length);
        const u = place(points[0]).sub(centre).normalize();
        const v = new THREE.Vector3().crossVectors(n, u);
        const angle = p => {
            const d = place(p).sub(centre);
            return Math.atan2(d.dot(v), d.dot(u));
        };
        return { normal: n.toArray(), points: points.slice().sort((a, b) => angle(a) - angle(b)) };
    };
    const both = [-1, 1];
    const polygons = [];
    const mix = (a, av, b, bv, c, cv) => { const s = [0, 0, 0]; s[a] = av; s[b] = bv; s[c] = cv; return s; };
    for(let a = 0; a < 3; a++){
        const b = (a + 1) % 3, c = (a + 2) % 3;
        both.forEach(s => {
            polygons.push(polygon(mix(a, s, b, 0, c, 0),
                [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => corner(mix(a, s, b, p, c, q), a))));
            both.forEach(t => polygons.push(polygon(mix(a, s, b, t, c, 0),
                [-1, 1].reduce((list, q) => list.concat(corner(mix(a, s, b, t, c, q), a), corner(mix(a, s, b, t, c, q), b)), []))));
        });
    }
    both.forEach(x => both.forEach(y => both.forEach(z =>
        polygons.push(polygon([x, y, z], [0, 1, 2].map(axis => corner([x, y, z], axis)))))));
    return polygons;
})();

const position = new THREE.Vector3();
const normal = new THREE.Vector3();
const normalMatrix = new THREE.Matrix3();
const IDENTITY = new THREE.Matrix4();

class Builder {
    constructor(){
        this.positions = [];
        this.normals = [];
        this.colours = [];
        this.sways = [];
        this.indices = [];
    }

    get count(){
        return this.positions.length / 3;
    }

    vertex(x, y, z, nx, ny, nz, colour, sway = 0){
        this.positions.push(x, y, z);
        this.normals.push(nx, ny, nz);
        this.colours.push(colour.r, colour.g, colour.b);
        this.sways.push(sway);
        return this.count - 1;
    }

    triangle(a, b, c){
        this.indices.push(a, b, c);
    }

    // paint is a Color, or (x, y, z in the part's own space) => Color.
    // bend is how far the top of the part moves in the wind.
    add(geometry, matrix, paint, bend = 0){
        const from = this.count;
        const p = geometry.attributes.position, n = geometry.attributes.normal;
        normalMatrix.getNormalMatrix(matrix);
        for(let i = 0; i < p.count; i++){
            position.fromBufferAttribute(p, i);
            normal.fromBufferAttribute(n, i).applyMatrix3(normalMatrix).normalize();
            const colour = typeof paint === "function" ? paint(position.x, position.y, position.z) : paint;
            const sway = bend && Math.max(0, position.y) * bend;
            position.applyMatrix4(matrix);
            this.vertex(position.x, position.y, position.z, normal.x, normal.y, normal.z, colour, sway);
        }
        if(geometry.index){
            const index = geometry.index.array;
            for(let i = 0; i < index.length; i++) this.indices.push(from + index[i]);
        } else {
            for(let i = 0; i < p.count; i++) this.indices.push(from + i);
        }
    }

    // Box centred on (x, y, z) with edges cut by `cut`.
    box(x, y, z, width, height, depth, colour, cut = 3, matrix = IDENTITY){
        const half = [width / 2, height / 2, depth / 2];
        const c = Math.min(cut, half[0], half[1], half[2]);
        normalMatrix.getNormalMatrix(matrix);
        BOX_POLYGONS.forEach(polygon => {
            normal.fromArray(polygon.normal).applyMatrix3(normalMatrix).normalize();
            const from = this.count;
            polygon.points.forEach(({ signs, axis }) => {
                position.set(
                    x + signs[0] * (half[0] - (axis === 0 ? 0 : c)),
                    y + signs[1] * (half[1] - (axis === 1 ? 0 : c)),
                    z + signs[2] * (half[2] - (axis === 2 ? 0 : c))
                ).applyMatrix4(matrix);
                this.vertex(position.x, position.y, position.z, normal.x, normal.y, normal.z, colour);
            });
            for(let i = 2; i < polygon.points.length; i++) this.triangle(from, from + i - 1, from + i);
        });
    }

    build(){
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
        geometry.setAttribute('sway', new THREE.Float32BufferAttribute(this.sways, 1));
        geometry.setIndex(this.indices);
        return geometry;
    }
}

export default Builder;
