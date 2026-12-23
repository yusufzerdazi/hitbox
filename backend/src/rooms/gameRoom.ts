import { Room, Client, generateId, Delayed } from '@colyseus/core';
import Constants from "../constants";
import Player from '../players/player';
import Utils from '../utils';
import { HitboxRoomState } from "./schema/HitboxRoomState";
import { matchMaker } from "colyseus";
import Game from '../game';
import Cycle from '../game/cycle';
import https from 'https';

import { PlayFabServer } from 'playfab-sdk';


const subscriptionId = '4b89f88e-13f2-4990-bf5f-3ab2e4d5301f';
const resourceGroupName = 'hitbox';
const appServiceName = 'hitbox';

PlayFabServer.settings.titleId = '5B7C3';
PlayFabServer.settings.developerSecretKey = process.env.PLAYFAB_KEY;


export class GameRoom extends Room<HitboxRoomState> {
    game: Game;
    delayedInterval!: Delayed;

    async onCreate(options: any) {
        
        // start the clock ticking
        this.clock.start();

        // Set an interval and store a reference to it
        // so that we may clear it later
        this.delayedInterval = this.clock.setInterval(() => {
            // Track current connected players count
            const playerCount = matchMaker.stats.local.ccu || 0;
        }, 10000);
        
        this.maxClients = 100;

        this.setState(new HitboxRoomState());

        this.setPatchRate(1000 / 60);

        this.state.map = options.map;
        this.game = new Game();
        if(options.gameMode){
            this.game.gameModes.forEach(g => {
                if(g.name.toLowerCase() == options.gameMode.toLowerCase()){
                    this.game.gameModes = [g];
                }
            });
        }
        // ?cycle plays through every mode and map; ?cycle=12 starts from the 12th.
        if(options.cycle != null && !['false', '0'].includes(options.cycle)){
            const first = parseInt(options.cycle, 10);
            this.game.cycle = new Cycle(this.game.gameModes, options.map, first > 0 ? first : 1);
        }
        // Initialize the game mode before managing AI players
        this.game.initializeGameMode(this);
        
        this.onMessage('right', (client, request) => {
            if(this.state.players.get(client.sessionId))
                this.state.players.get(client.sessionId).right = request;
        });

        this.onMessage('left', (client, request) => {
            if(this.state.players.get(client.sessionId))
                this.state.players.get(client.sessionId).left = request;
        });

        this.onMessage('space', (client, request) => {
            const player = this.state.players.get(client.sessionId);
            if(!player) return;
            // The release can arrive before the next tick does, and mustn't undo the press.
            if(request && !player.space) player.tapped = Constants.TAPLASTS;
            player.space = request;
        });

        this.onMessage('down', (client, request) => {
            if(this.state.players.get(client.sessionId))
                this.state.players.get(client.sessionId).down = request;
        });

        this.onMessage('boostLeft', (client, request) => {
            if(this.state.players.get(client.sessionId))
                this.state.players.get(client.sessionId).boostLeft = request;
        });

        this.onMessage('boostRight', (client, request) => {
            if(this.state.players.get(client.sessionId))
                this.state.players.get(client.sessionId).boostRight = request;
        });

        this.onMessage('play', async (client, request) => {
            this.onPlay(client, request);
            this.manageAiPlayers();
        });

        this.onMessage('addAi', () => {
            this.game.gameMode.addAiPlayer();
        });

        this.onMessage('removeAi', () => {
            this.removeAiPlayer();
        });

        this.onMessage('quit', (client) => {
            this.onQuit(client);
        });

        this.onMessage('nameChange', (client, name) => {
            if(this.state.players.get(client.sessionId))
                this.state.players.get(client.sessionId).name = name;
        });

        this.onMessage('changeAvatar', (client, avatar) => {
            this.broadcast('changeAvatar', avatar);
        });

        this.setSimulationInterval(async dt => {
            this.state.serverTime += dt;
            await this.game.gameLoop(this);
        });

        // Initialize with AI players if no humans are present
        this.manageAiPlayers();

    }

    async onLeave(client: Client, consented: boolean) {
        this.state.players.delete(client.sessionId);
        // Update player count immediately when a player leaves
        const playerCount = matchMaker.stats.local.ccu || 0;
        // Manage AI players after a human player leaves
        this.manageAiPlayers();
    }

    removeAiPlayer(){
        var deleted = false;
        this.state.players.forEach(p => {
            if(p.ai && !p.type && !deleted){
                this.state.players.delete(p.clientId);
                deleted = true;
            }
        });
    }

    manageAiPlayers() {
        // Safety check: ensure game mode is initialized
        if (!this.game || !this.game.gameMode) {
            console.log('Game mode not initialized yet, skipping AI management');
            return;
        }

        const humanCount = Array.from(this.state.players.values()).filter(p => !p.ai).length;
        
        let targetAiCount = 0;
        
        if (humanCount === 0) {
            targetAiCount = 4; // 4 AIs vs each other
        } else if (humanCount === 1) {
            targetAiCount = 3; // 3 AIs with 1 human
        } else {
            targetAiCount = 0; // No AIs when >=2 humans
        }
        
        // Get current AI count
        let currentAiCount = Array.from(this.state.players.values()).filter(p => p.ai && !p.type).length;
        
        console.log(`Managing AI players: ${humanCount} humans, ${currentAiCount} AIs, target: ${targetAiCount}`);
        
        // Remove excess AI players
        while (currentAiCount > targetAiCount) {
            this.removeAiPlayer();
            currentAiCount--;
        }
        
        // Add missing AI players
        while (currentAiCount < targetAiCount) {
            this.game.gameMode.addAiPlayer();
            currentAiCount++;
        }
    }

    onPlay(client: Client, options: any){
        let newPlayer = new Player(Utils.randomColor(),
                options.user.name, null, null, false,
                options.user.id,
                options.rank).assign({
            clientId: client.id,
            sessionId: client.sessionId,
        });
        this.state.players.set(client.sessionId, newPlayer);
        this.game.gameMode.onPlayerJoin();
        newPlayer.respawn(Array.from(this.state.players.values()), this.state.level, this.game.gameMode.teamBased);
        https.get('https://maker.ifttt.com/trigger/hitbox_player_joined/json/with/key/' + process.env.IFTTT_KEY);
    }

    onQuit(client: Client){
        this.state.players.delete(client.sessionId);
        // Manage AI players after a human player quits
        this.manageAiPlayers();
    }
}
