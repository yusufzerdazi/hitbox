import * as THREE from 'three';
import { roundedBox } from './backdrop/shapes';
import Materials from './world/materials';
import { buildGround, toShape } from './world/ground';
import { buildWall } from './world/walls';
import { buildTree } from './world/trees';
import { buildHouse } from './world/house';
import { buildGoal } from './world/goals';
import { groupTouching } from './world/outline';
import Crumble, { buildCracks } from './world/crumble';
import DeathWall from './world/deathWall';
import Zone from './world/zone';
import Gates from './world/gates';
import { buildBricks } from './world/bricks';
import { themeOf } from './constants';

const SCENERY = ["border", "house", "roof", "trunk", "leaves", "backgroundleaves", "goal", "brick"];
const CHECKS_PER_FRAME = 24;    // platforms compared with what was built
const SHAKE_TIME = 0.35;

const contains = (s, x, y) => x > s.x0 && x < s.x1 && y > s.bottom && y < Math.max(s.top0, s.top1);
const sameShape = (a, p) => a.platform === p && a.x === p.x && a.y === p.y && a.width === p.width &&
    a.height === p.height && a.type === p.type && a.direction === p.direction;

// Level geometry. The server sends a flat list of shapes; this groups them back
// into things (a stretch of ground, a tree, a house) and keeps one entry in
// `pieces` for each: { group, x0, x1, update?(frame), dispose() }.
class World {
    constructor(scene){
        this.scene = scene;
        this.group = new THREE.Group();
        scene.add(this.group);
        this.materials = new Materials();
        this.crumble = new Crumble(this.group, this.materials.instanced);
        this.deathWall = new DeathWall(this.group);
        this.zone = new Zone(this.group);
        this.gates = new Gates(this.group);
        this.level = null;
        this.built = [];        // what each platform looked like when built
        this.solids = [];       // walls, so grass stops cleanly against them
        this.pieces = [];
        this.checked = 0;
    }

    update(frame){
        const { level, time, dt } = frame;
        this.materials.time.value = time;
        if(level && level.platforms){
            if(this.isStale(level)) this.clear();
            this.level = level;
            if(level.platforms.length > this.built.length) this.append(level.platforms, frame.mobile, themeOf(level));
        }
        // Before the check below: on a new level the wall must not still be where
        // the last round left it, or everything in the level counts as swallowed.
        this.deathWall.update(frame);
        for(let i = this.pieces.length - 1; i >= 0; i--){
            const piece = this.pieces[i];
            if(piece.update) piece.update(frame);
            if(piece.gone || this.isSwallowed(piece)){
                this.remove(piece);
                this.pieces.splice(i, 1);
            }
        }
        this.crumble.update(dt);
        this.zone.update(frame);
        this.gates.update(frame);
    }

    isStale(level){
        const { platforms } = level, { built } = this;
        if(this.level !== level || platforms.length < built.length) return built.length > 0;
        for(let i = 0; i < Math.min(CHECKS_PER_FRAME, built.length); i++){
            this.checked = (this.checked + 1) % built.length;
            if(!sameShape(built[this.checked], platforms[this.checked])) return true;
        }
        return false;
    }

    // Death Wall never removes platforms, but nothing behind the wall is seen again.
    isSwallowed(piece){
        return this.deathWall.edge !== null && piece.x1 < this.deathWall.edge - 900;
    }

    append(platforms, mobile, theme){
        const added = [];
        for(let i = this.built.length; i < platforms.length; i++){
            const p = platforms[i];
            added.push(p);
            this.built.push({ platform: p, x: p.x, y: p.y, width: p.width, height: p.height, type: p.type, direction: p.direction });
        }

        const borders = added.filter(p => p.type === "border").map(toShape);
        this.solids.push(...borders);
        groupTouching(borders).forEach(shapes => this.addWall(shapes, theme));

        const bricks = added.filter(p => p.type === "brick");
        if(bricks.length) this.addPiece(buildBricks(bricks, this.group, this.materials.instanced));

        const houses = collect(added, p => p.type === "house" && !fitsIn(p), p => p.type === "house" || p.type === "roof");
        function fitsIn(p){
            return added.some(q => q !== p && q.type === "house" && q.width * q.height > p.width * p.height &&
                p.x >= q.x - 1 && p.x + p.width <= q.x + q.width + 1 && p.y >= q.y - 1 && p.y + p.height <= q.y + q.height + 1);
        }
        const trees = collect(added, p => p.type === "trunk", p => p.type === "leaves" || p.type === "backgroundleaves");
        const goals = added.filter(p => p.type === "goal");
        houses.forEach(parts => this.addHouse(parts));
        trees.forEach(parts => this.addTree(parts));

        const ground = added.filter(p => !SCENERY.includes(p.type)).map(p => ({ ...toShape(p), platform: p }));
        const avoid = [
            ...houses.map(([wall]) => [wall.x - 20, wall.x + wall.width + 20]),
            ...trees.map(([trunk]) => [trunk.x - 24, trunk.x + trunk.width + 24]),
            ...goals.map(p => [p.x - 30, p.x + p.width + 30])
        ];
        groupTouching(ground).forEach(shapes => this.addGround(shapes, avoid, mobile, theme));
        goals.forEach(p => {
            // Not whatever's hanging over it.
            const under = ground.filter(s => s.x0 <= p.x + p.width / 2 && s.x1 >= p.x + p.width / 2 && s.top0 < -p.y);
            const floor = under.length ? Math.max(...under.map(s => s.top0)) : -(p.y + p.height);
            this.addPiece(buildGoal(p, floor, this.materials));
        });
    }

    addPiece(piece){
        this.group.add(piece.group);
        this.pieces.push(piece);
    }

    mesh(geometry, material, castShadow = true){
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        return mesh;
    }

    addWall(shapes, theme){
        const { brick, trim } = buildWall(shapes, theme);
        const group = new THREE.Group();
        // Walls and roofs would only darken the arena, so they cast nothing.
        group.add(this.mesh(brick, this.materials.brick, false), this.mesh(trim, this.materials.painted, false));
        this.addPiece({
            group, x0: Math.min(...shapes.map(s => s.x0)), x1: Math.max(...shapes.map(s => s.x1)),
            dispose: () => { brick.dispose(); trim.dispose(); }
        });
    }

    addTree(parts){
        const tree = buildTree(parts);
        if(!tree) return;
        const group = new THREE.Group(), crown = new THREE.Group();
        const leaves = this.mesh(tree.leaves, this.materials.painted);
        group.position.set(tree.origin.x, tree.origin.y, 0);
        crown.position.y = tree.pivot;
        leaves.position.y = -tree.pivot;
        crown.add(leaves);
        group.add(this.mesh(tree.wood, this.materials.painted), crown);
        this.addPiece({
            group, x0: tree.x0, x1: tree.x1,
            update: ({ time }) => {
                const wind = Math.sin(time * 1.1 + tree.phase) + 0.4 * Math.sin(time * 2.7 + tree.phase * 2);
                crown.rotation.z = wind * 0.016;
                crown.scale.y = 1 + 0.008 * Math.sin(time * 1.9 + tree.phase);
            },
            dispose: () => { tree.wood.dispose(); tree.leaves.dispose(); }
        });
    }

    addHouse(parts){
        const house = buildHouse(parts);
        if(!house) return;
        const group = new THREE.Group();
        group.position.set(house.origin.x, house.origin.y, 0);
        group.add(this.mesh(house.geometry, this.materials.painted));
        const smoke = house.chimney ? this.addSmoke(group, house.chimney) : null;
        this.addPiece({
            group, x0: parts[0].x, x1: parts[0].x + parts[0].width,
            update: ({ time }) => smoke && smoke.update(time),
            dispose: () => { house.geometry.dispose(); if(smoke) smoke.dispose(); }
        });
    }

    addSmoke(group, { x, y, z }){
        const geometry = roundedBox(1.7, 1.7, 1.7, 0.55, 2);
        const material = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 });
        const puffs = [0, 1, 2, 3].map(() => new THREE.Mesh(geometry, material));
        group.add(...puffs);
        return {
            update: time => puffs.forEach((puff, i) => {
                const t = (time * 0.16 + i / puffs.length) % 1;
                puff.position.set(x + t * 70 + Math.sin(time + i * 2) * 6, y + 10 + t * 170, z);
                puff.rotation.z = t * 2.4 + i;
                puff.scale.setScalar(34 * Math.sin(Math.PI * Math.pow(t, 0.7)) + 0.01);
            }),
            dispose: () => { geometry.dispose(); material.dispose(); }
        };
    }

    addGround(shapes, avoid, mobile, theme){
        const isBlocked = (x, y) => this.solids.some(s => contains(s, x, y));
        const ground = buildGround(shapes, { isBlocked, avoid, mobile, theme });
        const group = new THREE.Group();
        group.position.set(ground.origin.x, ground.origin.y, 0);
        const kind = theme === "moon" ? "rock" : "soil";
        const soil = this.mesh(ground.soil, this.materials[kind]), detail = this.mesh(ground.detail, this.materials.painted);
        group.add(soil, detail);
        const piece = {
            group, x0: ground.x0, x1: ground.x1,
            dispose: () => { ground.soil.dispose(); ground.detail.dispose(); }
        };
        // Only free-standing platforms can wear out.
        if(shapes.length === 1) this.makeBreakable(piece, shapes[0].platform, ground, kind, soil, detail);
        this.addPiece(piece);
    }

    makeBreakable(piece, platform, ground, kind, soil, detail){
        const { crumble, materials } = this;
        const damage = { value: 0 };
        let durability = 100, shake = 0, cracks = null, own = null;

        const wear = now => {
            if(!own){
                own = [materials.makeSoil(kind, damage), materials.makePainted(damage)];
                soil.material = own[0];
                detail.material = own[1];
                cracks = new THREE.Mesh(buildCracks(ground), materials.crack);
                piece.group.add(cracks);
            }
            const worn = 1 - Math.max(0, now) / 100;
            damage.value = worn * 0.8;
            cracks.geometry.setDrawRange(0, Math.ceil(cracks.geometry.index.count / 6 * Math.min(1, worn * 1.1)) * 6);
        };

        piece.update = ({ dt, time }) => {
            const now = typeof platform.durability === "number" ? platform.durability : 100;
            if(now !== durability){
                if(now <= 0){
                    if(durability > 0) crumble.collapse(ground);
                    piece.gone = true;
                    return;
                }
                if(now < durability){
                    shake = SHAKE_TIME;
                    crumble.shed(ground);
                }
                durability = now;
                wear(now);
            }
            shake = Math.max(0, shake - dt);
            // Nearly gone: never quite still.
            const tremble = durability <= 30 ? 0.9 : 0;
            const strength = shake / SHAKE_TIME * 5 + tremble;
            piece.group.position.x = ground.origin.x + Math.sin(time * 71) * strength;
            piece.group.position.y = ground.origin.y - Math.sin(shake / SHAKE_TIME * Math.PI) * 4;
            piece.group.rotation.z = Math.sin(time * 53) * strength * 0.0006;
        };
        const dispose = piece.dispose;
        piece.dispose = () => {
            dispose();
            if(!own) return;
            own.forEach(m => m.dispose());
            cracks.geometry.dispose();
        };
    }

    remove(piece){
        this.group.remove(piece.group);
        piece.dispose();
    }

    clear(){
        this.pieces.forEach(piece => this.remove(piece));
        this.pieces = [];
        this.built = [];
        this.solids = [];
        this.checked = 0;
    }

    dispose(){
        this.clear();
        this.crumble.dispose();
        this.deathWall.dispose();
        this.zone.dispose();
        this.gates.dispose();
        this.materials.dispose();
        this.scene.remove(this.group);
    }
}

// Runs of platforms that belong together: one that starts a group, then the
// pieces that follow it.
function collect(platforms, starts, continues){
    const groups = [];
    let current = null;
    platforms.forEach(p => {
        if(starts(p)) groups.push(current = [p]);
        else if(current && continues(p)) current.push(p);
        else current = null;
    });
    return groups;
}

export default World;
