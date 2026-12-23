import * as THREE from 'three';
import { GROUND_FRONT, TEAM_COLOURS } from '../constants';
import Builder from './builder';

// Behind the ball as well as the players: the football is 200 across.
const FRAME_FRONT = -122;
const FRAME_BACK = -222;
const POST = 30;

const WHITE = new THREE.Color(0xffffff);

// A team gate: candy-striped frame and net behind the play, a lit pad on the
// ground and a wash of team colour. `floor` is the ground's scene y.
export function buildGoal(p, floor, materials){
    const team = new THREE.Color(TEAM_COLOURS[p.colour] || p.colour || 0xffffff);
    const deep = team.clone().multiplyScalar(0.7), pale = team.clone().lerp(WHITE, 0.55);
    const W = p.width, H = -p.y - floor;
    const origin = { x: p.x + W / 2, y: floor };
    const builder = new Builder();

    const stripes = (x, y, z, length, axis) => {
        const count = Math.round(length / 68), size = length / count;
        for(let i = 0; i < count; i++){
            const along = (i + 0.5) * size - length / 2, paint = i % 2 ? WHITE : team;
            if(axis === "y") builder.box(x, y + along, z, POST, size, POST, paint, 5);
            else if(axis === "x") builder.box(x + along, y, z, size, POST, POST, paint, 5);
            else builder.box(x, y, z + along, POST, POST, size, paint, 5);
        }
    };
    const inset = W / 2 - POST / 2;
    [-inset, inset].forEach(x => {
        [FRAME_FRONT, FRAME_BACK].forEach(z => {
            stripes(x, (H - POST) / 2, z, H - POST, "y");
            builder.box(x, 14, z, POST + 24, 28, POST + 24, deep, 6);
        });
        stripes(x, H - POST / 2, (FRAME_FRONT + FRAME_BACK) / 2, FRAME_FRONT - FRAME_BACK - POST, "z");
        // Lamps on the corners.
        builder.box(x, H + 14, FRAME_FRONT, POST + 14, 28, POST + 14, pale, 8);
    });
    [FRAME_FRONT, FRAME_BACK].forEach(z => stripes(0, H - POST / 2, z, W, "x"));

    // Pad: barely proud of the grass, so it never covers feet.
    const padBack = -210, padDepth = GROUND_FRONT - 14 - padBack, padMiddle = padBack + padDepth / 2;
    builder.box(0, 0, padMiddle, W - 6, 2.4, padDepth, deep, 1);
    const chevrons = 5;
    for(let i = 0; i < chevrons; i++) builder.box((i - (chevrons - 1) / 2) * W / chevrons, 1.2, padMiddle, W / chevrons * 0.5, 1.6, padDepth - 26, pale, 0.5);

    // Banner
    const bannerW = 190, bannerH = 230, by = H - POST - 8;
    const banner = new THREE.Shape([[-1, 0], [-1, -1], [0, -0.78], [1, -1], [1, 0]].map(([x, y]) => new THREE.Vector2(x * bannerW / 2, y * bannerH)));
    const cloth = new THREE.ExtrudeBufferGeometry(banner, { depth: 5, bevelEnabled: false });
    builder.add(cloth, new THREE.Matrix4().setPosition(0, by, FRAME_FRONT + 4), deep);
    builder.add(cloth, new THREE.Matrix4().makeScale(0.84, 0.88, 1).setPosition(0, by, FRAME_FRONT + 7), team);
    cloth.dispose();
    const star = new THREE.Shape(Array.from({ length: 10 }, (_, i) => {
        const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 22 : 52;
        return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
    }));
    const emblem = new THREE.ExtrudeBufferGeometry(star, { depth: 4, bevelEnabled: false });
    builder.add(emblem, new THREE.Matrix4().setPosition(0, by - 92, FRAME_FRONT + 13), WHITE);
    emblem.dispose();

    const group = new THREE.Group();
    group.position.set(origin.x, origin.y, 0);
    const frame = new THREE.Mesh(builder.build(), materials.painted);
    frame.castShadow = frame.receiveShadow = true;
    group.add(frame);

    const owned = [frame.geometry];
    const plane = (w, h) => {
        const geometry = new THREE.PlaneBufferGeometry(w, h);
        owned.push(geometry);
        return geometry;
    };
    const netting = (w, h) => {
        const geometry = plane(w, h), uv = geometry.attributes.uv;
        for(let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 40, uv.getY(i) * h / 40);
        return new THREE.Mesh(geometry, materials.net);
    };
    const back = netting(W - POST, H - POST);
    back.position.set(0, (H - POST) / 2, FRAME_BACK);
    group.add(back);
    [-inset, inset].forEach(x => {
        const side = netting(FRAME_FRONT - FRAME_BACK, H - POST);
        side.rotation.y = Math.PI / 2;
        side.position.set(x, (H - POST) / 2, (FRAME_FRONT + FRAME_BACK) / 2);
        group.add(side);
    });
    const glow = materials.glow(team, 0.55);
    const wash = new THREE.Mesh(plane(W - POST, H * 0.8), glow);
    wash.position.set(0, H * 0.4, FRAME_FRONT - 20);
    group.add(wash);

    return {
        group, x0: p.x, x1: p.x + W,
        update: ({ time }) => { glow.opacity = 0.5 + 0.12 * Math.sin(time * 2.2 + origin.x); },
        dispose: () => { owned.forEach(g => g.dispose()); glow.dispose(); }
    };
}
