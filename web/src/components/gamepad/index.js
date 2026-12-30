import React from 'react';
import { MAX_GUESTS } from '../../constants/seats';

const BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS'];
const AXES = ['LeftStickX', 'LeftStickY', 'RightStickX', 'RightStickY'];
const DEAD_ZONE = 0.08;
const IN_USE = 0.5;             // how far a stick has to go to count as somebody playing
const REPEAT = 300;             // milliseconds between reminders that the stick is held over
const PATIENCE = 15000;         // how long someone's place is kept when their controller goes
const HINT = 5000;              // how long after it's touched a controller is told what to press
const IDLE = 10000;             // after this, whoever is playing alone has swapped keyboard and controller

export const JOIN = 'join';
export const JOIN_KEYS = 'joinKeys';

const isDown = button => !!button && (button.pressed || button.value > IN_USE);
// Some headsets and keyboards say they're controllers too.
const isController = pad => !!pad && pad.connected !== false && pad.buttons.length >= 4 && pad.axes.length >= 2;
const inUse = pad => pad.buttons.some(isDown) || pad.axes.slice(0, 2).some(value => Math.abs(value) > IN_USE);

// Reads every controller, and works out who has which, and who has the keyboard. The first
// of them all to be used plays as whoever logged in. Any other controller joins as a guest
// with A or Start, and Start leaves again. The keyboard does with Space and Enter.
//
// onButton(seat, name, down) and onAxis(seat, name, value, previous), with up as positive.
// onJoin(seat) says whether they can, onLeave(seat), onHint(JOIN, JOIN_KEYS or null), and
// onKeysReleased(seat) when the keyboard stops playing as someone.
class Gamepad extends React.Component {
    keyboard = { seat: null, held: {}, axes: {}, used: 0 };
    pads = new Map([['keyboard', this.keyboard]]);      // the controllers are by slot
    hint = null;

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
            if (pad !== this.keyboard && !connected.some(({ index }) => index === slot)) this.miss(pad, slot, now);
        });
        connected.forEach(source => this.read(source, now));
        this.showHint(now);
    }

    // Who a key that was pressed is for, or null if the keyboard isn't playing.
    keyPressed(isSpace) {
        const { keyboard } = this;
        keyboard.used = performance.now();
        if (keyboard.seat === null && !this.takeFirst(keyboard, keyboard.used)) {
            if (isSpace) this.join(keyboard);
            return null;                // the press that joins doesn't also jump
        }
        return keyboard.seat;
    }

    keyboardLeaves() {
        if (this.keyboard.seat > 0) this.leave(this.keyboard);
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

        if (pad.seat === null && inUse(source) && this.takeFirst(pad, now)) {
            before = {};
        } else if (pad.seat > 0 && pressed('Start')) {
            this.leave(pad);
            return;
        } else if (pad.seat === null && (pressed('A') || pressed('Start'))) {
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

    // Play as whoever logged in, if nothing else is. Someone on their own can also put down
    // the keyboard and pick up a controller, or the other way round.
    takeFirst(pad, now) {
        const other = this.inSeat(0);
        if (other) {
            const swapping = pad === this.keyboard || other === this.keyboard;
            const alone = !Array.from(this.pads.values()).some(({ seat }) => seat > 0);
            if (!swapping || !alone || now - other.used < IDLE) return false;
            this.letGo(other);
            this.stand(other);
        }
        pad.seat = 0;
        return true;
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
        pad.seat = seat;
        return true;
    }

    leave(pad) {
        this.letGo(pad);
        this.props.onLeave(pad.seat);
        this.stand(pad);
    }

    stand(pad) {
        pad.seat = null;
        pad.held = {};
        pad.axes = {};
        pad.used = 0;
    }

    letGo(pad) {
        if (pad.seat === null) return;
        if (pad === this.keyboard) this.props.onKeysReleased(pad.seat);
        Object.keys(pad.held).filter(name => pad.held[name]).forEach(name => this.props.onButton(pad.seat, name, false));
        Object.keys(pad.axes).filter(name => pad.axes[name]).forEach(name => this.props.onAxis(pad.seat, name, 0, pad.axes[name]));
        pad.held = {};
        pad.axes = {};
    }

    showHint(now) {
        let hint = null;
        if (this.freeSeat()) this.pads.forEach(pad => {
            if (pad.seat !== null || !pad.used || now - pad.used > HINT || pad.missing) return;
            hint = pad === this.keyboard ? JOIN_KEYS : JOIN;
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
