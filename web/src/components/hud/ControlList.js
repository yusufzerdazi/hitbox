import React from 'react';
import styles from './controlList.module.css';

export const KEYBOARD = [
    [['Space', '/', 'W'], 'Jump'],
    [['A'], 'Move Left'],
    [['A', 'A'], 'Boost Left', 'Double tap'],
    [['D'], 'Move Right'],
    [['D', 'D'], 'Boost Right', 'Double tap'],
    [['S'], 'Crouch / Pound / Slide', 'Hold on a slope'],
    [['Scroll Wheel'], 'Zoom Camera'],
    [['Space', '/', 'Enter'], 'Join / Leave', 'With controllers playing']
];

export const CONTROLLER = [
    [['Left Analog'], 'Move'],
    [['A'], 'Jump'],
    [['X'], 'Crouch / Pound / Slide', 'Hold on a slope'],
    [['RB', '/', 'RT'], 'Boost Right'],
    [['LB', '/', 'LT'], 'Boost Left'],
    [['Right Analog'], 'Zoom Camera'],
    [['Start'], 'Join / Leave', 'More controllers']
];

export const TOUCH = [
    [['Analog Stick'], 'Move Left/Right'],
    [['Jump Button'], 'Jump'],
    [['Swipe ←/→'], 'Boost Left/Right'],
    [['Swipe ↑'], 'Direction Boost'],
    [['Swipe ↓'], 'Crouch / Pound / Slide', 'Hold on a slope']
];

export const TOUCH_CAMERA = [
    [['Single Touch'], 'Pan Camera'],
    [['Pinch Zoom'], 'Zoom In/Out'],
    [['Double Tap'], 'Reset Zoom']
];

const ControlList = ({ title, controls }) => (
    <section className={styles.section}>
        <h3 className={styles.title}>{title}</h3>
        <dl className={styles.list}>
            {controls.map(([keys, action, note]) => (
                <div key={action} className={styles.item}>
                    <dt className={styles.keys}>
                        {keys.map((key, i) => key === '/'
                            ? <span key={i} className={styles.or}>/</span>
                            : <kbd key={i} className="hb-key">{key}</kbd>)}
                    </dt>
                    <dd className={styles.action}>
                        {action}
                        {note && <span className={styles.note}>{note}</span>}
                    </dd>
                </div>
            ))}
        </dl>
    </section>
);

export default ControlList;
