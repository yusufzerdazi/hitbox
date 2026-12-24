import Matter from "matter-js";

import GameMode from "../game/gameMode";
import Level from "../level/level";
import Ball from "../players/ball";
import Player from "../players/player";
import PlayerTypes from "../players/playerTypes";
import Shape from "../level/shape";
import Square from "../level/square";
import Slope from "../level/slope";
import Constants from "../constants";
import Utils from "../utils";
import { Kicker, roll } from "./rolling";

const NON_COLLIDING_TYPES = new Set([
    "trunk",
    "leaves",
    "goal",
    "backgroundleaves",
    // Hill fill rects sit beneath slopes purely as visual padding so the hill
    // reads as a solid mass. Their vertical sides happen to align with slope
    // segment boundaries; if they were collidable, players running up a hill
    // could sometimes hit a fill's left edge as a "wall" instead of smoothly
    // continuing up the slope.
    "hillfill",
]);

const CATEGORY_PLAYER = 0x0001;
const CATEGORY_PLATFORM = 0x0002;

// Matter integrates with delta in milliseconds; default _baseDelta is 1000/60.
// We use the same so velocity is interpreted as pixels/frame and Body.setVelocity's
// internal timeScale collapses to 1 (otherwise it scales velocities by ~1/16.66).
const PHYSICS_DELTA = 1000 / 60;

interface PendingHit {
    hitType: "leftWall" | "rightWall" | "ceiling" | "floor";
    speed: number;
    platform: Shape;
}

// Feet this close to a surface count as touching it.
const TOUCHING = 2;
// Steepest ground a runner is kept on when it falls away beneath them.
const STEEPEST = 1.5;
// Gentlest slope that can be slid down, and the speed below which a slide that
// has run out onto the flat ends in a crouch.
const SLIPPERY = 0.1;
const SLIDE_OVER = 5;
// How fast the football has to hit something for it to be heard.
const THUD = 3;

const slopeTop = (slope: Slope) => slope.y;
const slopeBottom = (slope: Slope) => slope.y + slope.height;
// Change in y per pixel to the right: negative rises to the right.
const gradient = (slope: Slope) =>
    (slope.direction === "up-right" ? -1 : 1) * (slope.height / slope.width);
// Height of the surface under a box from x - halfW to x + halfW. The corner on
// the uphill side is the one that touches; past either end the surface is level.
const surfaceUnder = (slope: Slope, x: number, halfW: number) => {
    const upRight = slope.direction === "up-right";
    const corner = Math.min(Math.max(upRight ? x + halfW : x - halfW, slope.x), slope.x + slope.width);
    const along = (corner - slope.x) / slope.width;
    return slope.y + slope.height * (upRight ? 1 - along : along);
};
const isOver = (shape: Shape, x: number, halfW: number) =>
    x + halfW > shape.x && x - halfW < shape.x + shape.width;

class Physics {
    private engine: Matter.Engine;
    private world: Matter.World;
    private levelRef: Level | null = null;
    private platformBodies = new Map<Shape, Matter.Body>();
    private playerBodies = new Map<string, Matter.Body>();
    private playerKeys = new Map<Matter.Body, string>();
    private bodyToPlatform = new Map<number, Shape>();
    private wasOnSurface = new Map<string, boolean>();
    // Slopes are resolved here rather than by Matter, see resolveSlopes().
    private slopes: Slope[] = [];
    // Gradient under each player who ended the last tick standing on a slope.
    private footing = new Map<string, number>();
    // Gradient of the ramp they came up, kept while they cross its lip.
    private ramp = new Map<string, number>();
    // Players still holding down since a slide began. They keep sliding wherever
    // they land, rather than pounding or stopping dead.
    private slid = new Set<string>();
    // Players on their way down from a pound.
    private pounding = new Set<string>();
    // Tracks which platform body IDs each player was already touching last frame.
    // Used to fire wall-bounce only on the transition (not while held against the wall).
    private prevContacts = new Map<string, Set<number>>();

    constructor() {
        this.engine = Matter.Engine.create();
        this.world = this.engine.world;
        // Per-frame Δv from gravity = gravity.y * gravity.scale * delta². With delta = baseDelta,
        // setting gravity.scale = 1/baseDelta² makes gravity.y read directly as pixels/frame².
        this.engine.gravity.x = 0;
        this.engine.gravity.y = Constants.VERTICALACCELERATION;
        (this.engine.gravity as any).scale = 1 / (PHYSICS_DELTA * PHYSICS_DELTA);
    }

    calculate(players: Player[], level: Level, gameMode: GameMode): any[] {
        const messages: any[] = [];

        this.syncLevel(level);
        this.syncPlatformDurability(level);

        const playerKey = (p: Player) => p.clientId || p.sessionId || p.name;
        const liveKeys = new Set<string>();
        // Players on their way up, who mustn't be held to the ground.
        const airborne = new Set<string>();

        // Apply input-driven velocity changes (boost, jump, drift, ducked) before integration.
        players.forEach((player) => {
            const key = playerKey(player);
            if (!key) return;
            liveKeys.add(key);
            if (player instanceof Ball) return;

            const skipBody =
                !player.alive || !!player.attachedToPlayer || player.health === 0;
            if (skipBody) {
                player.sliding = false;
                player.ledge = 0;
                this.removeBody(key);
                return;
            }

            const body = this.ensureBody(key, player);
            this.applyDuckedAndBoost(player, key, level, messages);
            this.applyHorizontalAcceleration(player, level);
            const jumped = this.applyJump(player);
            this.applyDriftDecay(player, level);
            if (player.sliding) this.applySlide(player, this.footing.get(key) || 0, level, messages);

            // Push schema state into the body for this tick. While ducked, the
            // original physics filters the player out of movement, so the body
            // shouldn't slide horizontally — but yVelocity must still apply so
            // jumps out of a crouch launch the player.
            const targetCenter = this.bodyCenterForPlayer(player);
            Matter.Body.setPosition(body, targetCenter);
            const velocity = {
                x: player.ducked ? 0 : player.xVelocity,
                y: player.yVelocity,
            };
            const slope = this.footing.get(key);
            if (slope !== undefined && player.onSurface) {
                // xVelocity is speed along the ground, so climbing covers less x.
                velocity.x /= Math.hypot(1, slope);
                const rise = -velocity.x * slope;
                // Matter adds gravity on top, which would dip the feet into the
                // corner of whatever the ramp leads up to.
                if (!jumped) velocity.y = -rise - this.engine.gravity.y - TOUCHING / 4;
                // Jumping up a steep slope has to outrun the ground.
                else velocity.y = -Math.max(Constants.JUMPSPEED, rise + 5);
            }
            Matter.Body.setVelocity(body, velocity);
            if (jumped || player.yVelocity < 0) airborne.add(key);
        });

        // Drop bodies for players that disappeared this tick.
        Array.from(this.playerBodies.keys()).forEach((key) => {
            if (!liveKeys.has(key)) this.removeBody(key);
        });

        // Capture pre-step positions and velocities. We need the velocity *before*
        // Matter's collision solver zeroes it out so wall bounce can use the
        // approach speed.
        const preStep = new Map<
            string,
            { x: number; y: number; xVel: number; yVel: number; speed: number }
        >();
        this.playerBodies.forEach((body, key) => {
            preStep.set(key, {
                x: body.position.x,
                y: body.position.y,
                xVel: body.velocity.x,
                yVel: body.velocity.y,
                speed: Math.hypot(body.velocity.x, body.velocity.y),
            });
        });

        Matter.Engine.update(this.engine, PHYSICS_DELTA);

        // Resolve contacts: classify each pair as wall/floor/ceiling and react.
        const contacts = this.collectActiveContacts();
        const onSurfaceNow = new Map<string, boolean>();
        const landingPlatforms = new Map<string, Shape>();
        const currentContacts = new Map<string, Set<number>>();
        contacts.forEach(({ pair, key, platform, body, platformBody }) => {
            const player = players.find((p) => playerKey(p) === key);
            if (!player) return;
            const pre = preStep.get(key);
            let hit = this.classifyContact(pair, body, platformBody);
            if (!hit) return;
            // Feet that were above the platform came in through its top, even if
            // they only caught the corner. Without this a fast fall onto a ledge,
            // or a run across two platforms side by side, reads as hitting a wall.
            const feet = pre ? pre.y + player.height / 2 : Infinity;
            if (hit !== "floor" && feet <= platform.topY() + TOUCHING) {
                hit = "floor";
                Matter.Body.setVelocity(body, { x: pre.xVel, y: 0 });
            }
            const speed = pre ? pre.speed : Math.hypot(body.velocity.x, body.velocity.y);
            const prevSet = this.prevContacts.get(key);
            const isNewContact = !prevSet || !prevSet.has(platformBody.id);
            let curSet = currentContacts.get(key);
            if (!curSet) {
                curSet = new Set();
                currentContacts.set(key, curSet);
            }
            curSet.add(platformBody.id);
            this.handleHit(
                player,
                body,
                platform,
                hit,
                speed,
                pre,
                isNewContact,
                gameMode,
                messages,
                onSurfaceNow,
                landingPlatforms
            );
        });
        this.prevContacts = currentContacts;

        players.forEach((player) => {
            const key = playerKey(player);
            const body = this.playerBodies.get(key);
            const pre = preStep.get(key);
            if (!body || !pre) return;
            this.resolveSlopes(player, key, body, pre, airborne.has(key), gameMode, messages, onSurfaceNow);
        });

        // Pull body state back into the schema.
        players.forEach((player) => {
            const key = playerKey(player);
            const body = this.playerBodies.get(key);
            if (!body) return;
            player.x = body.position.x - player.width / 2;
            player.y = body.position.y + player.height / 2;
            player.xVelocity = body.velocity.x;
            player.yVelocity = body.velocity.y;
        });

        // Update onSurface flags. (gameMode.onLanding is fired inside handleHit
        // so it sees the pre-impact velocity — Spleef's "broke through" branch
        // depends on yVelocity being the landing speed, not the post-snap 0.)
        players.forEach((player) => {
            const key = playerKey(player);
            const nowOn = !!onSurfaceNow.get(key);
            player.onSurface = nowOn;
            this.wasOnSurface.set(key, nowOn);
        });

        // Attached players ride their host (skip engine integration entirely).
        PlayerTypes.movingPlayers(players).forEach((player) => (player.attachedPlayers = 0));
        PlayerTypes.attachedPlayers(players).forEach((player) => {
            const host = PlayerTypes.movingPlayers(players).filter(
                (p) => p.name == player.attachedToPlayer
            )[0];
            if (!host) {
                player.attachedToPlayer = null;
                player.invincibility = 1000;
                return;
            }
            host.attachedPlayers = (host.attachedPlayers | 0) + 1;
            player.x = host.x;
            player.y = host.y - 100 * host.attachedPlayers;
        });

        players.forEach((player) => {
            if (player instanceof Ball && player.alive && player.health > 0)
                this.rollBall(player, players, preStep, level, gameMode, messages);
        });

        // Player-vs-player collisions reuse the original AABB/shunt/damage rules.
        this.calculatePlayerCollisions(players, gameMode, messages);

        // Drowning: anything that falls past the death floor dies.
        const methods =
            level.theme === "volcano" ? Constants.LAVADEATHMETHODS
            : level.gravity < 1 ? Constants.MOONDEATHMETHODS : Constants.SUICIDEMETHODS;
        PlayerTypes.livingPlayers(players).forEach((player) => {
            if (player.y >= level.waterY + Constants.PLAYERHEIGHT) {
                player.death();
                messages.push([
                    "event",
                    {
                        type: "death",
                        timestamp: Utils.millis(),
                        causeOfDeath: "water",
                        killed: { name: player.name, colour: player.colour },
                        location: { x: player.x, y: player.y },
                        method: methods[Math.floor(Math.random() * methods.length)],
                    },
                ]);
            }
        });

        PlayerTypes.invulnerablePlayers(players).forEach((player) => {
            player.invincibility -= 20;
        });

        return messages;
    }

    // ---------- input / velocity prep -----------

    private applyDuckedAndBoost(
        player: Player,
        key: string,
        level: Level,
        messages: any[]
    ) {
        if (player.boostRight && player.boostLeft) {
            // cancel out
        } else if (
            player.boostRight &&
            player.boostCooldown + Constants.BOOSTCOST <= 100 &&
            player.alive
        ) {
            player.xVelocity = Math.max(player.xVelocity, Constants.BOOSTSPEED);
            player.boostCooldown += Constants.BOOSTCOST;
            messages.push(["boost", { name: player.name, direction: "right" }]);
        } else if (
            player.boostLeft &&
            player.boostCooldown + Constants.BOOSTCOST <= 100 &&
            player.alive
        ) {
            player.xVelocity = Math.min(player.xVelocity, -Constants.BOOSTSPEED);
            player.boostCooldown += Constants.BOOSTCOST;
            messages.push(["boost", { name: player.name, direction: "left" }]);
        } else if (
            player.clicked &&
            player.boostRight == 0 &&
            player.xVelocity != 0 &&
            player.boostCooldown + Constants.BOOSTCOST <= 100 &&
            player.alive
        ) {
            player.xVelocity =
                Math.max(Math.abs(player.xVelocity), Constants.BOOSTSPEED) * Math.sign(player.xVelocity);
            player.boostCooldown += Constants.BOOSTCOST;
            messages.push([
                "boost",
                { name: player.name, direction: player.xVelocity > 0 ? "right" : "left" },
            ]);
        }

        if (player.onSurface) this.pounding.delete(key);
        const grounded = player.down && player.onSurface && player.yVelocity >= 0;
        player.sliding =
            grounded &&
            (Math.abs(this.footing.get(key) || 0) >= SLIPPERY ||
                (this.slid.has(key) && Math.abs(player.xVelocity) > SLIDE_OVER));
        if (player.sliding) {
            const slope = this.footing.get(key) || 0;
            // Pushing off downhill gets up to speed at once.
            if (!this.slid.has(key) && player.xVelocity * slope >= 0) {
                const kicked = Math.sign(slope) * Math.max(Math.abs(player.xVelocity), Constants.SLIDEKICK);
                player.xVelocity = this.slideSpeed(player, player.xVelocity, kicked, messages);
            }
            this.slid.add(key);
        }
        else if (grounded || !player.down) this.slid.delete(key);

        if (grounded && !player.sliding) {
            // The floor-contact handler also fires gameMode.onLanding once per
            // frame the player is on a platform; we don't double-fire here.
            player.ducked = true;
            player.yVelocity = 0;
            player.boostCooldown = Math.max(player.boostCooldown, 50);
        } else {
            player.ducked = false;
        }

        if (
            player.down &&
            player.boostCooldown + Constants.BOOSTCOST <= 100 &&
            !player.onSurface &&
            !this.slid.has(key) &&
            player.alive
        ) {
            this.pounding.add(key);
            player.ledge = 0;
            player.yVelocity = Constants.BOOSTSPEED;
            player.boostCooldown += Constants.BOOSTCOST;
            messages.push([
                "boost",
                { name: player.name, direction: "down", timestamp: Utils.millis() },
            ]);
        }

        const recovery = player.onSurface ? Constants.RECOVERY : level.airRecovery;
        player.boostCooldown = Math.max(player.boostCooldown - recovery, 0);
        player.boostRight = false;
        player.boostLeft = false;
        player.boostDown = false;
        player.clicked = false;
    }

    private applyHorizontalAcceleration(player: Player, level: Level) {
        if (player.sliding) return;
        const acceleration = Constants.ACCELERATION * this.gripOf(player, level);
        if (Math.abs(player.xVelocity) <= Constants.TERMINAL) {
            if (player.right) {
                const m = player.right === true ? 1 : (1 / 0.75) * (player.right as number);
                player.xVelocity =
                    m * Math.min(player.xVelocity + acceleration, Constants.TERMINAL);
            }
            if (player.left) {
                const m = player.left === true ? 1 : (1 / 0.75) * (player.left as number);
                player.xVelocity =
                    m * Math.max(player.xVelocity - acceleration, -Constants.TERMINAL);
            }
        } else {
            if (player.right && player.xVelocity < 0) {
                const m = player.right === true ? 1 : (1 / 0.75) * (player.right as number);
                player.xVelocity =
                    m * Math.min(player.xVelocity + acceleration, Constants.TERMINAL);
            } else if (player.left && player.xVelocity > 0) {
                const m = player.left === true ? 1 : (1 / 0.75) * (player.left as number);
                player.xVelocity =
                    m * Math.max(player.xVelocity - acceleration, -Constants.TERMINAL);
            } else {
                player.xVelocity = player.xVelocity * Constants.FRICTION;
            }
        }
    }

    // Free from the ground, or just after running off it; in the air, as often as
    // there's the stamina for it.
    private applyJump(player: Player): boolean {
        const wanted = player.space || player.tapped > 0;
        if (player.tapped > 0) player.tapped--;
        // Being knocked up off the ground isn't running off it.
        if (player.onSurface) player.ledge = player.yVelocity > -1 ? Constants.LEDGELASTS + 1 : 0;
        const late = !player.onSurface && player.ledge > 0;
        if (player.ledge > 0) player.ledge--;
        if (!wanted || !player.alive) return false;
        if (player.onSurface || late) {
            player.space = false;
        } else {
            if (player.boostCooldown + Constants.BOOSTCOST > 100) return false;
            player.boostCooldown += Constants.BOOSTCOST;
        }
        // Off the top of a ramp it adds to the climb, as it would have on the ramp.
        player.yVelocity = -Math.max(Constants.JUMPSPEED, late ? 5 - player.yVelocity : 0);
        player.tapped = 0;
        player.ledge = 0;
        return true;
    }

    private gripOf(player: Player, level: Level) {
        return player.onSurface ? level.grip : 1;
    }

    private applyDriftDecay(player: Player, level: Level) {
        if (player.sliding) return;
        if (!player.right && !player.left) {
            const sign = Math.sign(player.xVelocity);
            const magnitude = Math.abs(player.xVelocity);
            const decel = Constants.ACCELERATION * this.gripOf(player, level) ** 2;
            player.xVelocity = Math.max(0, magnitude - decel) * sign;
        }
    }

    // Slopes pull sliders downhill, past running speed; on the flat they coast.
    private applySlide(player: Player, slope: number, level: Level, messages: any[]) {
        const before = player.xVelocity;
        const pull = (Constants.SLIDEACCELERATION * slope) / Math.hypot(1, slope);
        const speed = Math.abs(slope) < SLIPPERY ? before * Constants.SLIDEFRICTION ** level.grip : before + pull;
        player.xVelocity = this.slideSpeed(player, before, speed, messages);
    }

    private slideSpeed(player: Player, before: number, speed: number, messages: any[]) {
        if (Math.abs(before) <= Constants.TERMINAL && Math.abs(speed) > Constants.TERMINAL) {
            messages.push(["boost", { name: player.name, direction: speed > 0 ? "right" : "left" }]);
        }
        return Math.max(-Constants.SLIDESPEED, Math.min(speed, Constants.SLIDESPEED));
    }

    // ---------- body lifecycle -----------

    private bodyCenterForPlayer(player: Player) {
        return {
            x: player.x + player.width / 2,
            y: player.y - player.height / 2,
        };
    }

    private ensureBody(key: string, player: Player): Matter.Body {
        const existing = this.playerBodies.get(key);
        const desiredW = player.width;
        const desiredH = player.height;
        if (existing) {
            const existingW = (existing as any).hitboxW as number;
            const existingH = (existing as any).hitboxH as number;
            if (existingW === desiredW && existingH === desiredH) {
                return existing;
            }
            // Size changed; rebuild the body.
            this.removeBody(key);
        }
        const center = this.bodyCenterForPlayer(player);
        const body = Matter.Bodies.rectangle(center.x, center.y, desiredW, desiredH, {
            inertia: Infinity,
            inverseInertia: 0,
            friction: 0,
            frictionStatic: 0,
            frictionAir: 0,
            restitution: 0,
            collisionFilter: {
                category: CATEGORY_PLAYER,
                mask: CATEGORY_PLATFORM,
            },
        });
        (body as any).hitboxW = desiredW;
        (body as any).hitboxH = desiredH;
        Matter.World.add(this.world, body);
        this.playerBodies.set(key, body);
        this.playerKeys.set(body, key);
        return body;
    }

    private removeBody(key: string) {
        const body = this.playerBodies.get(key);
        if (!body) return;
        Matter.World.remove(this.world, body);
        this.playerBodies.delete(key);
        this.playerKeys.delete(body);
        this.wasOnSurface.delete(key);
        this.footing.delete(key);
        this.ramp.delete(key);
        this.slid.delete(key);
        this.pounding.delete(key);
    }

    // ---------- platforms -----------

    private syncLevel(level: Level) {
        if (this.levelRef === level) return;
        // Tear down everything and rebuild for the new level.
        this.platformBodies.forEach((body) => Matter.World.remove(this.world, body));
        this.platformBodies.clear();
        this.bodyToPlatform.clear();
        this.playerBodies.forEach((body) => Matter.World.remove(this.world, body));
        this.playerBodies.clear();
        this.playerKeys.clear();
        this.wasOnSurface.clear();
        this.footing.clear();
        this.ramp.clear();
        this.slid.clear();
        this.pounding.clear();
        this.levelRef = level;
    }

    private syncPlatformDurability(level: Level) {
        // Update gravity in case level.gravity changes mid-life.
        this.engine.gravity.y = Constants.VERTICALACCELERATION * (level.gravity || 1);
        this.slopes = [];
        level.platforms.forEach((p) => {
            if (p instanceof Slope) {
                if (p.durability > 0) this.slopes.push(p);
            } else {
                this.upsertPlatformBody(p);
            }
        });
    }

    private upsertPlatformBody(platform: Shape) {
        const collidable =
            !NON_COLLIDING_TYPES.has(platform.type) && platform.durability > 0;
        const existing = this.platformBodies.get(platform);
        if (collidable && !existing) {
            const opts: Matter.IBodyDefinition = {
                isStatic: true,
                friction: 0,
                frictionStatic: 0,
                restitution: 0,
                collisionFilter: {
                    category: CATEGORY_PLATFORM,
                    mask: CATEGORY_PLAYER,
                },
            };
            const body = Matter.Bodies.rectangle(
                platform.leftX() + platform.width / 2,
                platform.topY() + platform.height / 2,
                platform.width,
                platform.height,
                opts
            );
            this.platformBodies.set(platform, body);
            this.bodyToPlatform.set(body.id, platform);
            Matter.World.add(this.world, body);
        } else if (!collidable && existing) {
            Matter.World.remove(this.world, existing);
            this.platformBodies.delete(platform);
            this.bodyToPlatform.delete(existing.id);
        }
    }

    // ---------- contact resolution -----------

    private collectActiveContacts(): {
        pair: Matter.Pair;
        key: string;
        platform: Shape;
        body: Matter.Body;
        platformBody: Matter.Body;
    }[] {
        const out: {
            pair: Matter.Pair;
            key: string;
            platform: Shape;
            body: Matter.Body;
            platformBody: Matter.Body;
        }[] = [];
        ((this.engine as any).pairs.list as Matter.Pair[]).forEach((pair) => {
            if (!pair.isActive) return;
            const a = pair.bodyA;
            const b = pair.bodyB;
            const aIsPlatform = this.bodyToPlatform.has(a.id);
            const bIsPlatform = this.bodyToPlatform.has(b.id);
            if (aIsPlatform === bIsPlatform) return;
            const platformBody = aIsPlatform ? a : b;
            const playerBody = aIsPlatform ? b : a;
            const platform = this.bodyToPlatform.get(platformBody.id);
            const key = this.playerKeys.get(playerBody);
            if (!platform || !key) return;
            out.push({ pair, key, platform, body: playerBody, platformBody });
        });
        return out;
    }

    // Classify the contact using Matter's narrow-phase normal.
    private classifyContact(
        pair: Matter.Pair,
        playerBody: Matter.Body,
        platformBody: Matter.Body
    ): PendingHit["hitType"] | null {
        const normal = (pair as any).collision?.normal as { x: number; y: number } | undefined;
        if (!normal) return null;
        // Orient the normal so it points FROM the platform TO the player.
        const dx = playerBody.position.x - platformBody.position.x;
        const dy = playerBody.position.y - platformBody.position.y;
        const dot = dx * normal.x + dy * normal.y;
        const nx = dot >= 0 ? normal.x : -normal.x;
        const ny = dot >= 0 ? normal.y : -normal.y;
        if (ny < -0.5) return "floor";
        if (ny > 0.5) return "ceiling";
        return nx > 0 ? "leftWall" : "rightWall";
    }

    private handleHit(
        player: Player,
        body: Matter.Body,
        platform: Shape,
        hitType: PendingHit["hitType"],
        speed: number,
        pre: { x: number; y: number; xVel: number; yVel: number; speed: number } | undefined,
        isNewContact: boolean,
        gameMode: GameMode,
        messages: any[],
        onSurfaceNow: Map<string, boolean>,
        landingPlatforms: Map<string, Shape>
    ) {
        const key = player.clientId || player.sessionId || player.name;
        const halfW = player.width / 2;
        const halfH = player.height / 2;
        // Axis-aligned rectangles trigger the custom snap-and-flip used to match
        // the original physics' frame timing on wall hits.
        const customWallBounce = platform instanceof Square;
        switch (hitType) {
            case "leftWall": {
                if (customWallBounce) {
                    const sq = platform as Square;
                    if (isNewContact) {
                        const preXVel = pre ? pre.xVel : body.velocity.x;
                        const newXVel = -preXVel * Constants.WALLDAMPING;
                        Matter.Body.setPosition(body, {
                            x: sq.rightX() + halfW + newXVel,
                            y: body.position.y,
                        });
                        Matter.Body.setVelocity(body, {
                            x: newXVel,
                            y: body.velocity.y,
                        });
                        messages.push([
                            "hitWall",
                            {
                                hitType: "leftWall",
                                location: {
                                    x: body.position.x - halfW,
                                    y: body.position.y + halfH,
                                },
                                speed,
                                size: { width: player.width, height: player.height },
                            },
                        ]);
                    } else {
                        Matter.Body.setPosition(body, {
                            x: sq.rightX() + halfW,
                            y: body.position.y,
                        });
                    }
                } else if (isNewContact) {
                    messages.push([
                        "hitWall",
                        {
                            hitType: "leftWall",
                            location: {
                                x: body.position.x - halfW,
                                y: body.position.y + halfH,
                            },
                            speed,
                            size: { width: player.width, height: player.height },
                        },
                    ]);
                }
                break;
            }
            case "rightWall": {
                if (customWallBounce) {
                    const sq = platform as Square;
                    if (isNewContact) {
                        const preXVel = pre ? pre.xVel : body.velocity.x;
                        const newXVel = -preXVel * Constants.WALLDAMPING;
                        Matter.Body.setPosition(body, {
                            x: sq.leftX() - halfW + newXVel,
                            y: body.position.y,
                        });
                        Matter.Body.setVelocity(body, {
                            x: newXVel,
                            y: body.velocity.y,
                        });
                        messages.push([
                            "hitWall",
                            {
                                hitType: "rightWall",
                                location: {
                                    x: body.position.x - halfW,
                                    y: body.position.y + halfH,
                                },
                                speed,
                                size: { width: player.width, height: player.height },
                            },
                        ]);
                    } else {
                        Matter.Body.setPosition(body, {
                            x: sq.leftX() - halfW,
                            y: body.position.y,
                        });
                    }
                } else if (isNewContact) {
                    messages.push([
                        "hitWall",
                        {
                            hitType: "rightWall",
                            location: {
                                x: body.position.x - halfW,
                                y: body.position.y + halfH,
                            },
                            speed,
                            size: { width: player.width, height: player.height },
                        },
                    ]);
                }
                break;
            }
            case "ceiling": {
                Matter.Body.setVelocity(body, { x: body.velocity.x, y: 0 });
                if (isNewContact) {
                    messages.push([
                        "hitWall",
                        {
                            hitType: "ceiling",
                            location: {
                                x: body.position.x - halfW,
                                y: body.position.y + halfH,
                            },
                            speed,
                            size: { width: player.width, height: player.height },
                        },
                    ]);
                }
                break;
            }
            case "floor": {
                // Matter's solver already snapped position and resolved velocity
                // (vy=0, as restitution=0). We only set onSurface and
                // fire the gameMode hook, with player.yVelocity temporarily set
                // to the pre-impact speed so Spleef's hard-landing branch works.
                const preYVel = pre ? pre.yVel : body.velocity.y;
                // Fast landings take the solver a few frames to push back out.
                const depth = body.position.y + halfH - platform.topY();
                if (depth > TOUCHING && pre && pre.y + halfH <= platform.topY() + TOUCHING) {
                    Matter.Body.setPosition(body, {
                        x: body.position.x,
                        y: platform.topY() - halfH,
                    });
                }
                onSurfaceNow.set(key, true);
                if (!landingPlatforms.has(key)) landingPlatforms.set(key, platform);
                player.yVelocity = preYVel;
                gameMode.onLanding(platform, player);
                const previously = !!this.wasOnSurface.get(key);
                if (!previously) {
                    messages.push([
                        "hitWall",
                        {
                            hitType: "floor",
                            location: {
                                x: body.position.x - halfW,
                                y: body.position.y + halfH,
                            },
                            speed,
                            size: { width: player.width, height: player.height },
                        },
                    ]);
                }
                break;
            }
        }
    }

    // ---------- slopes -----------

    // Matter treats every slope as a separate polygon: runners trip over the
    // joints between segments, and fast landings end up inside the hill. So feet
    // are placed on the surface here instead, comparing where the player was
    // before the step (pre) with where Matter has moved them to.
    //
    // Slopes hold players up from above and stop them at the tall end. From
    // underneath they can be jumped through.
    private resolveSlopes(
        player: Player,
        key: string,
        body: Matter.Body,
        pre: { x: number; y: number; xVel: number; yVel: number; speed: number },
        rising: boolean,
        gameMode: GameMode,
        messages: any[],
        onSurfaceNow: Map<string, boolean>
    ) {
        const halfW = player.width / 2;
        const halfH = player.height / 2;
        const lastFooting = this.footing.get(key);
        const ramp = this.ramp.get(key);
        this.footing.delete(key);
        this.ramp.delete(key);
        if (!this.slopes.length) return;

        const before = pre.y + halfH;
        const travelled = Math.abs(body.position.x - pre.x);
        let ground = Infinity;
        let footing: Slope | null = null;
        this.slopes.forEach((slope) => {
            const x = body.position.x;
            if (!isOver(slope, x, halfW)) return;
            if (isOver(slope, pre.x, halfW)) {
                if (before > surfaceUnder(slope, pre.x, halfW) + TOUCHING) return;
            } else {
                const fromLeft = pre.x < x;
                // Moving fast up a hillside or over its peak, the feet are still a
                // little below where the next segment starts.
                const allowance = travelled * STEEPEST + TOUCHING;
                if (fromLeft === (slope.direction === "up-right")) {
                    if (before > slopeBottom(slope) + allowance) return;
                } else if (before > slopeTop(slope) + allowance) {
                    if (before - player.height < slopeBottom(slope))
                        this.hitTallEnd(player, body, slope, fromLeft, pre.speed, messages);
                    return;
                }
            }
            const surface = surfaceUnder(slope, x, halfW);
            if (surface < ground) {
                ground = surface;
                footing = slope;
            }
        });

        // Running off a slope onto flat ground.
        if (lastFooting !== undefined && !rising) {
            this.platformBodies.forEach((_, platform) => {
                if (platform.type === "border" || !isOver(platform, body.position.x, halfW)) return;
                if (platform.y < before - TOUCHING - travelled * STEEPEST || platform.y >= ground) return;
                ground = platform.y;
                footing = null;
            });
        }

        const feet = body.position.y + halfH;
        const wasGrounded = !!this.wasOnSurface.get(key) && !rising;
        // Bouncing off a wall covers little ground at full speed, so go by either.
        const reach = wasGrounded
            ? Math.max(travelled, Math.abs(pre.xVel)) * STEEPEST + Math.max(0, -pre.yVel) + TOUCHING
            : 0;
        if (ground === Infinity || feet + reach < ground) {
            // Ran off the top of a ramp: fly on in the same direction.
            if (wasGrounded && ramp !== undefined && !onSurfaceNow.get(key)) {
                const climb = (-body.velocity.x * ramp) / Math.hypot(1, ramp);
                if (climb > 0)
                    Matter.Body.setVelocity(body, {
                        x: body.velocity.x,
                        y: -Math.min(climb, Constants.LAUNCHSPEED),
                    });
            }
            if (lastFooting !== undefined) this.restoreSpeed(player, body, lastFooting);
            return;
        }

        const slope = footing as Slope | null;
        Matter.Body.setPosition(body, { x: body.position.x, y: ground - halfH });
        if (lastFooting !== undefined) this.restoreSpeed(player, body, lastFooting);
        Matter.Body.setVelocity(body, { x: body.velocity.x, y: 0 });
        if (slope) {
            // On the peak itself the ground is level.
            const upRight = slope.direction === "up-right";
            const corner = body.position.x + (upRight ? halfW : -halfW);
            const onPeak = upRight ? corner > slope.x + slope.width : corner < slope.x;
            this.footing.set(key, onPeak ? 0 : gradient(slope));
            this.ramp.set(key, gradient(slope));
            // Coming down on a hillside turns the speed of the fall into speed
            // along it.
            const diving = player.down || this.pounding.has(key);
            if (diving && !onPeak && !this.wasOnSurface.get(key)) {
                const along = (pre.xVel + pre.yVel * gradient(slope)) / Math.hypot(1, gradient(slope));
                Matter.Body.setVelocity(body, {
                    x: this.slideSpeed(player, pre.xVel, along, messages),
                    y: 0,
                });
            }
        }
        if (onSurfaceNow.get(key)) return;
        onSurfaceNow.set(key, true);
        if (!slope) return;
        player.yVelocity = pre.yVel;
        gameMode.onLanding(slope, player);
        if (!this.wasOnSurface.get(key)) {
            messages.push([
                "hitWall",
                {
                    hitType: "floor",
                    location: { x: body.position.x - halfW, y: ground },
                    speed: pre.speed,
                    size: { width: player.width, height: player.height },
                },
            ]);
        }
    }

    // Undo the shortening of x movement on a slope, unless something was hit.
    private restoreSpeed(player: Player, body: Matter.Body, slope: number) {
        if (player.ducked) return;
        const shortened = player.xVelocity / Math.hypot(1, slope);
        if (Math.abs(body.velocity.x - shortened) > 0.01) return;
        Matter.Body.setVelocity(body, { x: player.xVelocity, y: body.velocity.y });
    }

    private hitTallEnd(
        player: Player,
        body: Matter.Body,
        slope: Slope,
        fromLeft: boolean,
        speed: number,
        messages: any[]
    ) {
        const halfW = player.width / 2;
        Matter.Body.setPosition(body, {
            x: fromLeft ? slope.x - halfW : slope.x + slope.width + halfW,
            y: body.position.y,
        });
        Matter.Body.setVelocity(body, {
            x: -body.velocity.x * Constants.WALLDAMPING,
            y: body.velocity.y,
        });
        messages.push([
            "hitWall",
            {
                hitType: fromLeft ? "rightWall" : "leftWall",
                location: { x: body.position.x - halfW, y: body.position.y + player.height / 2 },
                speed,
                size: { width: player.width, height: player.height },
            },
        ]);
    }

    // ---------- football -----------

    // It goes after everyone has moved, and meets them wherever they were along the way.
    private rollBall(
        ball: Ball,
        players: Player[],
        preStep: Map<string, { x: number; y: number }>,
        level: Level,
        gameMode: GameMode,
        messages: any[]
    ) {
        const round = ball.rolling;
        const near = PlayerTypes.livingPlayers(players).filter((p) => !p.type && !p.attachedToPlayer && p.health > 0);
        const kickers = near.map((p): Kicker => {
            const pre = preStep.get(p.clientId || p.sessionId || p.name);
            return {
                who: p.clientId || p.sessionId || p.name,
                fromX: pre ? pre.x - p.width / 2 : p.x,
                fromY: pre ? pre.y + p.height / 2 : p.y,
                x: p.x,
                y: p.y,
                vx: p.xVelocity,
                vy: p.yVelocity,
                width: p.width,
                height: p.height * (p.ducked ? Constants.DUCKEDHEIGHT : 1),
                grounded: p.onSurface,
                met: 0,
                at: null,
                onTop: false,
            };
        });
        const solid = level.platforms.filter((s) => !NON_COLLIDING_TYPES.has(s.type) && s.durability > 0);
        const landing = roll(round, solid, this.engine.gravity.y, level.grip, kickers);
        ball.follow(round);
        ball.onSurface = !!landing && landing.ny < -0.5;
        if (landing && landing.speed > THUD) {
            const { nx, ny } = landing;
            messages.push([
                "hitWall",
                {
                    hitType: ny < -0.5 ? "floor" : ny > 0.5 ? "ceiling" : nx > 0 ? "leftWall" : "rightWall",
                    location: { x: ball.x, y: ball.y },
                    speed: landing.speed,
                    size: { width: ball.width, height: ball.height },
                },
            ]);
        }
        kickers.forEach((k, i) => {
            const player = near[i];
            player.x = k.x;
            player.y = k.y;
            player.xVelocity = k.vx;
            if (k.vy < Math.min(0, player.yVelocity)) player.ledge = 0;
            player.yVelocity = k.vy;
            // Standing on the ball is as good as standing on the ground.
            if (k.onTop) player.onSurface = true;
            if (k.met <= THUD) return;
            messages.push(["collision", { type: "football", location: k.at, speed: k.met }]);
            gameMode.onCollision(player, ball, players);
        });
    }

    // ---------- player-vs-player (preserved logic) -----------

    private calculatePlayerCollisions(
        players: Player[],
        gameMode: GameMode,
        messages: any[]
    ) {
        const collisions: Player[][] = [];
        // The football has already met everyone, see rollBall().
        PlayerTypes.vulnerablePlayers(players).filter((p) => p.type !== "ball").forEach((player) => {
            PlayerTypes.movingPlayers(players)
                .filter((c) => c != player && c.type !== "ball" && c.invincibility == 0)
                .forEach((otherPlayer) => {
                    if (
                        player.isCollision(otherPlayer) &&
                        (!gameMode.crouchProtects || this.isDamaged(player, otherPlayer))
                    ) {
                        const clientSpeed = player.speed();
                        const otherClientSpeed = otherPlayer.speed();
                        const speedDifference = Math.abs(clientSpeed - otherClientSpeed);

                        if (clientSpeed < otherClientSpeed) {
                            if (
                                gameMode.damageEnabled &&
                                player.type !== "flag" &&
                                otherPlayer.type !== "flag"
                            ) {
                                player.health = Math.max(
                                    player.health -
                                        (gameMode.playerDamage
                                            ? gameMode.playerDamage
                                            : otherClientSpeed),
                                    0
                                );
                            }
                            if (player.health == 0) {
                                player.death();
                                messages.push([
                                    "event",
                                    {
                                        type: "death",
                                        timestamp: Utils.millis(),
                                        causeOfDeath: "murder",
                                        method:
                                            Constants.DEATHMETHODS[
                                                Math.floor(
                                                    Math.random() *
                                                        Constants.DEATHMETHODS.length
                                                )
                                            ],
                                        killed: {
                                            name: player.name,
                                            colour: player.colour,
                                        },
                                        location: { x: player.x, y: player.y },
                                        killer: {
                                            name: otherPlayer.name,
                                            colour: otherPlayer.colour,
                                        },
                                    },
                                ]);
                            }
                            player.invincibility = 100;
                        } else if (speedDifference == 0) {
                            if (gameMode.damageEnabled)
                                player.health = Math.max(
                                    player.health -
                                        (gameMode.playerDamage ? 0 : 0.5 * otherClientSpeed),
                                    0
                                );
                        }

                        if (Math.abs(player.xVelocity) < Math.abs(otherPlayer.xVelocity)) {
                            player.newXVelocity =
                                otherPlayer.xVelocity +
                                Constants.SHUNTSPEED * Math.sign(otherPlayer.xVelocity);
                        } else if (
                            Math.abs(player.xVelocity) == Math.abs(otherPlayer.xVelocity)
                        ) {
                            const flip =
                                Math.sign(player.xVelocity) * Math.sign(otherPlayer.xVelocity);
                            player.newXVelocity = flip * player.xVelocity;
                        }

                        if (player.ducked) {
                            player.newYVelocity = -Math.min(
                                otherPlayer.yVelocity,
                                Constants.JUMPSPEED
                            );
                            player.boostCooldown = Math.min(100, player.boostCooldown + 80);
                            otherPlayer.newYVelocity = 0;
                        } else if (
                            Math.abs(player.yVelocity) < Math.abs(otherPlayer.yVelocity)
                        ) {
                            otherPlayer.newYVelocity = -Math.min(
                                otherPlayer.yVelocity,
                                Constants.JUMPSPEED
                            );
                            player.newYVelocity =
                                otherPlayer.yVelocity +
                                Constants.SHUNTSPEED * Math.sign(otherPlayer.yVelocity);
                        } else if (
                            Math.abs(player.yVelocity) == Math.abs(otherPlayer.yVelocity)
                        ) {
                            const flip =
                                Math.sign(player.yVelocity) * Math.sign(otherPlayer.yVelocity);
                            player.newYVelocity = flip * player.yVelocity;
                        }

                        if (players.indexOf(player) < players.indexOf(otherPlayer)) {
                            collisions.push([player, otherPlayer]);
                        }
                    }
                });
        });
        collisions.forEach((c) => {
            messages.push([
                "collision",
                {
                    type: this.getCollisionType(c),
                    location: this.getCollisionLocation(c),
                    speed: Math.max(c[0].speed(), c[1].speed()),
                },
            ]);
            gameMode.onCollision(c[0], c[1], players);
        });
        PlayerTypes.livingPlayers(players).forEach((player) => {
            if (player.newXVelocity) {
                player.xVelocity = player.newXVelocity;
                player.newXVelocity = null;
                const body = this.playerBodies.get(player.clientId || player.sessionId || player.name);
                if (body)
                    Matter.Body.setVelocity(body, {
                        x: player.xVelocity,
                        y: body.velocity.y,
                    });
            }
            if (player.newYVelocity) {
                player.yVelocity = player.newYVelocity;
                if (player.yVelocity < 0) player.ledge = 0;
                player.newYVelocity = null;
                const body = this.playerBodies.get(player.clientId || player.sessionId || player.name);
                if (body)
                    Matter.Body.setVelocity(body, {
                        x: body.velocity.x,
                        y: player.yVelocity,
                    });
            }
        });
    }

    private isDamaged(p1: Player, p2: Player) {
        return !p1.ducked || p2.yVelocity > 0;
    }

    private getCollisionType(collision: Player[]) {
        let type = "player";
        collision.forEach((p) => {
            if (p.orb || p.it || p.type == "flag") type = "box";
        });
        return type;
    }

    private getCollisionLocation(collision: Player[]) {
        return {
            x: (collision[0].x + collision[1].x + Constants.PLAYERWIDTH) / 2,
            y: (collision[0].y + collision[1].y - Constants.PLAYERHEIGHT) / 2,
        };
    }
}

export default Physics;
