// Seeded randomness, so a level always grows the same tufts and stones.
export function seeded(seed){
    let a = Math.floor(Math.abs(seed) * 7919) + 1;
    return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const between = (rng, min, max) => min + (max - min) * rng();
export const pick = (rng, list) => list[Math.floor(rng() * list.length)];

// Smooth, cheap 1D variation in 0..1.
export const wobble = x => 0.5 + 0.25 * Math.sin(x * 0.0113) + 0.25 * Math.sin(x * 0.0271 + 1.7);
