// Shared units and palette for the 3.5D renderer.
//
// The server simulates a flat 2D game: x grows right, y grows DOWN, and a
// player's (x, y) is the bottom-left corner of their box. The scene keeps the
// same units but y grows UP, so scene = (x, -y, z). All gameplay happens on the
// z = 0 plane; +z points at the camera. Depth is purely visual.
export const PLAYER_WIDTH = 50;
export const PLAYER_HEIGHT = 80;    // 30 of legs + a 50 cube
export const LEG_HEIGHT = 30;
export const PLAYER_DEPTH = 44;
export const BALL_SIZE = 200;

// The death floor: players whose feet pass this (game y) drown. Some modes raise
// it as they go; frame.waterY is where it is now.
export const WATER_Y = 540;

// Solid ground runs from FRONT to BACK. Players occupy roughly z -22..22 (the
// "lane"), so scenery they pass in front of must stay behind LANE_BACK.
export const GROUND_FRONT = 42;
export const GROUND_BACK = -240;
export const LANE_BACK = -45;

// Maps with low gravity are set on the moon.
export const isMoon = level => !!level && level.gravity > 0 && level.gravity < 1;

// What a level looks like: "day", "moon", "volcano" or "snow".
export const themeOf = level => isMoon(level) ? "moon" : (level && level.theme) || "day";

export const TEAM_COLOURS = { red: 0xff4b4b, blue: 0x4b6bff };

export const PALETTE = {
    skyTop: 0x6db3ff,
    skyHorizon: 0xeaf3ff,
    sun: 0xfbff91,
    hillFar: 0x4fefb8,
    hillNear: 0x44db6c,
    grass: 0x4fd15a,
    grassDark: 0x2fa84a,
    soil: 0x7a5233,
    soilDark: 0x57371f,
    waterShallow: 0x1f9be0,
    waterDeep: 0x064273,
    halo: 0xffd23f,
    deathWall: 0xf0af00,
    ink: 0x1c1c28,
    cream: 0xfff8e7,
};
