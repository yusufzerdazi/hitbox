import * as THREE from 'three';
import { PALETTE, themeOf } from '../constants';

const DAY = {
    skyTop: 0x4aa3ff,
    haze: 0xdff0ff,
    sun: PALETTE.sun,
    sunSide: 0xffd95c,
    cloud: 0xffffff,
    cloudShade: 0xbfdcff,
    sand: 0xffe3a1,
    grassNear: PALETTE.hillNear,
    grassFar: PALETTE.hillFar,
    trunk: 0x8a5a3a,
    leafA: 0x2fb457,
    leafB: 0x7ed957,
    shallow: 0x45c9ee,
    sea: PALETTE.waterShallow,
    deep: PALETTE.waterDeep,
    abyss: 0x03234a,
    foam: 0xffffff,
    fish: 0x5fb8ea,
    fishFin: 0x9ad8f5,
};

// Colours not listed belong to things the moon doesn't have.
const MOON = {
    ...DAY,
    skyTop: 0x04050b,
    haze: 0x0c0e17,
    sun: 0xfffdf4,
    sunSide: 0xe6e0cc,
    sand: 0x8a8c95,
    grassNear: 0x9c9ea7,
    grassFar: 0x82848d,
    shallow: 0xa6a8b0,
    sea: 0x8d8f98,
    deep: 0x5d5f68,
    abyss: 0x313239,
    foam: 0xcfd0d5,
};

// Dusk, ash and lava where the sea was.
const VOLCANO = {
    skyTop: 0x2b1233,
    haze: 0xf0743a,
    sun: 0xffc061,
    sunSide: 0xff7d2e,
    cloud: 0x5d3d4c,
    cloudShade: 0x38222f,
    sand: 0x6e3024,
    grassNear: 0x5a4049,
    grassFar: 0x7c4a4a,
    trunk: 0x2a1a1c,
    leafA: 0x38282f,
    leafB: 0x47323a,
    shallow: 0xffa726,
    sea: 0xff6412,
    deep: 0xc02a0a,
    abyss: 0x5e0f0a,
    foam: 0xfff09a,
    fish: 0xff6412,
    fishFin: 0xff6412,
};

const SNOW = {
    ...DAY,
    skyTop: 0x5aa2e4,
    haze: 0xf1f7ff,
    sun: 0xfffbd8,
    sunSide: 0xffe7a3,
    cloudShade: 0xd0e0f2,
    sand: 0xc9ddf0,
    grassNear: 0xf2f8ff,
    grassFar: 0xd3e4f6,
    trunk: 0x6b5248,
    leafA: 0x4a9486,
    leafB: 0xa9d6d6,
    shallow: 0x7ad4ec,
    sea: 0x2e8cc2,
    deep: 0x0c4a7a,
    abyss: 0x052a4c,
};

const PALETTES = { day: DAY, moon: MOON, volcano: VOLCANO, snow: SNOW };

const SWITCH_TIME = 0.9;    // seconds to cross-fade between skies

// Every colour the scenery shaders use, as shared uniform objects, so changing
// theme recolours all of it at once.
export default class Theme {
    constructor(){
        this.colours = {};
        this.from = {};
        this.to = {};
        Object.keys(DAY).forEach(name => {
            this.colours[name] = { value: new THREE.Color(DAY[name]) };
            this.from[name] = new THREE.Color(DAY[name]);
            this.to[name] = new THREE.Color(DAY[name]);
        });
        this.space = { value: 0 };
        this.spaceFrom = 0;
        // How much of the light comes from lava, 0..1.
        this.glow = 0;
        this.glowFrom = 0;
        this.name = "day";
        this.progress = 1;
    }

    update(level, dt){
        const name = themeOf(level);
        if(level && name !== this.name){
            const target = PALETTES[name] || DAY;
            for(const key in this.colours){
                this.from[key].copy(this.colours[key].value);
                this.to[key].setHex(target[key]);
            }
            this.spaceFrom = this.space.value;
            this.glowFrom = this.glow;
            this.name = name;
            // The first level seen gets its sky straight away.
            this.progress = this.started ? 0 : 0.999;
        }
        if(level) this.started = true;
        if(this.progress >= 1) return;
        this.progress = Math.min(1, this.progress + dt / SWITCH_TIME);
        const t = this.progress * this.progress * (3 - 2 * this.progress);
        for(const key in this.colours){
            this.colours[key].value.copy(this.from[key]).lerp(this.to[key], t);
        }
        this.space.value = this.spaceFrom + ((this.name === "moon" ? 1 : 0) - this.spaceFrom) * t;
        this.glow = this.glowFrom + ((this.name === "volcano" ? 1 : 0) - this.glowFrom) * t;
    }
}
