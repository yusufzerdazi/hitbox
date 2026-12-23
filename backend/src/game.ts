import { MapSchema } from "@colyseus/schema";

import Player from './players/player';
import BattleRoyale from './game/battleRoyale';
import Tag from './game/tag';
import DeathWall from './game/deathWall';
import CollectTheBoxes from './game/collectTheBoxes';
import Football from './game/football';
import CaptureTheFlag from './game/captureTheFlag';
import Physics from './physics/physics';
import PlayerTypes from './players/playerTypes';
import GameMode from './game/gameMode';
import Level from './level/level';
import { Room } from 'colyseus';
import { HitboxRoomState } from './rooms/schema/HitboxRoomState';
import Ranking from './ranking/ranking';
import EndStatus from "./ranking/endStatus";
import Spleef from "./game/spleef";
import TimeBomb from "./game/timeBomb";
import KingOfTheHill from "./game/kingOfTheHill";
import RisingTide from "./game/risingTide";
import Race from "./game/race";
import Cycle from "./game/cycle";
import Recent from "./game/recent";

const state = {
    STARTED: "started",
    STARTING: "starting"
};

// Longest a round lasts while cycling through them all. Some never end by themselves
// when nobody scores.
const CYCLE_ROUND = 2 * 60 * 1000;

class Game {
    state: string;
    physics: Physics;
    gameMode: GameMode;
    ranking: Ranking;
    gameModes: (typeof GameMode)[];
    training: boolean;
    cycle: Cycle;
    recentModes: Recent;
    recentMaps: Recent;         // whatever mode they were played in
    map: string;
    ending: any;

    constructor(){
        this.physics = new Physics();
        this.ranking = new Ranking();
        this.recentModes = new Recent();
        this.recentMaps = new Recent();
        this.gameModes = [
            CaptureTheFlag, CollectTheBoxes, DeathWall, BattleRoyale, Tag, TimeBomb, Football, KingOfTheHill, Spleef, RisingTide, Race
        ];
    }

    nextGameMode(roomRef: Room<HitboxRoomState>){
        if(this.cycle){
            var round = this.cycle.next();
            roomRef.state.map = round.map;
            this.map = round.map;
            return new round.mode(roomRef);
        }
        // The mode then picks its map the same way.
        return new (this.recentModes.pick(this.gameModes))(roomRef);
    }
    
    reset(players: MapSchema<Player>) {
        players.forEach((player)=> {
            if(player.type){
                players.delete(player.clientId);
            }
        });
    }

    respawn(players: MapSchema<Player>, level: Level, keepTeam: boolean){
        players.forEach(player => {
            if(!player.type){
                player.respawn(Array.from(players.values()), level, keepTeam);
            }
        })
    }
    
    calculateDeadPlayers(players: Player[], gameMode: GameMode, level: Level) {
        PlayerTypes.livingPlayers(players).forEach(player => {
            if(player.health == 0){
                player.alive = false;
                gameMode.onPlayerDeath(player, players, level);
            }
        });
    }

    // Where we are in the cycle, if there is one.
    roundName(){
        return this.cycle ? `${this.map} · ${this.cycle.number} of ${this.cycle.rounds.length}` : null;
    }

    private startingGameLogic(roomRef: Room<HitboxRoomState, any>) {
        var countdown = Math.max(Math.round(100 - roomRef.state.serverTime * 60 / 1000), 0);
        if (countdown == 0) {
            this.state = state.STARTED;
        } else {
            roomRef.broadcast("gameMode", {
                title: this.gameMode.title,
                subtitle: this.gameMode.subtitle,
                round: this.roundName()
            });
        }
        roomRef.broadcast("starting", countdown);
    }

    private async endGameLogic(endStatus: EndStatus, roomRef: Room<HitboxRoomState, any>) {
        this.ending = true;
        this.ranking.calculateRank(endStatus, roomRef);
        roomRef.state.serverTime = 0;
        this.reset(roomRef.state.players);
        this.gameMode = this.nextGameMode(roomRef);
        this.respawn(roomRef.state.players, roomRef.state.level, this.gameMode.teamBased);
        this.gameMode.onGameStart();
        this.state = state.STARTING;
        this.ending = false;
    }

    private runGameLogic(roomRef: Room<HitboxRoomState, any>) {
        this.gameMode.onTick();
        roomRef.state.runningPlayers = PlayerTypes.movingPlayers(Array.from(roomRef.state.players.values())).reduce((acc, cur) => {
            return acc + +(cur.type != "ball" && cur.onSurface && !cur.sliding && cur.xVelocity != 0)
        }, 0);
        var messages = this.physics.calculate(Array.from(roomRef.state.players.values()).filter(p => p.type != "breaker"), roomRef.state.level, this.gameMode);
        messages.forEach(m => roomRef.broadcast(m[0], m[1]));
        var players = Array.from(roomRef.state.players.values());
        players.filter(p => p.ai).forEach(p => p.move(players.filter(pl => pl.clientId != p.clientId), roomRef.state.serverTime, roomRef.state.level));
        this.calculateDeadPlayers(Array.from(roomRef.state.players.values()), this.gameMode, roomRef.state.level);
        var endStatus = this.gameMode.endCondition();
        if(!endStatus.end && this.cycle && roomRef.state.serverTime > CYCLE_ROUND){
            return new EndStatus(true);
        }
        return endStatus;
    }

    private initialiseGame(roomRef: Room<HitboxRoomState, any>) {
        if (!this.gameMode) {
            this.gameMode = this.nextGameMode(roomRef);
        }
    }

    public initializeGameMode(roomRef: Room<HitboxRoomState, any>) {
        if (!this.gameMode) {
            this.gameMode = this.nextGameMode(roomRef);
        }
    }

    async gameLoop(roomRef: Room<HitboxRoomState>){
        if(this.ending){
            return;
        }
        this.initialiseGame(roomRef);
        switch(this.state){
            case state.STARTED:
                var endStatus = this.runGameLogic(roomRef);
                if(endStatus.end) {
                    await this.endGameLogic(endStatus, roomRef);
                }
                break;
            default: 
                this.startingGameLogic(roomRef);
                break;
        }
    }
}

export default Game;