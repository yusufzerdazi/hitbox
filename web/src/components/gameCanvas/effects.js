import * as THREE from 'three';
import { roundedBox } from './backdrop/shapes';
import { PALETTE, PLAYER_HEIGHT, PLAYER_WIDTH, TEAM_COLOURS, themeOf } from './constants';
import Flashes from './effects/flashes';
import Pool from './effects/pool';
import Streaks from './effects/streaks';

const THWACK_SPEED = 30;        // the server's threshold for a heavy hit
const SHAKE_LIMIT = 20;
const HEARING = 1500;           // hits further than this from you don't shake
const BEHIND = -41;             // big flat bursts go behind the players, in front of scenery
const DUST = [0xffffff, 0xf4ead6, 0xe6dac2];
const MOONDUST = [0xd9dade, 0xbfc1c8, 0xa7a9b1];
const SPARKS = [0xffffff, 0xfff1a8, PALETTE.halo];
const SPRAY = [0xffffff, 0xbfefff, 0x6fd2f5, PALETTE.waterShallow];
const FIRE = [0xffe066, 0xffa11f, 0xff5a1f, 0xd92a10];
const SMOKE = [0x5b4a52, 0x7a666c];
const SNOWDUST = [0xffffff, 0xe3f0fc, 0xcfe4f7];
const ASH = [0x8a7378, 0x6b565e, 0xa88f8c];
const DUSTS = { day: DUST, moon: MOONDUST, snow: SNOWDUST, volcano: ASH };
const LAVA = [0xfff09a, 0xffb52e, 0xff7a1f, 0xf0480f];
const FAST_SLIDE = 34;         // past running and ordinary boosts
const GHOST_GAP = 24;
const PARTY = [0xff4b6e, 0xffd23f, 0x3fd98b, 0x3fb4ff, 0xb46bff, 0xffffff];

function pick(list){
    return list[Math.floor(Math.random() * list.length)];
}

function spread(amount){
    return (Math.random() - 0.5) * 2 * amount;
}

function lookOf(player){
    return TEAM_COLOURS[player.team] || player.colour;
}

function starGeometry(){
    const shape = new THREE.Shape();
    for(let i = 0; i < 10; i++){
        const angle = Math.PI / 2 + i * Math.PI / 5;
        const r = i % 2 ? 0.26 : 0.55;
        if(i) shape.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
        else shape.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    const geometry = new THREE.ExtrudeBufferGeometry(shape, {
        depth: 0.16, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.07, bevelSegments: 1
    });
    geometry.translate(0, 0, -0.08);
    return geometry;
}

// Impacts, splashes, boost trails, dust. Solid bits rather than sprites, short
// lived, with the big flat bursts kept behind the players' lane.
class Effects {
    constructor(scene){
        this.scene = scene;
        // Camera shake in game units; the stage adds it to the camera and this
        // class decays it.
        this.shake = 0;
        this.dust = DUST;
        this.bits = new Pool(scene, roundedBox(1, 1, 1, 0.18, 1), 500, 0.16);
        this.puffs = new Pool(scene, roundedBox(1, 1, 1, 0.34, 2), 300, 0.2);
        this.stars = new Pool(scene, starGeometry(), 80, 0.4);
        this.flashes = new Flashes(scene);
        this.streaks = new Streaks(scene);
        this.feet = new Map();
        this.looted = -1;
        this.flagged = -1;
        this.trail = (track, boost) => this.boostTrail(track, boost);
    }

    event(event, frame){
        const { location } = event;
        switch(event.type){
            case "collision":
                if(!location) return;
                if(event.kind === "box") return this.pickUp(event, frame);
                return this.impact(location.x, -location.y, event.speed || 0, frame);
            case "hit":
                if(location && event.speed > 10) this.bump(event, frame);
                return;
            case "boost":
                return this.boost(event, frame);
            case "death":
                if(location) this.death(event, frame);
                return;
            case "box":
                return this.lootFor(event.player, frame);
            case "halo":
            case "bomb":
                return this.lootFor(event.to, frame);
            case "goal":
                // The colour is the side that let it in, so the other one celebrates.
                if(event.colour) this.celebrate(event.colour === "red" ? TEAM_COLOURS.blue : TEAM_COLOURS.red, frame);
                return;
            case "capture":
                this.celebrate(TEAM_COLOURS[event.colour] || PALETTE.halo, frame);
                return;
            default:
                return;
        }
    }

    lootFor(who, frame){
        const track = who && frame.players.find(({ player }) => player.name === who.name);
        if(!track) return;
        this.looted = frame.time;
        this.loot(track.x + PLAYER_WIDTH / 2, -track.y + PLAYER_HEIGHT * 0.7);
    }

    // Boxes, halos and flags all collide as "box". The first two were already
    // rewarded by their own event just before; touching a flag has none.
    pickUp({ location }, frame){
        if(frame.time - this.looted < 0.15 || frame.time - this.flagged < 1) return;
        this.flagged = frame.time;
        this.loot(location.x, -location.y);
    }

    rattle(amount, x, y, frame){
        const me = frame.players.find(({ player }) => player.name === frame.myName);
        const fromX = me ? me.x : frame.view.x, fromY = me ? me.y : frame.view.y;
        const near = Math.max(0, 1 - Math.hypot(x - fromX, -y - fromY) / HEARING);
        this.shake = Math.min(SHAKE_LIMIT, Math.max(this.shake, amount * near));
    }

    impact(x, y, speed, frame){
        const heavy = speed >= THWACK_SPEED;
        if(heavy){
            const size = Math.min(170, 105 + (speed - THWACK_SPEED) * 4);
            this.flashes.pop("pow", x, y, BEHIND, size, 0.34);
            this.flashes.pop("ring", x, y, BEHIND + 1, size * 2.1, 0.36, 0xffffff);
            this.rattle(16, x, y, frame);
            for(let i = 0; i < 7; i++){
                const a = i / 7 * Math.PI * 2 + Math.random();
                const star = this.stars.spawn(x, y, 0, Math.cos(a) * 520, Math.sin(a) * 520 + 160, spread(120), 24 + 14 * Math.random(), 0.65, PALETTE.halo);
                star.gravity = 1300;
                star.drag = 1.5;
                star.spin = spread(9);
            }
        } else {
            this.flashes.pop("tap", x, y, BEHIND, 20 + speed * 1.5, 0.2);
            if(speed > 14) this.rattle(speed * 0.2, x, y, frame);
        }
        const count = Math.round(heavy ? 14 : 3 + speed * 0.25);
        const kick = heavy ? 760 : 160 + speed * 12;
        for(let i = 0; i < count; i++){
            const a = Math.random() * Math.PI * 2;
            const v = kick * (0.4 + 0.6 * Math.random());
            const bit = this.bits.spawn(x, y, spread(20), Math.cos(a) * v, Math.sin(a) * v, spread(200), (heavy ? 9 : 6) + 7 * Math.random(), 0.28 + 0.2 * Math.random(), pick(SPARKS));
            bit.sx *= 1.9;
            bit.rz = a;
            bit.drag = 5;
            bit.shrink = 2;
        }
    }

    loot(x, y){
        this.flashes.pop("ring", x, y, BEHIND + 1, 130, 0.42, PALETTE.halo);
        this.flashes.pop("ring", x, y, BEHIND, 90, 0.4, 0xffffff, 0.07);
        for(let i = 0; i < 12; i++){
            const a = i / 12 * Math.PI * 2;
            const star = this.stars.spawn(x, y, 0, Math.cos(a) * 330, Math.sin(a) * 260 + 240, spread(90), 15 + 15 * Math.random(), 0.75, i % 3 ? PALETTE.halo : 0xffffff);
            star.gravity = 620;
            star.drag = 1.6;
            star.spin = spread(8);
        }
        for(let i = 0; i < 14; i++){
            const bit = this.bits.spawn(x + spread(25), y + spread(25), spread(30), spread(170), 120 + 300 * Math.random(), spread(80), 6 + 6 * Math.random(), 0.5 + 0.3 * Math.random(), pick(SPARKS));
            bit.gravity = 380;
            bit.spin = spread(14);
        }
    }

    puff(x, y, z, vx, vy, size, life, colour){
        const puff = this.puffs.spawn(x, y, z, vx, vy, spread(30), size * 1.25, life, colour);
        puff.from = 0.35;
        puff.drag = 4;
        puff.shrink = 1.7;
        puff.rx = spread(0.5);
        puff.ry = spread(0.6);
        puff.rz = spread(0.6);
        puff.spin = spread(3);
        return puff;
    }

    bump({ hitType, location, speed, size = {} }, frame){
        const { width = PLAYER_WIDTH, height = PLAYER_HEIGHT } = size;
        const power = Math.min(1, (speed - 10) / 25);
        if(hitType === "floor"){
            const x = location.x + width / 2, y = -location.y;
            const count = 3 + Math.round(power * 5);
            for(let i = 0; i < count; i++){
                [-1, 1].forEach(side => {
                    const v = side * (110 + 380 * power) * (0.45 + 0.55 * Math.random());
                    this.puff(x + side * width * 0.3, y + 7, spread(30), v, 40 + 90 * power * Math.random(), 15 + 17 * power * Math.random() + 6 * power, 0.32 + 0.22 * Math.random(), pick(this.dust)).gravity = -40;
                });
            }
            if(speed > 28){
                this.rattle(7, x, y, frame);
                const ripple = this.flashes.pop("ripple", x, y + 5, 0, 150, 0.32, 0xffffff);
                ripple.mesh.renderOrder = 1;
            }
            return;
        }
        const ceiling = hitType === "ceiling";
        const side = hitType === "leftWall" ? 1 : -1;
        const x = ceiling ? location.x + width / 2 : side > 0 ? location.x : location.x + width;
        const y = -location.y + (ceiling ? height : height / 2);
        const count = 3 + Math.round(power * 5);
        for(let i = 0; i < count; i++){
            const away = 60 + 170 * power * Math.random();
            const along = spread(120 + 240 * power);
            this.puff(x, y + (ceiling ? 0 : spread(height * 0.35)), -36 * Math.random(),
                ceiling ? along : side * away, ceiling ? -away : along,
                13 + 15 * power * Math.random(), 0.3 + 0.18 * Math.random(), pick(this.dust));
        }
    }

    boost({ name, direction }, frame){
        const track = frame.players.find(({ player }) => player.name === name);
        if(!track) return;
        this.streaks.start(name, direction, lookOf(track.player));
        const x = track.x + PLAYER_WIDTH / 2, y = -track.y + PLAYER_HEIGHT / 2;
        const down = direction === "down";
        const back = direction === "right" ? -1 : 1;
        this.flashes.pop("ring", x, y, BEHIND + 1, 80, 0.24, 0xffffff);
        for(let i = 0; i < 7; i++){
            const push = 90 + 260 * Math.random();
            this.puff(x + (down ? spread(18) : back * (12 + 40 * Math.random())), y + (down ? 30 : spread(32)), -20 + spread(20),
                down ? spread(130) : back * push, down ? push : spread(110),
                16 + 16 * Math.random(), 0.3 + 0.15 * Math.random(), 0xffffff);
        }
    }

    // A few shrinking blocks in the player's colour, left behind as they go.
    boostTrail({ x, y }, boost){
        if(boost.age < (boost.dropped || 0) * 0.045){
            if(boost.age > 0.03) return;
            boost.dropped = 0;
        }
        boost.dropped = (boost.dropped || 0) + 1;
        const ghost = this.bits.spawn(x + PLAYER_WIDTH / 2, -y + PLAYER_HEIGHT - 25, -34, 0, 0, 0, 46, 0.3, boost.colour);
        ghost.shrink = 1.5;
    }

    death({ causeOfDeath, location, killed }, frame){
        const x = location.x + PLAYER_WIDTH / 2;
        if(causeOfDeath === "water") return themeOf(frame.level) === "moon" ? this.sink(x, frame) : this.splash(x, frame);
        const y = -location.y + PLAYER_HEIGHT / 2;
        const track = killed && frame.players.find(({ player }) => player.name === killed.name);
        const colour = track ? lookOf(track.player) : (killed && killed.colour) || PALETTE.cream;
        if(causeOfDeath === "wall") return this.burn(x, y, colour, frame);
        if(causeOfDeath === "bomb") this.blast(x, y, frame);
        this.flashes.pop("pow", x, y, BEHIND, 120, 0.3);
        this.flashes.pop("ring", x, y, BEHIND + 1, 230, 0.4, colour);
        this.rattle(12, x, y, frame);
        this.shatter(x, y, colour, this.floorUnder(frame.level, location.x, location.y));
        for(let i = 0; i < 7; i++){
            this.puff(x + spread(20), y + spread(25), spread(25), spread(230), spread(200) + 60, 30 + 22 * Math.random(), 0.45, pick(this.dust));
        }
    }

    blast(x, y, frame){
        this.flashes.pop("fire", x, y, 40, 190, 0.4);
        this.flashes.pop("ring", x, y, BEHIND + 2, 620, 0.5, 0xffd34d);
        this.flashes.pop("ring", x, y, BEHIND + 2, 420, 0.55, 0xffffff, 0.06);
        for(let i = 0; i < 44; i++){
            const a = Math.random() * Math.PI * 2, v = 200 + 800 * Math.random();
            const flame = this.puff(x + spread(20), y + spread(20), spread(60), Math.cos(a) * v, Math.sin(a) * v + 80,
                34 + 44 * Math.random(), 0.5 + 0.5 * Math.random(), i % 3 ? pick(FIRE) : pick(SMOKE));
            flame.gravity = -420;
        }
        this.rattle(SHAKE_LIMIT, x, y, frame);
    }

    shatter(x, y, colour, floor){
        for(let i = 0; i < 20; i++){
            const a = Math.random() * Math.PI * 2;
            const v = 180 + 420 * Math.random();
            const bit = this.bits.spawn(x + spread(20), y + spread(24), spread(16),
                Math.cos(a) * v, Math.abs(Math.sin(a)) * v + 180, 60 + spread(190),
                9 + 14 * Math.random(), 0.9 + 0.5 * Math.random(), i % 5 ? colour : PALETTE.cream);
            bit.gravity = 1700;
            bit.spin = spread(13);
            bit.floor = floor + 5;
            bit.shrink = 7;
        }
    }

    floorUnder(level, x, y){
        let top = Infinity;
        if(level && level.platforms){
            level.platforms.forEach(p => {
                if(p.type === "backgroundleaves" || p.type === "hillfill") return;
                if(x + PLAYER_WIDTH > p.x && x < p.x + p.width && p.y >= y - 30 && p.y < top) top = p.y;
            });
        }
        return top === Infinity ? -Infinity : -top;
    }

    // Going under in deep moondust: slow plumes that hang, then settle.
    sink(x, frame){
        const y = -frame.waterY;
        for(let i = 0; i < 26; i++){
            const a = i / 26 * Math.PI * 2;
            const plume = this.puff(x + Math.cos(a) * 24, y + 8, Math.sin(a) * 24, Math.cos(a) * (90 + 190 * Math.random()),
                160 + 340 * Math.random(), 24 + 30 * Math.random(), 1 + 0.5 * Math.random(), pick(MOONDUST));
            plume.gravity = 260;
            plume.drag = 1.8;
        }
        this.flashes.pop("ripple", x, y + 9, 0, 190, 0.9, 0xdcdde1).mesh.renderOrder = 1;
        this.rattle(6, x, y, frame);
    }

    splash(x, frame){
        const y = -frame.waterY;
        const lava = themeOf(frame.level) === "volcano", spray = lava ? LAVA : SPRAY;
        for(let i = 0; i < 9; i++){
            const a = i / 9 * Math.PI * 2;
            const middle = i === 0;
            const column = this.bits.spawn(x + (middle ? 0 : Math.cos(a) * (26 + 16 * Math.random())), y - 6, middle ? 0 : Math.sin(a) * 24,
                0, 0, 0, 1, middle ? 0.62 : 0.4 + 0.16 * Math.random(), middle ? (lava ? 0xffd34d : 0xcff1ff) : pick(spray));
            column.column = true;
            column.sx = column.sz = middle ? 40 : 22 + 10 * Math.random();
            column.sy = middle ? 270 : 90 + 110 * Math.random();
            column.rz = middle ? 0 : -Math.cos(a) * 0.22;
        }
        for(let i = 0; i < 34; i++){
            const a = Math.random() * Math.PI * 2;
            const out = 70 + 300 * Math.random();
            const drop = this.bits.spawn(x + Math.cos(a) * 20, y + 10, Math.sin(a) * 20,
                Math.cos(a) * out, 330 + 780 * Math.random(), Math.sin(a) * out * 0.7,
                8 + 15 * Math.random(), 1.4, pick(spray));
            drop.gravity = 2100;
            drop.spin = spread(9);
            drop.sink = y - 4;
            drop.shrink = 9;
        }
        for(let i = 0; i < 9; i++){
            this.puff(x + spread(45), y + 12, spread(40), spread(170), 60 + 90 * Math.random(), 26 + 22 * Math.random(), 0.5, lava ? pick(SMOKE) : 0xffffff);
        }
        [0, 0.12, 0.26].forEach((delay, i) => {
            this.flashes.pop("ripple", x, y + 9 + i, 0, 210 - i * 45, 0.75, lava ? 0xffd34d : 0xffffff, delay).mesh.renderOrder = 1;
        });
        this.rattle(8, x, y, frame);
    }

    burn(x, y, colour, frame){
        this.flashes.pop("fire", x + 20, y, 40, 105, 0.32);
        this.rattle(12, x, y, frame);
        this.shatter(x + 20, y, colour, -Infinity);
        for(let i = 0; i < 22; i++){
            const flame = this.puff(x + 20 + spread(25), y + spread(30), 30 + 40 * Math.random(),
                120 + 560 * Math.random(), 60 + spread(300), 22 + 30 * Math.random(), 0.45 + 0.35 * Math.random(),
                i % 5 ? pick(FIRE) : pick(SMOKE));
            flame.gravity = -700;
        }
    }

    celebrate(colour, frame){
        const { left, right, top, bottom, scale } = frame.view;
        const unit = 1 / scale;
        const height = bottom - top;
        for(let i = 0; i < 180; i++){
            // Two cannons in the bottom corners, and a shower from above.
            const fall = i % 3 === 2;
            const side = i % 2 ? 1 : -1;
            const v = height * (0.9 + 0.9 * Math.random());
            const paper = this.bits.spawn(
                fall ? left + (right - left) * Math.random() : side > 0 ? left : right,
                fall ? -top + height * 0.6 * Math.random() : -bottom + height * 0.2,
                -60 + 90 * Math.random(),
                fall ? spread(60) : side * v * (0.2 + 1.1 * Math.random()), fall ? 0 : v, spread(60),
                1, 1.9 + 0.9 * Math.random(), i % 5 < 3 ? colour : pick(PARTY)
            );
            paper.sx = (9 + 7 * Math.random()) * unit;
            paper.sy = (12 + 8 * Math.random()) * unit;
            paper.sz = 2.5 * unit;
            paper.gravity = height * 0.75;
            paper.drag = 1.3;
            paper.spin = spread(9);
            paper.sway = 12 * unit;
            paper.shrink = 8;
        }
    }

    // Ghosts and speed lines for as long as a slide is faster than anything else.
    slideTrail({ key, player, x, y }, speed){
        let foot = this.feet.get(key);
        if(!foot) this.feet.set(key, foot = { wait: 0 });
        const from = foot.ghost, way = Math.sign(speed), power = Math.min(1, (Math.abs(speed) - FAST_SLIDE) / 30);
        const gone = from ? Math.hypot(x - from.x, y - from.y) : Infinity;
        if(gone < GHOST_GAP) return;
        // Joined up, however far one frame took them; a fresh slide starts here.
        const steps = gone > 400 ? 1 : Math.floor(gone / GHOST_GAP);
        const angle = steps > 1 || gone < 400 ? Math.atan2(from.y - y, x - from.x) : 0;
        for(let i = 1; i <= steps; i++){
            const t = i / steps;
            const gx = gone > 400 ? x : from.x + (x - from.x) * t, gy = gone > 400 ? y : from.y + (y - from.y) * t;
            const ghost = this.bits.spawn(gx + PLAYER_WIDTH / 2, -gy + 28, -36, 0, 0, 0, 46, (0.12 + 0.14 * power) * (0.7 + 0.3 * t), lookOf(player));
            ghost.sz = 20;
            ghost.rz = angle;
            ghost.shrink = 1.2;
        }
        foot.ghost = { x, y };
        const line = this.bits.spawn(x + PLAYER_WIDTH / 2 - way * 60, -y + 14 + 60 * Math.random(), 20 * Math.random(), way * Math.abs(speed) * 20, 0, 0, 4, 0.2, 0xffffff);
        line.sx = 70 + 110 * power;
        line.rz = angle;
        line.shrink = 2;
    }

    // Puffs from running feet, with more thrown forward when turning hard.
    kickDust(frame){
        const { players, dt, view } = frame;
        for(let i = 0; i < players.length; i++){
            const { key, player, x, y } = players[i];
            if(player.type || player.orb || !player.alive) continue;
            const speed = player.xVelocity || 0;
            if(player.sliding && Math.abs(speed) > FAST_SLIDE) this.slideTrail(players[i], speed);
            const running = player.onSurface && !player.ducked && Math.abs(speed) > 7;
            let foot = this.feet.get(key);
            if(!foot) this.feet.set(key, foot = { wait: 0 });
            foot.wait -= dt;
            if(!running || foot.wait > 0) continue;
            if(x > view.right + 200 || x < view.left - 200) continue;
            const way = Math.sign(speed);
            const skid = player.sliding || (player.left && !player.right && speed > 7) || (player.right && !player.left && speed < -7);
            foot.wait = skid ? 0.03 : 0.17 - 0.003 * Math.min(30, Math.abs(speed));
            const middle = x + PLAYER_WIDTH / 2;
            if(player.sliding){
                // Thrown up off the heels, and left hanging behind.
                this.puff(middle + way * 26, -y + 7, spread(24), -way * (40 + 160 * Math.random()), 90 + 190 * Math.random(),
                    12 + Math.abs(speed) * 0.35 * Math.random(), 0.4, pick(this.dust));
            } else if(skid){
                this.puff(middle + way * 20, -y + 7, spread(22), way * (160 + 200 * Math.random()), 60 + 110 * Math.random(), 15 + 13 * Math.random(), 0.34, pick(this.dust));
            } else {
                this.puff(middle - way * 16, -y + 6, spread(20), -way * 50 * Math.random(), 30 + 50 * Math.random(), 8 + Math.abs(speed) * 0.3 + 5 * Math.random(), 0.36, pick(this.dust));
            }
        }
        if(this.feet.size > players.length + 8) this.feet.clear();
    }

    update(frame){
        const { dt } = frame;
        this.dust = DUSTS[themeOf(frame.level)] || DUST;
        this.shake *= Math.exp(-dt * 8);
        this.kickDust(frame);
        this.streaks.update(dt, frame.players, this.trail);
        this.flashes.update(dt);
        this.bits.update(dt);
        this.puffs.update(dt);
        this.stars.update(dt);
    }

    dispose(){
        [this.streaks, this.flashes, this.bits, this.puffs, this.stars].forEach(part => part.dispose());
    }
}

export default Effects;
