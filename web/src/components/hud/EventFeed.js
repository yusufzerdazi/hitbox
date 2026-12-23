import React from 'react';
import styles from './styles.module.css';

const Who = ({ player }) => (
    <span className={styles.who}>
        <span className={styles.whoChip} style={{ backgroundColor: player.colour }} />
        <span className={styles.whoName}>{player.name}</span>
    </span>
);

const Team = ({ colour }) => (
    <span className={styles.who}>
        <span className={styles.whoChip} style={{ backgroundColor: `var(--${colour})` }} />
        {colour} team
    </span>
);

const describe = event => {
    switch (event.type) {
        case 'death':
            return event.killer
                ? <><Who player={event.killer} /><b className={styles.bad}>{event.method.trim()}</b><Who player={event.killed} /></>
                : <><Who player={event.killed} /><b className={styles.bad}>{event.method.trim()}</b></>;
        case 'halo':
            return event.from
                ? <><Who player={event.to} /><b>took the halo from</b><Who player={event.from} /></>
                : <><Who player={event.to} /><b>picked up the halo</b></>;
        case 'bomb':
            return <><Who player={event.from} /><b>passed the bomb to</b><Who player={event.to} /></>;
        case 'box':
            return <><Who player={event.player} /><b>collected a box</b></>;
        case 'goal':
            return <><Team colour={event.colour} /><b>conceded a goal.</b></>;
        case 'capture':
            return <><Team colour={event.colour} /><b>captured the flag</b></>;
        default:
            return event.type;
    }
};

const EventFeed = ({ events }) => (
    <ul className={styles.feed} aria-label="Events">
        {events.map(event => <li key={event.id} className={`hb-panel-ink ${styles.event}`}>{describe(event)}</li>)}
    </ul>
);

export default React.memo(EventFeed);
