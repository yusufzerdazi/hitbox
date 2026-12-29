import React from 'react';
import { MAX_GUESTS } from '../../constants/seats';

const BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS'];
const AXES = ['LeftStickX', 'LeftStickY', 'RightStickX', 'RightStickY'];
const DEAD_ZONE = 0.08;
const IN_USE = 0.5;             // how far a stick has to go to count as somebody playing
const REPEAT = 300;             // milliseconds between reminders that the stick is held over
const PATIENCE = 15000;         // how long someone's place is kept when their controller goes
const HINT = 5000;              // how long after it's touched a controller is told what to press

export const JOIN = 'join';
export const SPLIT = 'split';

const isDown = button => !!button && (button.pressed || button.value > IN_USE);
// Some headsets and keyboards say they're controllers too.
const isController = pad => !!pad && pad.connected !== false && pad.buttons.length >= 4 && pad.axes.length >= 2;
const inUse = pad => pad.buttons.some(isDown) || pad.axes.slice(0, 2).some(value => Math.abs(value) > IN_USE);

// Reads every controller, and works out who has which. The first to be used, whatever slot
// it's in, plays as whoever logged in. Any other joins as a guest with A or Start, and Start
// leaves again. Someone on the keyboard can share with the first controller, and then Start
// makes that one a guest too.
//
// onButton(seat, name, down) and onAxis(seat, name, value, previous), with up as positive.
// onJoin(seat) says whether they can, onLeave(seat), onHint(JOIN, SPLIT or null), and
// keyboardUsed() is when somebody last played with it.
class Gamepad extends React.Component {
    pads = new Map();           // by slot
    hint = null;
    split = false;              // the keyboard has whoever logged in to itself

    componentDidMount() {
        this.frame = window.requestAnimationFrame(this.poll);
    }

    componentWillUnmount() {
        window.cancelAnimationFrame(this.frame);
    }

    poll = now => {
        // First, so that nothing that goes wrong below can stop it for good.
        this.frame = window.requestAnimationFrame(this.poll);
        if (!navigator.getGamepads) return;
        const connected = Array.from(navigator.getGamepads()).filter(isController);
        this.pads.forEach((pad, slot) => {
            if (!connected.some(({ index }) => index === slot)) this.miss(pad, slot, now);
        });
        connected.forEach(source => this.read(source, now));
        this.showHint(now);
    }

    // Guests who are no longer in the game, such as when it's been left.
    dismissGuests() {
        this.pads.forEach(pad => {
            if (pad.seat > 0) this.stand(pad);
        });
    }

    // With no controller everything is let go of. Batteries run out and cables fall out, so a
    // guest's place is kept for a while. Whoever logged in can pick up another one.
    miss(pad, slot, now) {
        this.letGo(pad);
        if (!pad.missing) pad.missing = now;
        if (pad.seat > 0 && now - pad.missing < PATIENCE) return;
        this.pads.delete(slot);
        if (pad.seat > 0) this.props.onLeave(pad.seat);
    }

    read(source, now) {
        let pad = this.pads.get(source.index);
        if (!pad) {
            pad = { seat: null, down: {}, held: {}, axes: {}, reminded: 0, used: 0 };
            this.pads.set(source.index, pad);
        }
        pad.missing = 0;
        if (inUse(source)) pad.used = now;

        let before = pad.down;
        pad.down = {};
        BUTTONS.forEach((name, i) => { pad.down[name] = isDown(source.buttons[i]); });
        const pressed = name => pad.down[name] && !before[name];

        if (this.split && !Array.from(this.pads.values()).some(({ seat }) => seat > 0)) this.split = false;
        if (pad.seat === null && inUse(source) && !this.inSeat(0) && !this.split) {
            pad.seat = 0;
            before = {};
        } else if (pad.seat > 0 && pressed('Start')) {
            this.letGo(pad);
            this.props.onLeave(pad.seat);
            this.stand(pad);
            return;
        } else if (pad.seat === null ? pressed('A') || pressed('Start') : pad.seat === 0 && pressed('Start') && this.sharing(now)) {
            if (this.join(pad)) return;
        }
        if (pad.seat === null) return;

        BUTTONS.forEach(name => {
            const down = pad.down[name];
            if (down === !!before[name]) return;
            pad.held[name] = down;
            this.props.onButton(pad.seat, name, down);
        });
        const remind = now - pad.reminded > REPEAT;
        if (remind) pad.reminded = now;
        AXES.forEach((name, i) => {
            const raw = source.axes[i] || 0;
            const value = Math.abs(raw) < DEAD_ZONE ? 0 : name.endsWith('Y') ? -raw : raw;
            const previous = pad.axes[name] || 0;
            // The server lets go of the direction when someone respawns, and a stick that's
            // held still never changes. A keyboard repeats by itself.
            if (value === previous && !(remind && value && name === 'LeftStickX')) return;
            pad.axes[name] = value;
            this.props.onAxis(pad.seat, name, value, previous);
        });
    }

    inSeat(seat) {
        return Array.from(this.pads.values()).find(pad => pad.seat === seat);
    }

    // Whether the keyboard and the first controller are both being played with.
    sharing(now) {
        return now - this.props.keyboardUsed() < HINT;
    }

    freeSeat() {
        for (let seat = 1; seat <= MAX_GUESTS; seat++) if (!this.inSeat(seat)) return seat;
        return null;
    }

    join(pad) {
        // A controller that dropped out can come back in another slot.
        const lost = Array.from(this.pads).find(([, other]) => other.seat > 0 && other.missing);
        const seat = lost ? lost[1].seat : this.freeSeat();
        if (!seat || !(lost || this.props.onJoin(seat))) return false;
        if (lost) this.pads.delete(lost[0]);
        this.letGo(pad);
        if (pad.seat === 0) this.split = true;
        pad.seat = seat;
        return true;
    }

    stand(pad) {
        pad.seat = null;
        pad.held = {};
        pad.axes = {};
        pad.used = 0;
    }

    letGo(pad) {
        if (pad.seat === null) return;
        Object.keys(pad.held).filter(name => pad.held[name]).forEach(name => this.props.onButton(pad.seat, name, false));
        Object.keys(pad.axes).filter(name => pad.axes[name]).forEach(name => this.props.onAxis(pad.seat, name, 0, pad.axes[name]));
        pad.held = {};
        pad.axes = {};
    }

    showHint(now) {
        let hint = null;
        if (this.freeSeat()) this.pads.forEach(pad => {
            if (!pad.used || now - pad.used > HINT || pad.missing) return;
            if (pad.seat === null) hint = JOIN;
            else if (pad.seat === 0 && !hint && this.sharing(now)) hint = SPLIT;
        });
        if (hint === this.hint) return;
        this.hint = hint;
        this.props.onHint(hint);
    }

    render() {
        return null;
    }
}

export default Gamepad;
