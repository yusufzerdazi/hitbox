import React from 'react';
import { connect } from "react-redux";
import { store } from '../../redux/store';
import { PlayFabClient } from 'playfab-sdk';

import GameCanvas from '../../components/gameCanvas';
import GameHUD from '../../components/hud';
import Gamepad from '../../components/gamepad';
import LoadingOverlay from '../../components/loadingOverlay';
import GameService from '../../services/game.service';
import { USERNAME_UPDATED, IS_SCALED } from '../../constants/actionTypes';

const mapStateToProps = state => {
    return {
        user: state.logIn.user
    }
};

const mapDispatchToProps = dispatch => ({
    updateName: x => dispatch({
        type: USERNAME_UPDATED,
        name: x
    }),
});

class Game extends React.Component {
    constructor(props) {
        super(props);
        this.bindFunctions();
        let search = window.location.search;
        let params = new URLSearchParams(search);
        let room = params.get('room');
        this.state = {
            editingUsername: true,
            soundEnabled: true,
            room: room,
            playing: false,
            name: null,
            ai: 0,
            avatar: null,
        };
        this.canvasRef = React.createRef();
        this.hudRef = React.createRef();
        this.gamepadRef = React.createRef();
        this.gameService = new GameService();
    }

    componentWillUnmount() {
        this.gameService.setMounted(false);
        this.gameService.quit();
        this.mounted = false;
    }

    getUsername() {
        var state = store.getState();
        if(state.logIn?.user?.name && state.logIn.user.name !== this.state.name){
            this.gameService.changeName(state.logIn.user.name);
            this.setState({name: state.logIn.user.name});
        }
        if(state.logIn?.user?.name && !this.state.playing && state.options?.playing){
            console.log('Attempting to join game with user:', state.logIn.user); // Debug
            PlayFabClient.GetPlayerStatistics({
                StatisticNames: ["rank"]
            }, (error, s) => {
                var rank = s.data?.Statistics[0]?.Value || 1000;
                console.log('Calling gameService.play with rank:', rank); // Debug
                this.gameService.play(state.logIn.user, this.state.room, rank);
                this.setState({playing: true, name: state.logIn.user.name});
            });
        } else {
            console.log('Join conditions not met:', {
                userName: state.logIn?.user?.name,
                currentlyPlaying: this.state.playing,
                shouldPlay: state.options?.playing
            }); // Debug
        }
        if(state.logIn?.user?.image && state.logIn?.user?.image !== this.avatar){
            this.setState({avatar: state.logIn?.user?.image});
            this.gameService.changeAvatar(state.logIn?.user?.image, state.logIn?.user?.name);
        }
        if(!state.options?.playing && this.state.playing){
            this.gameService.quit();
            this.dismissGuests();
            this.setState({playing: false});
        }
        if(this.state.ai !== undefined && state.options.ai > this.state.ai){
            this.gameService.addAi();
            this.setState({ai: state.options.ai});
        }
        if(this.state.ai !== undefined && state.options.ai < this.state.ai){
            this.gameService.removeAi();
            this.setState({ai: state.options.ai});
        }
    }

    componentDidMount() {
        this.mounted = true;

        store.subscribe(() => {
            this.getUsername();
        });
        
        this.gameService
            .setCanvas(this.canvasRef)
            .setHUD(this.hudRef)
            .setMounted(true)
            .onConnected(this.dismissGuests)
            .onKeyboard(this.keyPressed, this.keyboardLeaves)
            .onToggleGui(this.props.toggleGui);
        
        this.gameService.spectate(this.state.room);

        document.addEventListener("keydown", e => {
            if (this.mounted){
                if (e.keyCode === 27) {
                    this.canvasRef.current.fullScreen(false);
                }
            }
        });
    }

    componentDidUpdate() {
        // Pass game service to HUD for mobile controls once ref is available
        if (this.hudRef.current && this.gameService) {
            this.hudRef.current.setGameService(this.gameService);
        }
    }

    dismissGuests() {
        if (this.gamepadRef.current) this.gamepadRef.current.dismissGuests();
    }

    guestJoins(seat) {
        return this.state.playing && this.gameService.addGuest(seat);
    }

    guestLeaves(seat) {
        this.gameService.removeGuest(seat);
    }

    controllerHint(hint) {
        if (this.hudRef.current) this.hudRef.current.updateControllerHint(hint);
    }

    keyPressed(isSpace) {
        return this.gamepadRef.current ? this.gamepadRef.current.keyPressed(isSpace) : 0;
    }

    keyboardLeaves() {
        if (this.gamepadRef.current) this.gamepadRef.current.keyboardLeaves();
    }

    keysReleased(seat) {
        this.gameService.releaseKeys(seat);
    }

    button(seat, buttonName, down) {
        switch (buttonName) {
            case 'A':
                this.gameService.jump(down, seat);
                break;
            case 'RT':
            case 'RB':
                this.gameService.boostRight(down, seat);
                break;
            case 'LT':
            case 'LB':
                this.gameService.boostLeft(down, seat);
                break;
            case 'X':
                this.gameService.crouch(down, seat);
                break;
            default:
                break;
        }
    }

    axisChange(seat, axisName, value, previousValue) {
        switch (axisName) {
            case ('LeftStickX'):
                if (value >= 0.75) {
                    this.gameService.moveRight(true, seat);
                    this.gameService.moveLeft(false, seat);
                }
                else if (value > 0.1) {
                    this.gameService.moveRight(value, seat);
                    this.gameService.moveLeft(false, seat);
                }
                else if (value >= -0.1) {
                    this.gameService.moveRight(false, seat);
                    this.gameService.moveLeft(false, seat);
                }
                else if (value > -0.75) {
                    this.gameService.moveLeft(-value, seat);
                    this.gameService.moveRight(false, seat);
                }
                else {
                    this.gameService.moveLeft(true, seat);
                    this.gameService.moveRight(false, seat);
                }
                break;
            case ('LeftStickY'): {
                if (value > -0.75 && previousValue <= -0.75) {
                    this.gameService.crouch(false, seat);
                }
                break;
            }
            case ('RightStickY'): {
                if(Math.abs(value) > 0.2){
                    this.canvasRef.current.analogScale(value);
                } else {
                    this.canvasRef.current.analogScale(0);
                }
                break;
            }
            default:
                break;
        }
    }

    render() {
        return (
            <>
                <GameCanvas ref={this.canvasRef} />
                <GameHUD ref={this.hudRef} />
                <Gamepad
                    ref={this.gamepadRef}
                    onButton={this.button}
                    onAxis={this.axisChange}
                    onJoin={this.guestJoins}
                    onLeave={this.guestLeaves}
                    onHint={this.controllerHint}
                    onKeysReleased={this.keysReleased}
                />
            </>
        );
    }

    bindFunctions(){
        this.getUsername = this.getUsername.bind(this);
        this.button = this.button.bind(this);
        this.axisChange = this.axisChange.bind(this);
        this.dismissGuests = this.dismissGuests.bind(this);
        this.guestJoins = this.guestJoins.bind(this);
        this.guestLeaves = this.guestLeaves.bind(this);
        this.controllerHint = this.controllerHint.bind(this);
        this.keyPressed = this.keyPressed.bind(this);
        this.keyboardLeaves = this.keyboardLeaves.bind(this);
        this.keysReleased = this.keysReleased.bind(this);
    }
}

export default connect(mapStateToProps, mapDispatchToProps, null, {forwardRef : true})(Game);