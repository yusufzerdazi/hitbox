import FootballAi from '../players/ai/footballAi';
import GameMode from './gameMode';
import Levels from '../level/levels';
import Ball from '../players/ball';
import Constants from '../constants';
import { HitboxRoomState } from '../rooms/schema/HitboxRoomState';
import { Room } from 'colyseus';
import Player from '../players/player';
import Square from '../level/square';
import EndStatus from '../ranking/endStatus';

class Football extends GameMode {
    finished: boolean;
    scores: any;

    constructor(roomRef: Room<HitboxRoomState>){
        super(roomRef);
        this.damageEnabled = true;
        this.roomRef.state.level = this.getLevel();
        
        this.finished = false;
        this.title = "Football";
        this.subtitle = "First team to 3 goals!";
        this.teamBased = true;
        
        this.allocateTeams();
        this.setModeSpecificPlayers();

        this.scores = {
            team1: 0,
            team2: 0
        }
    }

    makeAi(colour: string, name: string){
        return new FootballAi(colour, name);
    }

    static levels(){
        return [
            Levels.LongIsland, Levels.Stadium, Levels.Bowl, Levels.TwinPeaks, Levels.FrozenLake, Levels.Caldera, Levels.Moonball, Levels.Valley
        ];
    }

    setModeSpecificPlayers() {
        super.setModeSpecificPlayers();
        var ball = new Ball(0, 0);
        ball.kickOff(this.roomRef.state.level);
        this.roomRef.state.players.set(ball.clientId, ball);
    }
    
    endCondition(){
        var players = Array.from(this.roomRef.state.players.values());
        var winningTeam = this.scores.team1 == 3 ? Constants.TEAM1 : this.scores.team2 === 3 ? Constants.TEAM2 : null
        if(!winningTeam){
            return new EndStatus(false);
        }
        this.finished = true;
        var winningPlayers = players.filter(c => c.team == winningTeam && c.type == null);
        var losingPlayers = players.filter(c => c.team != winningTeam && c.type == null);
        return new EndStatus(true, null, winningPlayers, losingPlayers, winningTeam);
    }

    onGameStart(){
        this.allocateTeams();
        this.roomRef.broadcast("event", {
            type: "goal",
            scores: this.scores
        });
    }

    onPlayerJoin(){
        this.allocateTeams();
    }

    onPlayerDeath(player: Player){
        var players = Array.from(this.roomRef.state.players.values());
        if(player.type == "ball"){
            player.respawn(players, this.roomRef.state.level, this.teamBased);
            return;
        }
        setTimeout(() => {
            if(!this.finished){
                player.respawn(players, this.roomRef.state.level, this.teamBased);
            }
        }, 1000);
    }

    onTick(){
        var players = Array.from(this.roomRef.state.players.values());
        players.filter(client => client.type === "ball").forEach(player => {
            this.roomRef.state.level.platforms.filter(x => x.type == "goal").forEach((goal: Square) => {
                if(player.x >= goal.leftX() && player.x + player.width <= goal.rightX() &&
                    player.y - player.height >= goal.topY() && player.y <= goal.bottomY()){
                        var scorerColour = goal.colour === Constants.TEAM1 ? "team2" : "team1";
                        this.scores[scorerColour] += 1;
                        this.roomRef.broadcast("event", {
                            type: "goal",
                            colour: goal.colour,
                            scores: this.scores
                        });
                        player.respawn(players, this.roomRef.state.level);
                   }
            });
        });
    }
}

export default Football;