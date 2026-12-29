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
        
        const control = (type: string, apply: (player: Player, value: any) => void) => {
            this.onMessage(type, (client, request) => {
                const { player, value } = this.controlled(client, request);
                if(player) apply(player, value);
            });
        };

        control('right', (player, value) => { player.right = value; });

        control('left', (player, value) => { player.left = value; });

        control('space', (player, value) => {
            // The release can arrive before the next tick does, and mustn't undo the press.
            if(value && !player.space) player.tapped = Constants.TAPLASTS;
            player.space = value;
        });

        control('down', (player, value) => { player.down = value; });

        control('boostLeft', (player, value) => { player.boostLeft = value; });

        control('boostRight', (player, value) => { player.boostRight = value; });

        this.onMessage('play', async (client, request) => {
            this.onPlay(client, request);
            this.manageAiPlayers();
        });

        this.onMessage('addGuest', (client, seat) => {
            this.addGuest(client, seat);
        });

        this.onMessage('removeGuest', (client, seat) => {
            if(!GameRoom.isGuestSeat(seat)) return;
            if(this.state.players.delete(GameRoom.seatKey(client, seat))) this.manageAiPlayers();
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
            this.seatsOf(client).forEach(([player, seat]) => {
                player.name = seat ? GameRoom.guestName(name, seat) : name;
            });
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
        this.removeSeats(client);
        // Update player count immediately when a player leaves
        const playerCount = matchMaker.stats.local.ccu || 0;
        // Manage AI players after a human player leaves
        this.manageAiPlayers();
    }

    // One device can have several people playing on it. Whoever logged in is in seat 0, and
    // their guests, each with a controller, are in 1 upwards.
    static seatKey(client: Client, seat: number){
        return seat ? `${client.sessionId}:${seat}` : client.sessionId;
    }

    static isGuestSeat(seat: any){
        return Number.isInteger(seat) && seat >= 1 && seat <= Constants.MAXGUESTS;
    }

    // Names have to differ, as flags and events go by them.
    static guestName(name: string, seat: number){
        return `${name} (${seat + 1})`;
    }

    // Everyone playing on this device, with their seats.
    seatsOf(client: Client): [Player, number][] {
        const seats: [Player, number][] = [];
        for(let seat = 0; seat <= Constants.MAXGUESTS; seat++){
            const player = this.state.players.get(GameRoom.seatKey(client, seat));
            if(player) seats.push([player, seat]);
        }
        return seats;
    }

    removeSeats(client: Client){
        this.seatsOf(client).forEach(([_, seat]) => this.state.players.delete(GameRoom.seatKey(client, seat)));
    }

    // Who a control is for, and what it's set to: just the value from whoever logged in,
    // and { seat, value } from a guest.
    controlled(client: Client, request: any): { player?: Player, value: any } {
        if(!request || typeof request !== "object") return { player: this.state.players.get(client.sessionId), value: request };
        if(!GameRoom.isGuestSeat(request.seat)) return { value: null };
        return { player: this.state.players.get(GameRoom.seatKey(client, request.seat)), value: request.value };
    }

    addGuest(client: Client, seat: any){
        const host = this.state.players.get(client.sessionId);
        if(!host || !GameRoom.isGuestSeat(seat)) return;
        const key = GameRoom.seatKey(client, seat);
        if(this.state.players.get(key)) return;
        const guest = new Player(Constants.GUESTCOLOURS[seat - 1], GameRoom.guestName(host.name, seat), null, null);
        guest.clientId = guest.sessionId = key;
        guest.guest = true;
        this.addPlayer(key, guest);
        this.manageAiPlayers();
    }

    addPlayer(key: string, player: Player){
        this.state.players.set(key, player);
        this.game.gameMode.onPlayerJoin();
        player.respawn(Array.from(this.state.players.values()), this.state.level, this.game.gameMode.teamBased);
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
        this.addPlayer(client.sessionId, newPlayer);
        https.get('https://maker.ifttt.com/trigger/hitbox_player_joined/json/with/key/' + process.env.IFTTT_KEY);
    }

    onQuit(client: Client){
        this.removeSeats(client);
        // Manage AI players after a human player quits
        this.manageAiPlayers();
    }
}
