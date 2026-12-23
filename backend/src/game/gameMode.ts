import FighterAi from '../players/ai/fighterAi';
import Routes from '../players/ai/routes';
import Player from '../players/player';
import Levels from '../level/levels';
import Level from '../level/level';
import Constants from '../constants';
import Utils from '../utils';
import { Room } from "colyseus";
import { HitboxRoomState } from "../rooms/schema/HitboxRoomState";
import { GameRoom } from "../rooms/gameRoom";
import EndStatus from '../ranking/endStatus';
import Square from '../level/square';
import Shape from '../level/shape';

const state = {
    STARTED: "started",
    STARTING: "starting"
};

class GameMode {
    damageEnabled: boolean;
    playerDamage: number;
    possibleLevels: (() => Level)[];
    state: string;
    title: string;
    subtitle: string;
    roomRef: Room<HitboxRoomState>;
    teamBased: boolean;
    crouchProtects: boolean = true;

    constructor(roomRef: Room<HitboxRoomState>) {
        this.state = state.STARTING;
        this.possibleLevels = this.mode.levels(roomRef?.state?.players.size);
        this.roomRef = roomRef;
    }

    // Every map this mode can be played on with so many players.
    static levels(players: number = 0): (() => Level)[] {
        return [
            Levels.Space, Levels.Asteroids, Levels.Complex, Levels.Towers, Levels.Island, Levels.Maze, Levels.Hills,
            Levels.Halfpipe, Levels.Pyramid, Levels.Canyon, Levels.Ramps, Levels.Summit, Levels.SkatePark, Levels.SkyIslands,
            Levels.Volcano, Levels.SkiSlope, Levels.Icebergs, Levels.Rollercoaster, Levels.Colosseum, Levels.Spire
        ];
    }

    private get mode(){
        return this.constructor as typeof GameMode;
    }

    getLevel(){
        var matchingLevels = this.mode.levels().filter(l => l.name.toLowerCase() == this.roomRef.state?.map?.toLowerCase());
        matchingLevels = matchingLevels.length > 0 ? matchingLevels : this.possibleLevels;
        return (this.roomRef as GameRoom).game.recentMaps.pick(matchingLevels)();
    }

    // Computer players know how to play each mode.
    makeAi(colour: string, name: string): Player {
        return new FighterAi(colour, name);
    }

    setModeSpecificPlayers() {
        Routes.learn(this.roomRef.state.level);
        this.roomRef.state.players.forEach((player, clientId) => {
            if(player.ai && !player.type){
                var newAI = this.makeAi(player.colour, player.name);
                newAI.score = player.score;
                newAI.clientId = player.clientId;
                this.roomRef.state.players.set(clientId, newAI);
            }
        });
    }

    addAiPlayer(){
        var newAI = this.makeAi(Utils.randomColor(), Utils.generateName());
        newAI.clientId = Utils.uuidv4();
        this.roomRef.state.players.set(newAI.clientId, newAI);
        this.onPlayerJoin();
        newAI.respawn(Array.from(this.roomRef.state.players.values()), this.roomRef.state.level, this.teamBased);
    }

    allocateTeams(){
        var team1Count = 0;
        var team2Count = 0;
        this.roomRef.state.players.forEach(p => {
            var teamToChoose = team1Count < team2Count ? Constants.TEAM1 : Constants.TEAM2;
            if(!p.team && !p.type) {
                p.team = teamToChoose;
            } 
            if (!p.type){
                team1Count += (p.team == Constants.TEAM1 ? 1 : 0);
                team2Count += (p.team == Constants.TEAM2 ? 1 : 0);
            }
        });
    }

    onGameStart(){
        this.roomRef.broadcast('newGame', Array.from(this.roomRef.state.players.values()));
    }

    endCondition(): EndStatus {
        return new EndStatus(false);
    }

    onCollision(player1: Player, player2: Player, players: Player[] = []){

    }

    onPlayerDeath(player: Player, players: Player[] = [], level: Level = null){

    }

    onPlayerJoin(){

    }

    onTick(){
        
    }

    onLanding(platform: Shape, player: Player) {

    }
}

export default GameMode;