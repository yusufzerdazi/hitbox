import * as THREE from 'three';
import { PLAYER_HEIGHT, PLAYER_WIDTH } from './constants';
import { BODY, groundQuad, limb, roundedBox, shoe, sweatDrop } from './characters/geometry';
import { blobMaterial, outlineMaterial, tintedMaterial } from './characters/materials';
import Faces from './characters/faces';
import Ground from './characters/ground';
import Instances from './characters/instances';
import Rig from './characters/rig';
import { quad } from './characters/label';
import Pointer from './pointer';
import { SEAT_COLOURS } from '../../constants/seats';
import { Ball, Breaker, Bomb, Flag, Halo, Orb } from './characters/props';

const MAX_PLAYERS = 100;
const PROPS = { flag: Flag, orb: Orb, ball: Ball, breaker: Breaker };

const matrix = new THREE.Matrix4();
const tilted = new THREE.Matrix4();

// Everything in state.players: the box people, and the flags, loot box and ball
// that the server also treats as players. Holds what they share; each one lives
// in ./characters.
class Characters {
    constructor(scene){
        this.scene = scene;
        this.group = new THREE.Group();
        scene.add(this.group);
        this.rigs = new Map();
        this.props = new Map();
        this.ground = new Ground();
        this.outline = { value: 1.6 };
        this.markers = SEAT_COLOURS.map(colour => this.buildMarker(colour));
        // To anyone here who's too far from the others to fit on the screen.
        this.finders = SEAT_COLOURS.map(colour => new Pointer(this.group, colour));
        this.ready = false;
        this.pointer = new Pointer(this.group);
        this.loose = { loose: true, x: 0, head: 0, flat: { value: 0 } };
    }

    // Built on the first frame, once we know what we're running on.
    prepare(mobile){
        this.ready = true;
        this.mobile = mobile;
        this.faces = new Faces(mobile);
        this.bodyGeometry = roundedBox(BODY.width, BODY.height, BODY.depth, BODY.radius, mobile ? 2 : 3, mobile ? 3 : 4);
        this.limbs = new Instances(this.group, limb(mobile), tintedMaterial(), {
            capacity: MAX_PLAYERS * 4, shadow: true, outline: outlineMaterial(this.outline)
        });
        this.shoes = new Instances(this.group, shoe(), tintedMaterial(), {
            capacity: MAX_PLAYERS * 2, shadow: true, outline: outlineMaterial(this.outline)
        });
        this.drops = new Instances(this.group, sweatDrop(), tintedMaterial({ emissive: 0x224466 }), {
            capacity: MAX_PLAYERS * 2, outline: outlineMaterial(this.outline)
        });
        this.blobs = new Instances(this.group, groundQuad(), blobMaterial(), { capacity: MAX_PLAYERS * 2 });
        this.pools = [this.limbs, this.shoes, this.drops, this.blobs];
        (this.waiting || []).forEach(avatar => this.faces.change(avatar));
    }

    // A slow-turning gem over the name of someone on this device.
    buildMarker(colour){
        const marker = new THREE.Mesh(
            new THREE.ConeBufferGeometry(9.5, 13, 4).rotateX(Math.PI),
            new THREE.MeshPhongMaterial({ color: colour, emissive: new THREE.Color(colour).multiplyScalar(0.45), flatShading: true, depthTest: false })
        );
        marker.renderOrder = 1003;
        marker.visible = false;
        this.group.add(marker);
        return marker;
    }

    update(frame){
        if(!this.ready) this.prepare(frame.mobile);
        const { view, time } = frame;
        this.outline.value = THREE.MathUtils.clamp(0.9 / view.scale, 1.5, 2.4);
        this.ground.refresh(frame.level);
        this.pools.forEach(p => p.reset());

        const marked = [];
        let holder = null, loose = null;
        frame.players.forEach(({ key, player, x, y, seat }) => {
            if(player.type === "halo") loose = this.lieAt(x, y);
            if(player.type) return;
            let rig = this.rigs.get(key);
            if(!rig){
                rig = new Rig(this, player);
                this.rigs.set(key, rig);
            }
            rig.seen = time;
            rig.name = player.name;
            rig.update(player, x, y, seat, frame);
            if(player.it && player.alive) holder = rig;
            if(seat >= 0 && player.alive) marked[seat] = rig;
        });
        // After the rigs, because a carried flag hangs off its carrier.
        frame.players.forEach(({ key, player, x, y }) => {
            const Prop = PROPS[player.type];
            if(!Prop) return;
            let prop = this.props.get(key);
            if(!prop){
                prop = new Prop(this, player);
                this.props.set(key, prop);
            }
            prop.seen = time;
            prop.update(frame, player, x, y, this);
        });
        this.sweep(this.rigs, time);
        this.sweep(this.props, time);
        this.faces.prune(name => !!this.rigNamed(name));

        const bomb = frame.gameMode.title === "Time Bomb";
        if((holder || loose) && !bomb && !this.halo) this.halo = new Halo(this);
        if(holder && bomb && !this.bomb) this.bomb = new Bomb(this);
        if(this.halo) this.halo.update(frame, bomb ? null : loose || holder);
        if(loose) this.pointer.update(frame, loose.x, -loose.head);
        else this.pointer.hide();
        if(this.bomb) this.bomb.update(frame, bomb ? holder : null);
        this.markers.forEach((marker, seat) => this.mark(marker, marked[seat], frame));
        const together = marked.filter(Boolean).length > 1;
        this.finders.forEach((finder, seat) => {
            const rig = marked[seat];
            if(rig && together) finder.update(frame, rig.x, -rig.head, PLAYER_WIDTH, PLAYER_HEIGHT);
            else finder.hide();
        });
        this.pools.forEach(p => p.commit());
    }

    // Stands in for the head the halo is over when it isn't over one.
    lieAt(x, y){
        this.loose.x = x + PLAYER_WIDTH / 2;
        this.loose.head = -y + 26;
        return this.loose;
    }

    sweep(things, time){
        things.forEach((thing, key) => {
            if(thing.seen === time) return;
            thing.dispose();
            things.delete(key);
        });
    }

    mark(marker, rig, frame){
        marker.visible = !!rig && frame.showGui;
        if(!marker.visible) return;
        const { time } = frame;
        // Drops in big at the start of each life, when you're looking for yourself.
        const arriving = Math.max(0, 1 - rig.age / 1.6);
        marker.scale.setScalar(rig.label.pixel * (1 + arriving * 1.8));
        marker.position.set(rig.x, rig.top + rig.label.pixel * (44 + arriving * 26 + Math.abs(Math.sin(time * 3)) * 4), 0);
        marker.rotation.y = time * 2;
    }

    rigNamed(name){
        let found = null;
        this.rigs.forEach(rig => { if(rig.name === name) found = rig; });
        return found;
    }

    // Soft shadow on whatever is below, however far down, so you can see where
    // someone in the air is going to land.
    addShadow(x, y, width, depth){
        this.ground.look(x, y);
        const below = this.ground.height(x);
        if(below === Infinity) return;
        const high = Math.max(below - y, 0);
        const spread = 1 + high / 500;
        const rise = this.ground.height(x - 14) - this.ground.height(x + 14);
        tilted.makeRotationZ(Math.abs(rise) < 40 ? Math.atan2(rise, 28) : 0);
        matrix.makeScale(width * spread, 1, depth * spread).premultiply(tilted).setPosition(x, -below + 0.8, 0);
        this.blobs.add(matrix, 0.5 / (1 + high / 160), 0, 0);
    }

    event(event){
        if(!this.ready) return;
        if(event.type === "collision" && event.location){
            this.rigs.forEach(rig => {
                const dx = event.location.x - rig.x, dy = -event.location.y - (rig.head - 25);
                if(Math.abs(dx) < 80 && Math.abs(dy) < 90) rig.knock(Math.min((event.speed || 0) / 35, 1), Math.sign(dx));
            });
        } else if(event.type === "boost"){
            const rig = this.rigNamed(event.name);
            if(rig) rig.boost(event.direction);
        } else if(event.type === "hit" && event.location && event.hitType !== "floor"){
            this.rigs.forEach(rig => {
                if(Math.abs(event.location.x + 25 - rig.x) < 60 && Math.abs(event.location.y + rig.head - 80) < 60) rig.bump(Math.min(event.speed / 30, 1));
            });
        }
    }

    changeAvatar(avatar){
        if(this.ready) this.faces.change(avatar);
        else this.waiting = (this.waiting || []).concat(avatar);
    }

    dispose(){
        this.scene.remove(this.group);
        this.markers.forEach(marker => {
            marker.geometry.dispose();
            marker.material.dispose();
        });
        this.finders.forEach(finder => finder.dispose());
        if(!this.ready) return;
        this.rigs.forEach(r => r.dispose());
        this.props.forEach(p => p.dispose());
        if(this.halo) this.halo.dispose();
        this.pointer.dispose();
        if(this.bomb) this.bomb.dispose();
        this.pools.forEach(p => p.dispose());
        this.faces.dispose();
        this.bodyGeometry.dispose();
        quad.dispose();
    }
}

export default Characters;
