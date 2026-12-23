import * as THREE from 'three';

// Procedural poses. Each fills a flat array so they can be blended by weight:
// two feet as (x along the ground from the player's centre, lift of the sole,
// toe pitch), then how the body sits on them. x and lean are signed along the
// direction passed in; a planted foot follows the ground, an airborne one
// doesn't.
export const AX = 0, AY = 1, AP = 2, BX = 3, BY = 4, BP = 5;
export const DROP = 6, LEAN = 7, STRETCH = 8, PLANT = 9, TWIST = 10;
export const POSE_SIZE = 11;

const { lerp, clamp, smoothstep } = THREE.MathUtils;

// Game units covered by one full cycle (two steps). Steps get quicker with
// speed but top out around five cycles a second; past that they get longer, so
// a sprint is a string of bounds instead of a blur.
export function strideLength(speed){
    const cadence = lerp(1.5, 4.6, Math.pow(clamp(speed / 30, 0, 1), 0.7));
    return Math.max(speed * 60 / cadence, 40);
}

const hermite = (a, b, m, u) => {
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m + (3 * u2 - 2 * u3) * b + (u3 - u2) * m;
};

// While a foot is down it moves back exactly as fast as the body moves
// forward, i.e. it stays put on the ground.
function runningFoot(phase, stride, speed, out, at){
    const effort = clamp(speed / 30, 0, 1);
    const reach = Math.min(stride * 0.6, lerp(34, 50, effort));
    const contact = reach / stride;
    phase -= Math.floor(phase);
    if(phase < contact){
        const s = phase / contact;
        out[at] = reach * (0.5 - s);
        out[at + 1] = 0;
        out[at + 2] = s < 0.25 ? lerp(0.3, 0, s / 0.25) : -0.8 * smoothstep(s, 0.55, 1);
        return;
    }
    const u = (phase - contact) / (1 - contact);
    const carry = -Math.min(stride * (1 - contact), reach * 1.7);
    out[at] = hermite(-reach / 2, reach / 2, carry, u);
    // The heel kicks up behind, the knee drives through, then the foot drops.
    out[at + 1] = lerp(7, 21, effort) * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 1.2);
    out[at + 2] = u < 0.3 ? lerp(-0.8, -1.35, u / 0.3) : lerp(-1.35, 0.3, smoothstep(u, 0.3, 0.85));
}

export const POSES = {
    run(out, { phase, stride, speed, effort }){
        runningFoot(phase, stride, speed, out, AX);
        runningFoot(phase + 0.5, stride, speed, out, BX);
        const contact = Math.min(0.6, 45 / stride);
        // Lowest as a foot takes the weight, highest between steps.
        const bounce = -Math.cos(4 * Math.PI * (phase - contact / 2));
        out[DROP] = lerp(0.5, 1.5, effort) - bounce * lerp(1.2, 3.8, effort);
        out[LEAN] = speed * 0.01;
        out[STRETCH] = bounce * 0.035 * effort;
        out[PLANT] = 1;
        out[TWIST] = Math.sin(2 * Math.PI * phase) * lerp(0.05, 0.13, effort);
    },
    idle(out, { time, tired }){
        const pace = lerp(2.4, 5.2, tired);
        out[AX] = 3; out[AY] = 0; out[AP] = 0;
        out[BX] = -3; out[BY] = 0; out[BP] = 0;
        const breath = Math.sin(time * pace);
        out[DROP] = 1.6 + tired * 4 - breath * lerp(0.9, 2, tired);
        out[LEAN] = tired * 0.1 + Math.sin(time * 0.8) * 0.018;
        out[STRETCH] = breath * lerp(0.014, 0.035, tired);
        out[PLANT] = 1;
        out[TWIST] = Math.sin(time * 0.5) * 0.1;
    },
    skid(out, { time }){
        out[AX] = 29; out[AY] = 0; out[AP] = 0.42;
        out[BX] = 7; out[BY] = 0; out[BP] = 0.12;
        out[DROP] = 7 + Math.sin(time * 50) * 0.5;
        out[LEAN] = -0.3;
        out[STRETCH] = -0.05;
        out[PLANT] = 1;
        out[TWIST] = 0;
    },
    // Sat back on the heels, feet out in front.
    slide(out, { time }){
        const rattle = Math.sin(time * 40) * 0.6;
        out[AX] = 34; out[AY] = 0; out[AP] = 0.3;
        out[BX] = 19; out[BY] = 0; out[BP] = 0.18;
        out[DROP] = 17 + rattle;
        out[LEAN] = -0.42;
        out[STRETCH] = -0.06;
        out[PLANT] = 1;
        out[TWIST] = 0;
    },
    rise(out, { airTime }){
        const tuck = smoothstep(airTime, 0.03, 0.2);
        out[AX] = lerp(4, 16, tuck); out[AY] = lerp(2, 17, tuck); out[AP] = lerp(-0.9, -0.15, tuck);
        out[BX] = lerp(-6, -13, tuck); out[BY] = lerp(0, 9, tuck); out[BP] = lerp(-0.9, -1.1, tuck);
        out[DROP] = -2;
        out[LEAN] = 0.05;
        out[STRETCH] = lerp(0.16, 0.04, tuck);
        out[PLANT] = 0;
        out[TWIST] = 0;
    },
    fall(out, { time, fallSpeed, brace }){
        const flail = clamp(fallSpeed / 14, 0.25, 1) * (1 - brace);
        const kick = Math.sin(time * 15);
        out[AX] = lerp(10 + kick * 15 * flail, 11, brace); out[AY] = lerp(8 + kick * 8 * flail, 1, brace); out[AP] = lerp(-0.5 + kick * 0.4, 0.15, brace);
        out[BX] = lerp(-10 - kick * 15 * flail, -8, brace); out[BY] = lerp(8 - kick * 8 * flail, 1, brace); out[BP] = lerp(-0.5 - kick * 0.4, 0.05, brace);
        out[DROP] = -3;
        out[LEAN] = Math.sin(time * 9) * 0.07 * flail;
        out[STRETCH] = 0.05 + 0.05 * clamp(fallSpeed / 20, 0, 1);
        out[PLANT] = 0;
        out[TWIST] = kick * 0.08 * flail;
    },
    boost(out, { time }){
        const flutter = Math.sin(time * 45) * 1.5;
        out[AX] = -27; out[AY] = 17 + flutter; out[AP] = -1.35;
        out[BX] = -22; out[BY] = 9 - flutter; out[BP] = -1.35;
        out[DROP] = -4;
        out[LEAN] = 0.62;
        out[STRETCH] = 0.2;
        out[PLANT] = 0;
        out[TWIST] = 0;
    },
    pound(out, { time }){
        out[AX] = 5; out[AY] = 1; out[AP] = 0;
        out[BX] = -5; out[BY] = 1; out[BP] = 0;
        out[DROP] = 3 + Math.sin(time * 60) * 0.7;
        out[LEAN] = 0;
        out[STRETCH] = 0.15;
        out[PLANT] = 0;
        out[TWIST] = 0;
    }
};
