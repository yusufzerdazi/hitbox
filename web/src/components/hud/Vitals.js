import React, { useEffect, useRef, useState } from 'react';
import styles from './styles.module.css';
import { Bolt, Heart } from './icons';
import Num from './Num';

export const BOOST_COST = 60;
const LOW_HEALTH = 30;

// Health, stamina and a boost button that pops up when a boost is affordable. With several
// people on this device each has a name, in their colour, and less of everything else.
const Vitals = ({ name, colour, health, stamina, canBoost, alive }) => {
    const [hits, setHits] = useState(0);
    const previous = useRef(health);
    useEffect(() => {
        if (health < previous.current) setHits(n => n + 1);
        previous.current = health;
    }, [health]);

    const low = alive && health <= LOW_HEALTH;

    return (
        <>
            {hits > 0 && !name && <div key={`hit${hits}`} className={styles.vignette} />}
            <div className={`${styles.vitals} ${low ? styles.low : ''} ${name && !alive ? styles.out : ''}`}>
                <div className={`${styles.boost} ${canBoost && alive ? styles.boostReady : ''}`} role="img" aria-label={canBoost ? 'Boost ready' : 'Boost recharging'}>
                    <Bolt />
                </div>
                <div className={`hb-panel-ink ${styles.bars} ${hits > 0 ? (hits % 2 ? styles.struckOdd : styles.struckEven) : ''}`}>
                    {name && <div className={styles.whose} style={{ color: colour }}>{name}</div>}
                    <div className={`${styles.bar} ${styles.healthBar}`} role="progressbar" aria-label="Health" aria-valuenow={health} aria-valuemin={0} aria-valuemax={100}>
                        <Heart className={styles.barIcon} />
                        <span className={styles.barLabel}>Health</span>
                        <div className={styles.track}>
                            <div className={styles.lost} style={{ width: `${health}%` }} />
                            <div className={`${styles.fill} ${styles.health}`} style={{ width: `${health}%` }} />
                        </div>
                        <span className={styles.barValue}><Num>{health}</Num></span>
                    </div>
                    <div className={styles.bar} role="progressbar" aria-label="Stamina" aria-valuenow={stamina} aria-valuemin={0} aria-valuemax={100}>
                        <Bolt className={styles.barIcon} />
                        <span className={styles.barLabel}>Stamina</span>
                        <div className={styles.track}>
                            <div className={`${styles.fill} ${canBoost ? styles.staminaReady : styles.stamina}`} style={{ width: `${stamina}%` }} />
                            <span className={styles.notch} style={{ left: `${BOOST_COST}%` }} />
                        </div>
                        <span className={styles.barValue} />
                    </div>
                </div>
            </div>
        </>
    );
};

export default React.memo(Vitals);
