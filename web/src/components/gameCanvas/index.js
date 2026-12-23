import React from 'react';
import * as THREE from 'three';
import { connect } from 'react-redux';
import Utils from '../../utils';
import styles from './styles.module.css';
import { FOLLOWING } from '../../constants/cameraTypes';
import { PLAYERS } from '../../constants/actionTypes';
import { PALETTE, PLAYER_WIDTH, WATER_Y } from './constants';
import attachCameraControls from './input';
import Backdrop from './backdrop';
import World from './world';
import Characters from './characters';
import Effects from './effects';

const FOV = 32;
const PITCH = 0.17;             // camera looks slightly down, so tops of things show
const MIN_SCALE = 0.2;
const MAX_SCALE = 1.5;
const LOOK_AHEAD = 5;           // frames of velocity the camera leads by
const WHITE = new THREE.Color(0xffffff);
const MOON_BOUNCE = new THREE.Color(0x4a4c55);
const LAVA_BOUNCE = new THREE.Color(0xff7a30);
const LAVA_LIGHT = new THREE.Color(0xffc48a);
const HOME = { x: 480, y: 270 };

const mapDispatchToProps = dispatch => ({
    updatePlayers: x => dispatch({
        type: PLAYERS,
        players: x
    })
});

const mapStateToProps = state => {
    return {
        cameraType: state.options.cameraType,
        players: state.stats.players
    }
};

// Renders the 2D simulation as a 3.5D diorama: gameplay stays on the z = 0
// plane while everything has real depth. This class is the stage (renderer,
// camera, lights, smoothing); the world, backdrop, characters and effects are
// separate modules that each get update(frame) once per animation frame.
//
// frame = {
//   dt, time,              seconds (dt is clamped)
//   state, level,          live colyseus state, read-only
//   players,               [{ key, player, x, y }] with smoothed game coords
//   myName, showGui, gameMode, mobile,
//   waterY,                where the sea is (game y)
//   timeLeft,              seconds on the round's clock, if it has one
//   view: { x, y, scale, width, height, left, right, top, bottom, camera }
// }                        view extents are game coords visible at z = 0
class GameCanvas extends React.Component {
    constructor(props) {
        super(props);
        this.mountRef = React.createRef();
        this.scale = Utils.isMobile() ? 0.3 : 1;
        this.zoomRate = 1;
        this.focus = { ...HOME, leadX: 0, leadY: 0 };
        this.tracks = new Map();
        this.gameMode = { title: null, subtitle: null };
        this.countdown = "";
        this.showGui = true;
        this.time = 0;
        this.state = { unsupported: false };
    }

    componentDidMount() {
        try {
            this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
        } catch (e) {
            this.setState({ unsupported: true });
            return;
        }
        this.mobile = Utils.isMobile();
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.mountRef.current.appendChild(this.renderer.domElement);

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(FOV, 1, 50, 60000);
        this.buildLights();

        this.backdrop = new Backdrop(this.scene);
        this.world = new World(this.scene);
        this.characters = new Characters(this.scene);
        this.effects = new Effects(this.scene);

        this.fullScreen();
        this.onResize = () => this.fullScreen();
        window.addEventListener('resize', this.onResize);
        this.detachControls = attachCameraControls(this.renderer.domElement, this);

        this.lastFrame = performance.now();
        const loop = now => {
            this.raf = requestAnimationFrame(loop);
            this.tick(now);
        };
        this.raf = requestAnimationFrame(loop);
    }

    componentWillUnmount() {
        if(!this.renderer) return;
        cancelAnimationFrame(this.raf);
        window.removeEventListener('resize', this.onResize);
        this.detachControls();
        [this.effects, this.characters, this.world, this.backdrop].forEach(m => m.dispose());
        this.renderer.dispose();
        this.renderer.domElement.remove();
    }

    buildLights() {
        this.sky = new THREE.HemisphereLight(0xf2f8ff, 0xa8987c, 0.7);
        this.sun = new THREE.DirectionalLight(0xfff3d6, 0.55);
        this.sun.castShadow = true;
        this.sun.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048);
        this.sun.shadow.bias = -0.0003;
        this.scene.add(this.sky, this.sun, this.sun.target);
    }

    // Harder light on the moon, with nothing but grey dust to bounce it back, and a
    // glow from below where there's lava.
    tintLights(moon, lava) {
        if(this.litFor === moon + 2 * lava) return;
        this.litFor = moon + 2 * lava;
        this.sky.intensity = 0.7 - 0.22 * moon;
        this.sky.groundColor.setHex(0xa8987c).lerp(MOON_BOUNCE, moon).lerp(LAVA_BOUNCE, lava);
        this.sun.intensity = 0.55 + 0.2 * moon;
        this.sun.color.setHex(0xfff3d6).lerp(WHITE, moon).lerp(LAVA_LIGHT, lava);
    }

    // Keep the shadow map tight around what's on screen, snapped to coarse
    // steps so shadow edges don't crawl as the camera moves.
    aimSun(view) {
        const reach = Math.min(Math.max(view.width, view.height) / view.scale / 2 + 300, 3500);
        const size = Math.ceil(reach / 250) * 250;
        const shadow = this.sun.shadow.camera;
        if(shadow.right !== size){
            shadow.left = shadow.bottom = -size;
            shadow.right = shadow.top = size;
            shadow.near = 100;
            shadow.far = 9000;
            shadow.updateProjectionMatrix();
        }
        const texel = 2 * size / this.sun.shadow.mapSize.x;
        const x = Math.round(view.x / texel) * texel;
        const y = Math.round(-view.y / texel) * texel;
        this.sun.target.position.set(x, y, 0);
        this.sun.position.set(x - 1500, y + 2600, 3200);
    }

    // Server state arrives in patches; ease towards it so uneven networks and
    // high refresh rates still look smooth, but snap on respawns.
    trackPlayers(dt) {
        const blend = 1 - Math.exp(-dt * 40);
        const players = [];
        this.serverState.players.forEach((player, key) => {
            if(typeof player.x !== "number" || typeof player.y !== "number") return;
            let track = this.tracks.get(key);
            if(!track || Math.abs(track.x - player.x) > 250 || Math.abs(track.y - player.y) > 250){
                track = { x: player.x, y: player.y };
                this.tracks.set(key, track);
            } else {
                track.x += (player.x - track.x) * blend;
                track.y += (player.y - track.y) * blend;
            }
            players.push({ key, player, x: track.x, y: track.y });
        });
        this.tracks.forEach((_, key) => {
            if(!this.serverState.players.has(key)) this.tracks.delete(key);
        });
        return players;
    }

    followPlayer(players, dt) {
        if(this.props.cameraType !== FOLLOWING) return;
        let target = players.find(({ player }) => player.name === this.myName && !player.orb && player.alive);
        // Out of it, or waiting for the next round: watch somebody who's playing. Racers
        // who fall are back in a moment.
        const { title } = this.gameMode;
        if(!target && (title === "Death Wall" || title === "Spleef" || (title === "Race" && !players.some(({ player }) => player.name === this.myName)))){
            target = players.filter(({ player }) => !player.type && !player.orb && player.alive)
                .reduce((best, one) => !best || (title === "Race" && one.player.lives > best.player.lives) ? one : best, null);
        }
        if(!target) return;
        const blend = 1 - Math.exp(-dt * 6.3);
        this.focus.leadX += (target.player.xVelocity * LOOK_AHEAD - this.focus.leadX) * blend;
        this.focus.leadY += (target.player.yVelocity * LOOK_AHEAD - this.focus.leadY) * blend;
        this.focus.x = target.x + PLAYER_WIDTH / 2 + this.focus.leadX;
        this.focus.y = target.y + this.focus.leadY - 100;
    }

    // Where the sea has got to, smoothed like the players.
    trackWater(level, dt) {
        const waterY = level && typeof level.waterY === "number" ? level.waterY : WATER_Y;
        if(this.waterY === undefined || Math.abs(waterY - this.waterY) > 200) this.waterY = waterY;
        this.waterY += (waterY - this.waterY) * (1 - Math.exp(-dt * 12));
        return this.waterY;
    }

    placeCamera() {
        const width = this.width, height = this.height;
        const distance = height / this.scale / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
        const { x, y } = this.focus;
        this.camera.position.set(x, -y + distance * Math.sin(PITCH), distance * Math.cos(PITCH));
        this.camera.lookAt(x, -y, 0);
        const shake = this.effects.shake;
        if(shake > 0.1){
            this.camera.position.x += (Math.random() - 0.5) * shake;
            this.camera.position.y += (Math.random() - 0.5) * shake;
        }
        this.camera.updateMatrixWorld();
        const halfW = width / this.scale / 2, halfH = height / this.scale / 2;
        return {
            x, y, width, height, scale: this.scale, camera: this.camera,
            left: x - halfW, right: x + halfW, top: y - halfH, bottom: y + halfH
        };
    }

    tick(now) {
        const dt = Math.min((now - this.lastFrame) / 1000, 0.1);
        this.lastFrame = now;
        this.time += dt;
        if(this.zoomRate !== 1) this.setScale(this.scale * Math.pow(this.zoomRate, dt * 60));

        const players = this.serverState ? this.trackPlayers(dt) : [];
        this.followPlayer(players, dt);
        const view = this.placeCamera();
        this.aimSun(view);

        this.frame = {
            dt, time: this.time, view, players,
            state: this.serverState,
            level: this.serverState && this.serverState.level,
            waterY: this.trackWater(this.serverState && this.serverState.level, dt),
            timeLeft: this.timeLeft,
            myName: this.myName,
            showGui: this.showGui,
            gameMode: this.gameMode,
            mobile: this.mobile
        };
        this.backdrop.update(this.frame);
        this.tintLights(this.backdrop.theme.space.value, this.backdrop.theme.glow);
        this.world.update(this.frame);
        this.characters.update(this.frame);
        this.effects.update(this.frame);
        this.renderer.render(this.scene, this.camera);
    }

    // ---- interface used by the game service and page ----

    draw(state, name, lastWinner, showGui) {
        this.serverState = state;
        this.myName = name;
        this.showGui = showGui;
    }

    event(event) {
        if(!this.frame) return;
        this.effects.event(event, this.frame);
        this.characters.event(event, this.frame);
    }

    changeAvatar(avatar) {
        if(this.characters) this.characters.changeAvatar(avatar);
    }

    newGame(players) {
        this.props.updatePlayers(players);
    }

    setCountdown(timer) {
        this.countdown = timer;
    }

    setGameMode(gameMode) {
        this.gameMode = gameMode;
    }

    updateGameCountdown(ticks) {
        this.timeLeft = ticks / 60;
    }

    analogScale(axisChange) {
        this.zoomRate = (50 + axisChange) / 50;
    }

    setScale(scale, max = MAX_SCALE) {
        if(scale) this.scale = Math.min(Math.max(MIN_SCALE, scale), max);
    }

    panBy(dx, dy) {
        this.focus.x -= dx / this.scale;
        this.focus.y -= dy / this.scale;
    }

    resetCamera() {
        this.scale = this.mobile ? 0.6 : 1;
        this.focus = { ...HOME, leadX: 0, leadY: 0 };
    }

    fullScreen() {
        if(!this.renderer) return;
        this.width = window.innerWidth;
        this.height = window.innerHeight;
        this.renderer.setSize(this.width, this.height);
        this.camera.aspect = this.width / this.height;
        this.camera.updateProjectionMatrix();
    }

    render() {
        return (
            <div ref={this.mountRef} className={styles.fullScreen} style={{ background: `#${PALETTE.skyHorizon.toString(16)}` }}>
                {this.state.unsupported && <p>Hitbox needs WebGL, which this browser has turned off.</p>}
            </div>
        );
    }
}

export default connect(mapStateToProps, mapDispatchToProps, null, {forwardRef : true})(GameCanvas);
