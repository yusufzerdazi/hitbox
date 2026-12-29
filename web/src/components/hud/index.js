import React from 'react';
import { connect } from 'react-redux';
import { PlayFabClient } from 'playfab-sdk';
import Utils from '../../utils';
import styles from './styles.module.css';
import { LOG_IN, PLAYING, USERNAME_UPDATED, IMAGE_UPDATED, CAMERA, ADDAI, REMOVEAI } from '../../constants/actionTypes';
import { FOLLOWING, DRAG } from '../../constants/cameraTypes';
import Avatars from '../avatars';
import MobileControls from '../mobileControls/MobileControls';
import Scoreboard from '../scores';
import ControlList, { CONTROLLER, KEYBOARD, TOUCH, TOUCH_CAMERA } from './ControlList';
import EventFeed from './EventFeed';
import Leaderboard from './Leaderboard';
import Modal from './Modal';
import Num from './Num';
import SettingsMenu from './SettingsMenu';
import TitleScreen from './TitleScreen';
import Vitals, { BOOST_COST } from './Vitals';
import { JOIN, SPLIT } from '../gamepad';
import { SEAT_COLOURS, seatOf } from '../../constants/seats';
import { Countdown, ModeCard, Objective, Winner, POINTS_TO_WIN } from './RoundInfo';
import { Face, Gear, RotatePhone } from './icons';

const EVENT_LIFETIME = 7000;
const MAX_EVENTS = 6;
const INTRO_TIME = 2600;        // the mode is shown large for this long
const WINNER_TIME = 2800;
const GO_TIME = 700;
const UNITS_PER_METRE = 50;
const MIN_NAME = 3;
const MAX_NAME = 25;
const CONTROLLER_HINTS = {
    [JOIN]: 'Press A to join in',
    [SPLIT]: 'Press Start on the controller to play as someone else'
};

// Where someone is in a race: the most gates come first, then the nearest to the next. With
// several people here, that's whichever of them is doing best.
function raceStanding(state, isHere) {
    const { level } = state, gates = (level && level.gates) || [];
    if (!gates.length) return null;
    const laps = level.laps || 1, course = gates.length * laps;
    const progress = player => {
        const passed = player.lives || 0, next = gates[passed % gates.length];
        return passed * 1e6 - (passed >= course ? 0 : Math.hypot(next.x - player.x, next.y + next.height - player.y));
    };
    let me = null;
    const racers = [];
    state.players.forEach((player, key) => {
        if (player.type) return;
        racers.push(player);
        if (isHere(key) && (!me || progress(player) > progress(me))) me = player;
    });
    const passed = me ? me.lives || 0 : 0, mine = me ? progress(me) : 0;
    return {
        course, laps, gates: gates.length,
        place: 1 + racers.filter(player => player !== me && progress(player) > mine).length,
        of: racers.length,
        lap: Math.min(laps, Math.floor(passed / gates.length) + 1),
        gate: Math.min(passed, course)
    };
}

// Teams play in their team's colour. Keyed by the names the server uses.
const TEAM_COLOURS = { red: '#ff4b4b', blue: '#4b6bff' };

const mapStateToProps = state => ({
    user: state.logIn.user,
    isPlaying: state.options.playing,
    cameraType: state.options.cameraType
});

const mapDispatchToProps = dispatch => ({
    logIn: x => dispatch({ type: LOG_IN, payload: x }),
    updateName: x => dispatch({ type: USERNAME_UPDATED, name: x }),
    updateImage: x => dispatch({ type: IMAGE_UPDATED, image: x }),
    setPlaying: x => dispatch({ type: PLAYING, playing: x }),
    setCamera: x => dispatch({ type: CAMERA, cameraType: x }),
    addAI: () => dispatch({ type: ADDAI }),
    removeAI: () => dispatch({ type: REMOVEAI })
});

const shallowEqual = (a, b) => a === b || (!!a && !!b && Object.keys(b).every(key => a[key] === b[key]));

// Everything drawn over the canvas. The services push server messages in up to
// 60 times a second, so each update method reduces them to what's displayed and
// only sets state when that has changed; the panels themselves are memoised.
class GameHUD extends React.Component {
    constructor(props) {
        super(props);
        this.state = {
            here: [],           // everyone playing on this device, by seat
            controllerHint: null,
            joined: true,
            rows: [],
            distance: 0,
            record: 0,
            race: null,
            gameMode: { title: null, subtitle: null },
            scores: { team1: 0, team2: 0 },
            events: [],
            countdown: null,
            timeLeft: null,
            winner: null,
            intro: false,
            showSettingsMenu: false,
            modal: null,
            newUsername: '',
            nameError: false,
            brokenImage: null,
            rank: null,
            leaderboardData: [],
            loadingLeaderboard: false,
            isLandscape: Utils.isLandscape()
        };
        this.isMobile = !!Utils.isMobile();
        this.timers = {};
        this.nextEventId = 0;
        this.settingsRef = React.createRef();
    }

    // ---- fed by the game services ----

    setGameService = (gameService) => {
        this.gameService = gameService;
    }

    updateState = (state, sessionId) => {
        const isDeathWall = this.state.gameMode.title === 'Death Wall';
        const distance = isDeathWall && state.level ? Math.round((state.level.currentDistance || 0) / UNITS_PER_METRE) : 0;
        const record = isDeathWall ? Math.round((state.maxDistance || 0) / UNITS_PER_METRE) : 0;

        const race = this.state.gameMode.title === 'Race' ? raceStanding(state, key => seatOf(key, sessionId) >= 0) : null;

        const rows = [], here = [];
        state.players.forEach((player, key) => {
            if (player.orb || player.type) return;
            const seat = seatOf(key, sessionId);
            if (seat >= 0) here.push(this.statsOf(player, seat));
            rows.push({
                key,
                name: player.name,
                colour: TEAM_COLOURS[player.team] || player.colour,
                score: player.score || 0,
                lives: player.lives || 0,
                alive: !!player.alive,
                it: !!player.it,
                me: seat >= 0,
                host: seat === 0,
                winner: !!this.lastWinner && (this.lastWinner === player.name || this.lastWinner === `${player.team} team`)
            });
        });
        rows.sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1));
        here.sort((a, b) => a.seat - b.seat);
        const joined = here.length > 0;

        const changed = distance !== this.state.distance || record !== this.state.record || joined !== this.state.joined ||
            !(race === this.state.race || (race && shallowEqual(this.state.race, race)));
        const sameRows = rows.length === this.state.rows.length && rows.every((row, i) => shallowEqual(this.state.rows[i], row));
        const sameHere = here.length === this.state.here.length && here.every((one, i) => shallowEqual(this.state.here[i], one));
        if (changed || !sameRows || !sameHere) {
            this.setState({
                distance, record, race, joined,
                rows: sameRows ? this.state.rows : rows,
                here: sameHere ? this.state.here : here
            });
        }
    }

    updateControllerHint = (controllerHint) => this.setState({ controllerHint });

    statsOf = (stats, seat) => {
        const stamina = Math.min(100, Math.max(0, 100 - stats.boostCooldown));
        return {
            seat,
            name: stats.name,
            health: Math.ceil(Math.min(100, Math.max(0, stats.health))),
            stamina: Math.floor(stamina / 5) * 5,       // in steps, which the bar smooths; never more than there is
            canBoost: stamina >= BOOST_COST,
            alive: !!stats.alive,
            lives: stats.lives || 0
        };
    }

    updateGameMode = (gameMode) => {
        if (!shallowEqual(this.state.gameMode, gameMode)) this.setState({ gameMode });
    }

    updateScores = (scores) => {
        if (!shallowEqual(this.state.scores, scores)) this.setState({ scores: { ...scores } });
    }

    updateEvents = (newEvents) => {
        const added = (Array.isArray(newEvents) ? newEvents : [newEvents])
            // Football announces its scores at kick-off as a goal without a team.
            .filter(event => event.type !== 'goal' || event.colour)
            // Timed on this clock, as the server's may differ.
            .map(event => ({ ...event, id: this.nextEventId++, shownAt: Date.now() }));
        if (added.length) {
            this.setState(({ events }) => ({ events: [...added.reverse(), ...events].slice(0, MAX_EVENTS) }));
        }
    }

    updateCountdown = (countdown) => {
        if (countdown) {
            const value = Math.round(countdown / 20) || 'Go!';
            if (!this.counting) {
                this.counting = true;
                this.setState({ intro: true, timeLeft: null });
                this.after('intro', INTRO_TIME, () => this.setState({ intro: false }));
                this.after('go', 0);
            }
            if (value !== this.state.countdown) this.setState({ countdown: value });
        } else if (this.counting) {
            this.counting = false;
            this.setState({ countdown: 'Go!' });
            this.after('go', GO_TIME, () => this.setState({ countdown: null }));
        }
    }

    updateGameCountdown = (gameCountdown) => {
        const timeLeft = Math.round(gameCountdown / 6) / 10;
        if (timeLeft !== this.state.timeLeft) this.setState({ timeLeft });
    }

    updateLastWinner = (winner) => {
        this.lastWinner = winner ? winner.name : null;
        if (!winner) return;
        this.setState({ winner: { name: winner.name, colour: winner.colour || TEAM_COLOURS[winner.name.split(' ')[0]] } });
        this.after('winner', WINNER_TIME, () => this.setState({ winner: null }));
    }

    // Runs callback after ms, replacing any earlier timer of the same name.
    after = (name, ms, callback) => {
        clearTimeout(this.timers[name]);
        if (callback) this.timers[name] = setTimeout(callback, ms);
    }

    // ---- lifecycle ----

    componentDidMount() {
        // Get player rank if logged in
        if (this.props.user?.loggedIn) {
            this.updatePlayerRank();
        }

        // Setup orientation change listener for mobile
        if (this.isMobile) {
            this.handleOrientationChange = () => {
                const isLandscape = Utils.isLandscape();
                if (isLandscape !== this.state.isLandscape) this.setState({ isLandscape });
            };
            window.addEventListener('orientationchange', this.handleOrientationChange);
            window.addEventListener('resize', this.handleOrientationChange);
        }

        document.addEventListener('keydown', this.handleKeyDown);
        document.addEventListener('pointerdown', this.handlePointerDown, true);
        this.eventCleanupInterval = setInterval(this.cleanupExpiredEvents, 500);
    }

    componentWillUnmount() {
        this.unmounted = true;
        clearInterval(this.eventCleanupInterval);
        Object.values(this.timers).forEach(clearTimeout);
        document.removeEventListener('keydown', this.handleKeyDown);
        document.removeEventListener('pointerdown', this.handlePointerDown, true);
        if (this.handleOrientationChange) {
            window.removeEventListener('orientationchange', this.handleOrientationChange);
            window.removeEventListener('resize', this.handleOrientationChange);
        }
    }

    handleKeyDown = (e) => {
        if (e.key !== 'Escape') return;
        if (this.state.modal) this.hideAllModals();
        else if (this.state.showSettingsMenu) this.setState({ showSettingsMenu: false });
    }

    handlePointerDown = (e) => {
        const area = this.settingsRef.current;
        if (this.state.showSettingsMenu && area && !area.contains(e.target)) {
            this.setState({ showSettingsMenu: false });
        }
    }

    cleanupExpiredEvents = () => {
        const { events } = this.state;
        const live = events.filter(event => Date.now() - event.shownAt < EVENT_LIFETIME);
        if (live.length !== events.length) this.setState({ events: live });
    }

    // ---- account ----

    updatePlayerRank = () => {
        PlayFabClient.GetPlayerStatistics({
            StatisticNames: ["rank"]
        }, (error, response) => {
            if (response && !this.unmounted) {
                const rank = response.data?.Statistics[0]?.Value || 1000;
                this.setState({ rank });
            }
        });
    }

    handleLogin = () => {
        const user = window.gapi.auth2.getAuthInstance().currentUser.get();
        const accessToken = user.getAuthResponse(true).access_token;
        
        PlayFabClient.LoginWithGoogleAccount({
            AccessToken: accessToken,
            CreateAccount: true,
            TitleId: "5B7C3",
        }, (error, response) => {
            if (response) {
                PlayFabClient.GetPlayerProfile({
                    ProfileConstraints: { ShowDisplayName: true, ShowAvatarUrl: true },
                    PlayFabId: response.data.PlayFabId
                }, (userError, userResponse) => {
                    if (userResponse) {
                        this.props.logIn(userResponse.data.PlayerProfile);
                        this.updatePlayerRank();
                    }
                });
            }
        });
    }

    handlePlayAnonymously = () => {
        let customId = localStorage.getItem("customId");
        if (!customId) {
            customId = Utils.uuidv4();
            localStorage.setItem("customId", customId);
        }
        
        PlayFabClient.LoginWithCustomID({
            CreateAccount: true,
            TitleId: "5B7C3",
            CustomId: customId
        }, (error, response) => {
            if (response) {
                PlayFabClient.GetPlayerProfile({
                    ProfileConstraints: { ShowDisplayName: true, ShowAvatarUrl: true },
                    PlayFabId: response.data.PlayFabId
                }, (userError, userResponse) => {
                    if (userResponse) {
                        const profile = userResponse.data.PlayerProfile;
                        // Ensure anonymous users have a display name
                        if (!profile.DisplayName) {
                            profile.DisplayName = `Player${Math.floor(Math.random() * 9999)}`;
                        }
                        this.props.logIn(profile);
                        this.updatePlayerRank();
                    }
                });
            }
        });
    }

    // ---- actions ----

    handleJoinGame = () => {
        this.props.setPlaying(true);
    }

    handleQuitGame = () => {
        this.props.setPlaying(false);
    }

    toggleSettings = (e) => {
        // Don't leave mouse users' focus on the button, where Enter would hit it.
        if (e.detail > 0) e.currentTarget.blur();
        this.setState(prev => ({ showSettingsMenu: !prev.showSettingsMenu }));
    }

    toggleCamera = () => {
        const newCamera = this.props.cameraType === FOLLOWING ? DRAG : FOLLOWING;
        this.props.setCamera(newCamera);
    }

    openModal = (modal) => {
        this.setState({ modal, showSettingsMenu: false });
    }

    showLeaderboard = () => {
        this.openModal('leaderboard');
        this.setState({ loadingLeaderboard: true });
        this.loadLeaderboard();
    }

    showControls = () => this.openModal('controls');

    showAvatarSelection = () => this.openModal('avatar');

    showNameChange = () => {
        this.setState({ nameError: false });
        this.openModal('name');
    }

    hideAllModals = () => {
        this.setState({ modal: null });
    }

    handleAvatarChange = (url) => {
        const etag = Utils.uuidv4();
        this.props.updateImage(`${url}?etag=${etag}`);
        PlayFabClient.UpdateAvatarUrl({
            ImageUrl: `${url}?etag=${etag}`
        });
        this.hideAllModals();
    }

    handleNameChange = (e) => {
        e.preventDefault();
        const newName = this.state.newUsername.trim();
        if (newName.length < MIN_NAME) return;

        PlayFabClient.UpdateUserTitleDisplayName({
            DisplayName: newName
        }, (error, response) => {
            if (response) {
                this.props.updateName(newName);
                this.setState({ newUsername: '' });
                this.hideAllModals();
            } else {
                this.setState({ nameError: true });
            }
        });
    }

    createPrivateRoom = () => {
        window.open(`https://hitbox.online?room=${Utils.uuidv4()}`);
    }

    loadLeaderboard = () => {
        if (!this.props.user?.loggedIn) {
            this.setState({ loadingLeaderboard: false });
            return;
        }

        const consolidatedLeaderboards = {};
        let completedRequests = 0;
        const totalRequests = 5;

        const processComplete = () => {
            completedRequests++;
            if (completedRequests === totalRequests) {
                const leaderboardArray = Object.values(consolidatedLeaderboards).map(player => ({
                    ...player,
                    killdeath: player.kills && player.deaths ? Math.round((player.kills / player.deaths) * 100) / 100 : 0
                })).sort((a, b) => (b.rank || 0) - (a.rank || 0));
                
                this.setState({ 
                    leaderboardData: leaderboardArray,
                    loadingLeaderboard: false 
                });
            }
        };

        const getLeaderboard = (statName) => {
            PlayFabClient.GetLeaderboard({
                MaxResultsCount: 50,
                StatisticName: statName
            }, (error, result) => {
                if (result?.data?.Leaderboard) {
                    result.data.Leaderboard.forEach(row => {
                        if (!consolidatedLeaderboards[row.PlayFabId]) {
                            consolidatedLeaderboards[row.PlayFabId] = {
                                id: row.PlayFabId,
                                name: row.DisplayName || row.PlayFabId,
                                wins: 0,
                                losses: 0,
                                kills: 0,
                                deaths: 0,
                                rank: 0
                            };
                        }
                        consolidatedLeaderboards[row.PlayFabId][statName] = row.StatValue;
                    });
                }
                processComplete();
            });
        };

        // Load all leaderboard statistics
        getLeaderboard('wins');
        getLeaderboard('losses');
        getLeaderboard('kills');
        getLeaderboard('deaths');
        getLeaderboard('rank');
    }

    // ---- rendering ----

    renderUserInfo = () => {
        const { user, isPlaying } = this.props;
        const { rank, rows, showSettingsMenu, brokenImage } = this.state;
        const mine = rows.find(row => row.host);
        const hasImage = user.image && user.image !== brokenImage;

        return (
            <div ref={this.settingsRef} className={styles.userArea}>
                <div className={`hb-panel ${styles.user}`}>
                    {!this.isMobile && (
                        <>
                            <div className={styles.avatar} style={isPlaying && mine ? { backgroundColor: mine.colour } : undefined}>
                                {hasImage
                                    ? <img src={user.image} alt="" onError={() => this.setState({ brokenImage: user.image })} />
                                    : <Face />}
                            </div>
                            <div className={styles.userDetails}>
                                <div className={styles.userName}>{user.name}</div>
                                <div className={styles.userRank}>Rank: <Num>{rank || '?'}</Num></div>
                            </div>
                        </>
                    )}
                    {isPlaying && (
                        <button type="button" className="hb-button hb-button-danger" onClick={this.handleQuitGame}>
                            {this.isMobile ? 'Quit' : 'Quit Game'}
                        </button>
                    )}
                    <button
                        type="button"
                        className={`hb-button hb-button-icon ${styles.gear}`}
                        onClick={this.toggleSettings}
                        aria-label="Settings"
                        aria-expanded={showSettingsMenu}
                    >
                        <Gear />
                    </button>
                </div>
                {showSettingsMenu && (
                    <SettingsMenu
                        hud={this}
                        isMobile={this.isMobile}
                        cameraType={this.props.cameraType}
                        admin={user.name === "yusuf" || user.name === "intrinsion"}
                        onAddAI={this.props.addAI}
                        onRemoveAI={this.props.removeAI}
                    />
                )}
            </div>
        );
    }

    renderRotationPrompt = () => (
        <div className={styles.rotate}>
            <RotatePhone className={styles.rotateIcon} />
            <div className={styles.rotateTitle}>Please Rotate Your Device</div>
            <p>For the best gaming experience, please rotate your device to landscape mode.</p>
        </div>
    );

    renderControls = () => (
        <>
            <p>
                {this.isMobile
                    ? "Use touch controls to play! The analog stick controls movement, the jump button makes you jump, and the swipe button can be swiped in different directions for boost and crouch actions."
                    : "The aim is to eliminate other players by colliding with them at high speed. Faster collisions deal more damage. Use boost strategically but watch your stamina. Crouching makes you invulnerable to horizontal attacks but you can't move."}
            </p>
            <div className={styles.controls}>
                <ControlList title={this.isMobile ? 'Game Controls' : 'Keyboard Controls'} controls={this.isMobile ? TOUCH : KEYBOARD} />
                <ControlList title={this.isMobile ? 'Camera Controls' : 'Controller'} controls={this.isMobile ? TOUCH_CAMERA : CONTROLLER} />
            </div>
        </>
    );

    renderNameForm = () => {
        const { newUsername, nameError } = this.state;
        return (
            <form className={styles.nameForm} onSubmit={this.handleNameChange}>
                <input
                    type="text"
                    placeholder="Enter new name"
                    aria-label="New name"
                    value={newUsername}
                    onChange={e => this.setState({ newUsername: e.target.value, nameError: false })}
                    className={`hb-focus ${styles.nameInput}`}
                    maxLength={MAX_NAME}
                />
                <button type="submit" className="hb-button hb-button-primary" disabled={newUsername.trim().length < MIN_NAME}>
                    Update Name
                </button>
                <p className={nameError ? styles.nameError : styles.nameHint} role={nameError ? 'alert' : undefined}>
                    {nameError ? "That name couldn't be used. Try another." : `${MIN_NAME} to ${MAX_NAME} characters`}
                </p>
            </form>
        );
    }

    renderModal = () => {
        const { leaderboardData, loadingLeaderboard } = this.state;
        switch (this.state.modal) {
            case 'leaderboard':
                return (
                    <Modal title="Leaderboard" wide onClose={this.hideAllModals}>
                        <Leaderboard loading={loadingLeaderboard} rows={leaderboardData} myName={this.props.user?.name} />
                    </Modal>
                );
            case 'controls':
                return <Modal title={this.isMobile ? 'Touch Controls' : 'Game Controls'} wide onClose={this.hideAllModals}>{this.renderControls()}</Modal>;
            case 'avatar':
                return <Modal title="Choose Avatar" onClose={this.hideAllModals}><Avatars onChange={this.handleAvatarChange} /></Modal>;
            case 'name':
                return <Modal title="Change Name" onClose={this.hideAllModals}>{this.renderNameForm()}</Modal>;
            default:
                return null;
        }
    }

    render() {
        const { here, controllerHint, joined, rows, distance, record, race, gameMode, scores, events, countdown, timeLeft, winner, intro } = this.state;
        const { user, isPlaying } = this.props;
        const { isMobile } = this;

        if (isMobile && !this.state.isLandscape) {
            return <div className={styles.hud}>{this.renderRotationPrompt()}</div>;
        }

        if (!user?.loggedIn) {
            return (
                <div className={styles.hud}>
                    <TitleScreen onPlayAnonymously={this.handlePlayAnonymously} onGoogleLogin={this.handleLogin} />
                </div>
            );
        }

        return (
            <div className={`${styles.hud} ${isMobile ? styles.mobile : ''}`}>
                <div className={styles.left}>
                    <ModeCard title={gameMode.title} subtitle={gameMode.subtitle} round={gameMode.round} large={intro} />
                    <Scoreboard rows={rows} goal={race ? race.course : POINTS_TO_WIN[gameMode.title]} bomb={gameMode.title === 'Time Bomb'} faded={intro} />
                </div>

                <div className={styles.top}>
                    <Objective
                        title={gameMode.title}
                        scores={scores}
                        timeLeft={timeLeft}
                        distance={distance}
                        record={record}
                        race={isPlaying && joined ? race : null}
                        boxes={isPlaying && joined ? Math.max(...here.map(({ lives }) => lives)) : null}
                    />
                    <Winner winner={winner} />
                    {isPlaying && !joined && (
                        <div className={`hb-panel ${styles.notice}`} role="status">You'll be added at the start of the next round.</div>
                    )}
                    {isPlaying && joined && controllerHint && (
                        <div className={`hb-panel ${styles.notice} ${styles.prompt}`} role="status">{CONTROLLER_HINTS[controllerHint]}</div>
                    )}
                    <Countdown value={countdown} />
                </div>

                <div className={styles.right}>
                    {this.renderUserInfo()}
                    {/* On phones the feed would sit under the controls */}
                    {!(isMobile && (countdown || isPlaying)) && <EventFeed events={events} />}
                </div>

                {isPlaying && joined && (
                    <div className={`${styles.here} ${here.length > 1 ? styles.party : ''}`}>
                        {here.map(({ seat, name, health, stamina, canBoost, alive }) => (
                            <Vitals
                                key={seat}
                                name={here.length > 1 ? name : null}
                                colour={SEAT_COLOURS[seat]}
                                health={health}
                                stamina={stamina}
                                canBoost={canBoost}
                                alive={alive}
                            />
                        ))}
                    </div>
                )}

                {!isPlaying && (
                    <button type="button" className={`hb-button hb-button-primary hb-button-big ${styles.join}`} onClick={this.handleJoinGame}>
                        {isMobile ? 'Play' : 'Join Game'}
                    </button>
                )}

                {isMobile && <MobileControls gameService={this.gameService} isPlaying={isPlaying} />}

                {this.renderModal()}
            </div>
        );
    }
}

export default connect(mapStateToProps, mapDispatchToProps, null, {forwardRef: true})(GameHUD);
