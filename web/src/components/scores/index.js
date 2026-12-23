import React from 'react';
import styles from './styles.module.css';
import { Bomb, Crown, Halo, Skull } from '../hud/icons';
import Num from '../hud/Num';

// Live standings. Rows arrive sorted; anything past the first few is hidden by
// CSS (depending on screen height), except the local player.
const Scoreboard = ({ rows, goal, bomb, faded }) => {
    if (!rows.length) return null;

    return (
        <ol className={`hb-panel-ink ${styles.scoreboard} ${faded ? styles.faded : ''}`} aria-label="Scoreboard">
            {rows.map(row => (
                <li
                    key={row.key}
                    className={[styles.row, row.me && styles.me, !row.alive && styles.dead].filter(Boolean).join(' ')}
                >
                    <span className={styles.chip} style={{ backgroundColor: row.colour }}>
                        {!row.alive && <Skull className={styles.skull} />}
                    </span>
                    <span className={styles.name}>{row.name}</span>
                    {!row.alive && <span className="hb-sr-only">dead</span>}
                    {row.it && <span className={styles.halo} title={bomb ? "Has the bomb" : "Has the halo"}>{bomb ? <Bomb /> : <Halo />}</span>}
                    {row.winner && <span className={styles.crown} title="Last winner"><Crown /></span>}
                    {goal && <span className={styles.boxes} title="Points"><Num>{row.lives}</Num>/{goal}</span>}
                    <span className={styles.score} title="Wins"><Num>{row.score}</Num></span>
                </li>
            ))}
        </ol>
    );
};

export default React.memo(Scoreboard);
