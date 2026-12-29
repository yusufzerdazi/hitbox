import * as THREE from 'three';
import { GROUND_FRONT, PALETTE, PLAYER_HEIGHT, PLAYER_WIDTH, TEAM_COLOURS } from '../constants';
import { ANKLE, BODY, HEEL, SEGMENT, TOE } from './geometry';
import { bodyMaterial, outlineMaterial, traceMaterial } from './materials';
import { hash } from './faces';
import Label from './label';
import { haloSize } from './props';
import { AX, BX, DROP, LEAN, PLANT, POSES, POSE_SIZE, STRETCH, TWIST, strideLength } from './gait';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const POSE_NAMES = Object.keys(POSES);
const BLEND = { run: 16, idle: 11, skid: 34, slide: 26, rise: 24, fall: 9, boost: 26, pound: 26 };
const LEG_HEIGHT = PLAYER_HEIGHT - BODY.height;
const HIP_INSET = 4;            // hips sit this far up inside the body
const HIP_SPREAD = 9;
// How far the hips and feet turn towards the direction of travel.
const STANCE = { idle: 0.42, run: 1.12, skid: 1.12, slide: 1.12, rise: 0.75, fall: 0.7, boost: 1.12, pound: 0.42 };
const MAX_SINK = 24;            // how far a body may settle to reach a slope
const LEG = SEGMENT * 2;

const pose = new Float32Array(POSE_SIZE);
const blended = new Float32Array(POSE_SIZE);
const params = {};
const matrix = new THREE.Matrix4();
const turn = new THREE.Matrix4();
const hip = new THREE.Vector3();
const knee = new THREE.Vector3();
const ankle = new THREE.Vector3();
const along = new THREE.Vector3();
const bend = new THREE.Vector3();
const across = new THREE.Vector3();
const colour = new THREE.Color();
const INK = new THREE.Color(PALETTE.ink);
const GHOST = new THREE.Color(0xb9d4ee);

// Damped spring; pull it with `to`, knock it by adding to `velocity`.
class Spring {
    constructor(value, stiffness, damping){
        Object.assign(this, { value, stiffness, damping, velocity: 0 });
    }

    step(to, dt){
        // Fixed small steps keep stiff springs stable when frames are slow.
        for(let left = dt; left > 0; left -= 0.008){
            const h = Math.min(left, 0.008);
            this.velocity += ((to - this.value) * this.stiffness - this.velocity * this.damping) * h;
            this.value += this.velocity * h;
        }
        return this.value;
    }

    set(value){
        this.value = value;
        this.velocity = 0;
    }
}

// One player: a bevelled box on two articulated legs. Works out what the
// player is doing from their state, blends the matching poses, then solves the
// legs so planted feet stay where they are.
class Rig {
    constructor(shop, player){
        this.shop = shop;
        const seed = hash(player.name || "") % 97;
        this.colour = new THREE.Color();
        this.material = bodyMaterial(0xffffff, shop.faces.expression('grin'), shop.faces.damage[0], seed);
        this.ink = outlineMaterial(shop.outline, this.material);
        this.body = new THREE.Mesh(shop.bodyGeometry, this.material);
        this.hull = new THREE.Mesh(shop.bodyGeometry, this.ink);
        this.trace = new THREE.Mesh(shop.bodyGeometry, traceMaterial(this.material));
        this.trace.visible = false;
        this.trace.renderOrder = 900;
        this.body.add(this.hull, this.trace);
        this.body.castShadow = true;
        this.body.rotation.order = 'ZYX';
        shop.group.add(this.body);
        this.label = new Label(shop.group);

        this.weights = {};
        this.yaw = new Spring(0.4, 170, 19);
        this.stance = new Spring(0.4, 210, 23);
        this.crouch = new Spring(0, 420, 25);
        this.squash = new Spring(0, 480, 20);
        this.shove = new Spring(0, 420, 20);
        this.flat = new Spring(0, 620, 27);
        this.size = new Spring(0.3, 260, 19);
        this.reset();
        this.facing = 1;
        this.phase = seed / 97;
        this.offset = seed;
        this.deadFor = 0;
        this.hurt = 0;
        this.flash = 0;
        this.health = player.health;
        this.ghost = 0.5;
    }

    reset(){
        POSE_NAMES.forEach(name => { this.weights[name] = name === 'idle' ? 1 : 0; });
        [this.crouch, this.squash, this.shove, this.flat].forEach(s => s.set(0));
        this.speed = 0;
        this.sink = 0;
        this.tilt = 0;
        this.airTime = 0;
        this.fallSpeed = 0;
        this.boosting = 0;
        this.grounded = true;
        this.lastX = null;
        this.age = 0;
    }

    // Knocked by something: strength is 0..1, side is where it came from.
    knock(strength, side){
        this.flash = Math.max(this.flash, 0.35 + strength * 0.5);
        this.hurt = Math.max(this.hurt, 0.18 + strength * 0.3);
        this.squash.velocity -= 3 * strength;
        this.shove.velocity -= side * 7 * strength;
    }

    bump(strength){
        this.squash.velocity += 3.2 * strength;
    }

    boost(){
        this.boosting = 0.28;
        this.squash.velocity += 2;
    }

    // `seat` is theirs on this device, or -1.
    update(player, x, y, seat, frame){
        const { dt } = frame;
        const time = frame.time + this.offset;
        if(player.alive && this.deadFor > 0){
            this.deadFor = 0;
            this.reset();
            this.size.set(0.3);
        }
        this.age += dt;
        this.dress(player, dt, time);
        const centre = x + PLAYER_WIDTH / 2;
        if(!player.alive) this.drawGhost(player, centre, y, seat, frame, time);
        else this.drawLiving(player, centre, y, seat, frame, time, dt);
    }

    drawLiving(player, x, y, seat, frame, time, dt){
        const { ground } = this.shop;
        const vx = player.xVelocity || 0, vy = player.yVelocity || 0;
        const riding = !!player.attachedToPlayer;

        let moved = this.lastX === null ? 0 : x - this.lastX;
        if(Math.abs(moved) > 200) moved = 0;
        this.lastX = x;
        if(dt > 0) this.speed += (Math.abs(moved) / dt / 60 - this.speed) * (1 - Math.exp(-dt * 25));
        const speed = this.speed;

        // ---- what's underfoot ----
        ground.look(x, y);
        const below = ground.height(x);
        const gap = below - y;
        const near = !riding && vy > -3 && gap < MAX_SINK && (player.onSurface || this.grounded);
        const grounded = player.onSurface || near;
        if(grounded){
            if(!this.grounded && this.airTime > 0.08) this.land();
            this.airTime = 0;
            this.fallSpeed = 0;
        } else {
            this.airTime += dt;
            this.fallSpeed = Math.max(vy, 0);
        }
        this.grounded = grounded;
        const settle = grounded && gap < MAX_SINK ? Math.max(gap, 0) : 0;
        this.sink += (settle - this.sink) * (1 - Math.exp(-dt * 30));
        let slope = 0;
        if(grounded){
            const left = ground.height(x - 14), right = ground.height(x + 14);
            if(Math.abs(left - right) < 40) slope = Math.atan2(left - right, 28);
        }
        this.tilt += (slope - this.tilt) * (1 - Math.exp(-dt * 18));

        // ---- what they're doing ----
        const wish = (player.right ? 1 : 0) - (player.left ? 1 : 0);
        if(wish) this.facing = wish;
        else if(Math.abs(vx) > 6 && !grounded) this.facing = Math.sign(vx);
        const heading = this.heading = Math.abs(vx) > 1 ? Math.sign(vx) : this.facing;
        this.boosting = Math.max(this.boosting - dt, 0);
        const dashing = Math.abs(vx) > 30.4 || (this.boosting > 0 && Math.abs(vx) > 24);
        const braking = speed > 4 && (wish === -heading || (!wish && Math.abs(vx) < 29));

        let state = 'idle';
        if(player.sliding && grounded) state = 'slide';
        else if(dashing) state = 'boost';
        else if(!grounded && this.airTime > 0.05) state = vy > 26 ? 'pound' : vy < 0.5 ? 'rise' : 'fall';
        else if(speed > 1.2) state = braking ? 'skid' : 'run';
        if(dashing || state === 'slide') this.facing = heading;

        const stride = strideLength(Math.max(speed, 1.5));
        this.phase += moved * heading / stride;
        this.phase -= Math.floor(this.phase);

        params.phase = this.phase;
        params.stride = stride;
        params.speed = speed;
        params.effort = clamp(speed / 30, 0, 1);
        params.time = time;
        params.tired = smoothstep(30 - player.health, 0, 12);
        params.airTime = this.airTime;
        params.fallSpeed = this.fallSpeed;
        params.brace = gap < Infinity ? 1 - smoothstep(gap, 40, 40 + this.fallSpeed * 7) : 0;

        blended.fill(0);
        let total = 0;
        for(let i = 0; i < POSE_NAMES.length; i++){
            const name = POSE_NAMES[i];
            const w = this.weights[name] += ((name === state ? 1 : 0) - this.weights[name]) * (1 - Math.exp(-dt * BLEND[state]));
            if(w < 0.004) continue;
            POSES[name](pose, params);
            const direction = name === 'run' || name === 'skid' || name === 'slide' || name === 'boost' ? heading : this.facing;
            pose[AX] *= direction;
            pose[BX] *= direction;
            pose[LEAN] *= direction;
            for(let k = 0; k < POSE_SIZE; k++) blended[k] += pose[k] * w;
            total += w;
        }
        for(let k = 0; k < POSE_SIZE; k++) blended[k] /= total;

        // ---- body ----
        const flat = clamp(this.flat.step(player.ducked ? 1 : 0, dt), -0.15, 1.06);
        const crouch = clamp(this.crouch.step(0, dt), -6, 19);
        const shove = clamp(this.shove.step(0, dt), -0.5, 0.5);
        const size = this.size.step(1, dt);
        const stretch = clamp(1 + blended[STRETCH] + this.squash.step(0, dt), 0.55, 1.4);
        const { camera } = frame.view;
        // Three-quarter view of the box, whichever part of the screen it's on.
        const running = clamp(speed / 12, 0, 1);
        const view = Math.atan2(x - camera.position.x, camera.position.z) * 0.85;
        const yaw = this.yaw.step(this.facing * (dashing ? 0.8 : lerp(0.36, 0.62, running)), dt);
        const stance = this.stance.step((state === 'skid' ? heading : this.facing) * STANCE[state], dt);
        const upright = 1 - clamp(flat, 0, 1);
        const lean = blended[LEAN] * upright - this.tilt * lerp(0.35, 0.9, this.weights.slide) * blended[PLANT];
        const bottom = -y - this.sink + (LEG_HEIGHT - blended[DROP] - crouch) * upright * size;

        const wide = 1 / Math.sqrt(stretch);
        const sx = wide * lerp(1, 1.5, flat) * size;
        const sy = Math.max(stretch * lerp(1, 0.21, flat), 0.1) * size;
        const sz = wide * lerp(1, 1.3, flat) * size;
        const angle = -lean + shove;
        const half = BODY.height / 2 * sy;
        this.body.rotation.set(0, (yaw + blended[TWIST]) * lerp(1, 0.3, clamp(flat, 0, 1)) - view, angle);
        this.body.position.set(x - Math.sin(angle) * half, bottom + Math.cos(angle) * half, 0);
        this.body.scale.set(sx, sy, sz);
        this.traceHidden(camera, dt);

        // ---- legs ----
        if(upright > 0.35){
            const legs = Math.min(1, (upright - 0.35) / 0.4) * size;
            const face = stance - view * 0.5;
            this.drawLeg(1, AX, x, y, bottom, face, legs, ground, state);
            this.drawLeg(-1, BX, x, y, bottom, face, legs, ground, state);
        }

        this.shop.addShadow(x, y, 70 * lerp(1, 1.4, clamp(flat, 0, 1)), 46);
        if(params.tired > 0.3) this.drawSweat(time);
        const top = bottom + BODY.height * sy + (player.it ? (frame.gameMode.title === "Time Bomb" ? 100 : 40) * haloSize(frame.view) - 6 : 8);
        this.label.update(x, top, player, seat, frame);
        this.top = top;
        this.x = x;
        this.head = bottom + BODY.height * sy;
        this.angle = angle;
        this.hull.visible = true;
        this.body.castShadow = true;
    }

    // The server can let someone fast sink into a slope, and thick walls can
    // stand between them and the camera. Go by the middle of the body, so a
    // grass lip over the feet or a brush past a corner doesn't count.
    traceHidden(camera, dt){
        const { x, y } = this.body.position;
        const nearer = GROUND_FRONT / camera.position.z;
        const hidden = this.shop.ground.covers(x, -y) ||
            this.shop.ground.covers(lerp(x, camera.position.x, nearer), -lerp(y, camera.position.y, nearer));
        const strength = this.trace.material.uniforms.uStrength;
        strength.value += ((hidden ? 1 : 0) - strength.value) * (1 - Math.exp(-dt * 16));
        this.trace.visible = strength.value > 0.02;
    }

    // Two-bone leg from hip to ankle. `side` is +1 for the leg nearer the camera
    // when facing right; `at` is where its foot starts in the blended pose.
    drawLeg(side, at, x, y, bottom, face, scale, ground, state){
        const { shop } = this;
        const cos = Math.cos(face), sin = Math.sin(face);
        const plant = blended[PLANT];
        const spreadX = -side * cos * HIP_SPREAD, spreadZ = side * sin * HIP_SPREAD;
        hip.set(x + spreadX * 0.9, bottom + HIP_INSET, spreadZ * 0.9);

        let footX = x + spreadX + blended[at];
        if(state === 'idle' && ground.right > ground.left){
            // Don't stand on thin air at the edge of a platform.
            footX += clamp(ground.left - x + 20, 0, 24) - clamp(x + 20 - ground.right, 0, 24);
        }
        let floor = 0;
        if(plant > 0.01){
            const g = ground.height(footX) - y;
            floor = g < MAX_SINK + 14 ? g : this.sink;
        }
        const lift = blended[at + 1];
        const down = clamp(1 - lift / 8, 0, 1) * plant;
        const pitch = blended[at + 2];
        // Pivot about whichever end of the shoe is touching, so it never sinks.
        const rise = ANKLE * Math.cos(pitch) + (pitch < 0 ? TOE : HEEL) * Math.abs(Math.sin(pitch));
        ankle.set(footX, -y - floor * plant + lift + rise, spreadZ);

        along.subVectors(ankle, hip);
        let reach = along.length();
        const limit = LEG * 1.5;
        if(reach > limit){
            // Out of reach: the foot comes off the ground rather than the leg.
            ankle.copy(hip).addScaledVector(along, limit / reach);
            along.subVectors(ankle, hip);
            reach = limit;
        }
        along.divideScalar(reach || 1);
        bend.set(sin, 0.15, cos);
        bend.addScaledVector(along, -bend.dot(along)).normalize();
        const bow = Math.sqrt(Math.max(SEGMENT * SEGMENT - reach * reach / 4, 0));
        knee.copy(hip).addScaledVector(along, reach / 2).addScaledVector(bend, bow);

        this.drawBone(hip, knee, scale);
        this.drawBone(knee, ankle, scale);

        const splay = state === 'idle' ? side * -0.3 : 0;
        matrix.makeRotationZ(pitch);
        turn.makeRotationY(face + splay - Math.PI / 2);
        matrix.premultiply(turn);
        turn.makeRotationZ(this.tilt * down);
        matrix.premultiply(turn);
        turn.makeScale(scale, scale, scale);
        matrix.multiply(turn).setPosition(ankle);
        shop.shoes.add(matrix, this.shoe.r, this.shoe.g, this.shoe.b);
    }

    drawBone(from, to, scale){
        along.subVectors(to, from);
        const length = along.length() || 0.001;
        along.divideScalar(length);
        across.crossVectors(bend, along).normalize();
        bend.crossVectors(along, across).normalize();
        matrix.makeBasis(bend, along, across);
        turn.makeScale(scale, length / SEGMENT, scale);
        matrix.multiply(turn).setPosition(from);
        this.shop.limbs.add(matrix, this.leg.r, this.leg.g, this.leg.b);
    }

    drawSweat(time){
        this.body.updateMatrix();
        for(let i = 0; i < 2; i++){
            const t = (time * 0.9 + i * 0.5) % 1;
            const side = i ? 1 : -1;
            const size = Math.sin(Math.PI * t) * 1.1;
            if(size < 0.35) continue;
            matrix.makeScale(size, size, size);
            matrix.setPosition(side * (19 + t * 11), 21 + t * 9 - t * t * 16, 19);
            matrix.premultiply(this.body.matrix);
            this.shop.drops.add(matrix, 0.5, 0.82, 1);
        }
    }

    // A pale box with crossed-out eyes that drifts and fades out of the way.
    drawGhost(player, x, y, seat, frame, time){
        this.deadFor += frame.dt;
        const fade = lerp(0.5, 0.2, smoothstep(this.deadFor, 0.6, 2.5));
        const drift = Math.sin(time * 1.6) * 4 + 16 * smoothstep(this.deadFor, 0, 1.5);
        this.ghost = fade;
        this.body.position.set(x, -y + LEG_HEIGHT + BODY.height / 2 + drift, 0);
        this.body.rotation.set(0, Math.sin(time * 0.9) * 0.3, Math.sin(time * 1.1) * 0.08);
        this.body.scale.setScalar(0.85);
        this.hull.visible = this.trace.visible = false;
        this.body.castShadow = false;
        this.label.update(x, -y + LEG_HEIGHT + BODY.height + drift, player, seat, frame,
            0.6 * (1 - smoothstep(this.deadFor, 1.5, 3)));
        this.x = x;
        this.top = this.head = this.body.position.y + 22;
    }

    // Colours, face, damage and the flashes that come and go.
    dress(player, dt, time){
        const { faces } = this.shop;
        const u = this.material.shared;
        const team = TEAM_COLOURS[player.team];
        if(this.painted !== player.colour || this.team !== player.team){
            this.painted = player.colour;
            this.team = player.team;
            this.colour.set(player.colour || '#cccccc');
            this.material.color.copy(this.colour);
            if(team !== undefined) this.material.color.set(team);
            u.uTrim.value.copy(this.colour);
            u.uTeam.value = team === undefined ? 0 : 1;
            this.leg = (this.leg || new THREE.Color()).copy(this.colour).lerp(INK, 0.42);
            this.shoe = (this.shoe || new THREE.Color()).copy(this.colour);
        }

        if(player.alive && player.health < this.health - 0.5){
            const lost = this.health - player.health;
            this.flash = Math.max(this.flash, clamp(0.4 + lost / 40, 0, 0.85));
            this.hurt = Math.max(this.hurt, 0.4);
            this.squash.velocity -= clamp(lost / 12, 0.6, 2.5);
        }
        this.health = player.health;
        this.hurt = Math.max(this.hurt - dt, 0);
        this.flash = Math.max(this.flash - dt * 4, 0);

        const worn = clamp((100 - player.health) / 100, 0, 1);
        const alive = player.alive;
        u.uDamaged.value = alive && worn > 0.02 ? 1 : 0;
        u.uDamage.value = faces.damage[worn > 0.72 ? 3 : worn > 0.48 ? 2 : worn > 0.22 ? 1 : 0];
        u.uDent.value = alive ? Math.pow(worn, 1.25) * 0.85 : 0;
        u.uBruise.value = alive ? smoothstep(worn, 0.55, 0.75) * 0.6 : 0;
        const picture = faces.avatar(player);
        u.uFace.value = !alive ? faces.expression('dead')
            : this.hurt > 0 ? faces.expression('hurt')
            : picture || faces.expression(worn > 0.68 ? 'worried' : 'grin');

        const flash = u.uFlash.value;
        if(!alive){
            colour.copy(GHOST);
            flash.set(colour.r, colour.g, colour.b, 0.45);
        } else {
            const shimmer = player.invincibility > 0 ? 0.28 + 0.22 * Math.sin(time * 11) : 0;
            flash.set(1, 1, 1, Math.max(this.flash, shimmer));
        }
        if(this.material.transparent === alive){
            this.material.transparent = !alive;
            this.material.depthWrite = alive;
        }
        this.material.opacity = alive ? 1 : this.ghost;
    }

    land(){
        const impact = clamp(this.fallSpeed / 35, 0.15, 1);
        this.crouch.velocity += 150 + 330 * impact;
        this.squash.velocity -= 2 + 7 * impact;
    }

    dispose(){
        this.shop.group.remove(this.body);
        this.material.dispose();
        this.ink.dispose();
        this.trace.material.dispose();
        this.label.dispose();
    }
}

export default Rig;
