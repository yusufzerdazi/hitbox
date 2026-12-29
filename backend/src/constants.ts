export default Object.freeze({
    ACCELERATION: 3,
    VERTICALACCELERATION: 0.4,
    TERMINAL: 30,
    JUMPSPEED: 20,
    PLATFORMHEIGHT: 400,
    PLAYERWIDTH: 50,
    BALLWIDTH: 200,
    PLAYERHEIGHT: 80,
    SHUNTSPEED: 5,
    WIDTH: 960,
    HEIGHT: 540,
    WALLDAMPING: 0.75,
    DAMAGETHRESHOLD: 5,
    FRICTION: 0.99,
    BOOSTSPEED: 35,
    SLIDESPEED: 65,
    SLIDEACCELERATION: 5,
    SLIDEKICK: 42,
    LAUNCHSPEED: 30,
    SLIDEFRICTION: 0.98,
    DUCKEDHEIGHT: 1/5,
    MAXPLAYERS: 10,
    MAXGUESTS: 4,               // on one device, besides whoever logged in
    GUESTCOLOURS: ["#5fe3ff", "#ff94dc", "#a4f55c", "#ffa552"],     // to match the web app's SEAT_COLOURS
    BOOSTCOST: 60,
    TAPLASTS: 8,                // ticks a press of jump waits for the ground or the stamina
    LEDGELASTS: 8,              // ticks after leaving the ground in which jumping is still free
    // Stamina that comes back per tick, on the ground and (in full gravity) in the air.
    // Jumping again in mid-air is only limited by stamina, so AIRRECOVERY must stay well
    // under BOOSTCOST * VERTICALACCELERATION / (2 * JUMPSPEED) = 0.6: at that, a jump pays
    // for itself by the time it's back where it started, and nobody need ever come down.
    RECOVERY: 1.5,
    AIRRECOVERY: 0.3,
    MAXDISTANCE: 0,
    DEATHMETHODS: [" murdered ", " boxed ", " destroyed ", " hit ", " killed "],
    SUICIDEMETHODS: [" drowned", " killed themself", " died"],
    MOONDEATHMETHODS: [" sank into the moondust", " died", " floated off"],
    LAVADEATHMETHODS: [" was cooked", " melted", " took a lava bath"],
    TEAM1: "red",
    TEAM2: "blue",
    THWACKSPEED: 30
});