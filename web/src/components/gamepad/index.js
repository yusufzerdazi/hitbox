import React from 'react';

const BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS'];
const AXES = ['LeftStickX', 'LeftStickY', 'RightStickX', 'RightStickY'];
const DEAD_ZONE = 0.08;
const IN_USE = 0.5;             // how far a stick has to go to count as somebody playing
const REPEAT = 300;             // milliseconds between reminders that the stick is held over

const isDown = button => !!button && (button.pressed || button.value > IN_USE);
// Some headsets and keyboards say they're controllers too.
const isController = pad => !!pad && pad.connected !== false && pad.buttons.length >= 4 && pad.axes.length >= 2;
const inUse = pad => pad.buttons.some(isDown) || pad.axes.slice(0, 2).some(value => Math.abs(value) > IN_USE);

// Reads whichever controller is being played with, whatever slot it's in.
// onButton(name, down) and onAxis(name, value, previous), with up as positive.
class Gamepad extends React.Component {
    index = null;
    buttons = {};
    axes = {};
    reminded = 0;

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
        const pads = Array.from(navigator.getGamepads()).filter(isController);
        const current = pads.find(pad => pad.index === this.index);
        const pad = current && inUse(current) ? current : pads.find(inUse) || current || pads[0];
        this.index = pad ? pad.index : null;

        // With no controller everything is let go of.
        BUTTONS.forEach((name, i) => {
            const down = !!pad && isDown(pad.buttons[i]);
            if (down === !!this.buttons[name]) return;
            this.buttons[name] = down;
            this.props.onButton(name, down);
        });
        const remind = now - this.reminded > REPEAT;
        if (remind) this.reminded = now;
        AXES.forEach((name, i) => {
            const raw = (pad && pad.axes[i]) || 0;
            const value = Math.abs(raw) < DEAD_ZONE ? 0 : name.endsWith('Y') ? -raw : raw;
            const previous = this.axes[name] || 0;
            // The server lets go of the direction when someone respawns, and a stick that's
            // held still never changes. A keyboard repeats by itself.
            if (value === previous && !(remind && value && name === 'LeftStickX')) return;
            this.axes[name] = value;
            this.props.onAxis(name, value, previous);
        });
    }

    render() {
        return null;
    }
}

export default Gamepad;
