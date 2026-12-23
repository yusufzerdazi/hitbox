import React from 'react';
import styles from './styles.module.css';
import { Bomb, Box, Clock, Crown, Flag } from './icons';
import Num from './Num';

const BOXES_TO_WIN = 5;
// What a player's `lives` count towards, in the modes that are won on points.
export const POINTS_TO_WIN = { 'Collect the Boxes': BOXES_TO_WIN, 'King of the Hill': 30 };

const ordinal = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');

export const ModeCard = React.memo(({ title, subtitle, round, large }) => {
    if (!title) return null;
    return (
        <div className={`hb-panel ${styles.mode} ${large ? styles.modeLarge : ''}`}>
            <div className={styles.modeTitle}>{title}</div>
            {subtitle && <div className={styles.modeGoal}>{subtitle}</div>}
            {round && <div className={styles.modeRound}>{round}</div>}
        </div>
    );
});

// The one number that matters in the current mode.
export const Objective = React.memo(({ title, scores, timeLeft, distance, record, race, boxes }) => {
    switch (title) {
        case 'Football':
            return (
                <div className={styles.football} aria-label={`Red ${scores.team1}, blue ${scores.team2}`}>
                    <span key={`r${scores.team1}`} className={`${styles.goals} ${styles.goalsRed}`}><Num>{scores.team1}</Num></span>
                    <span key={`b${scores.team2}`} className={`${styles.goals} ${styles.goalsBlue}`}><Num>{scores.team2}</Num></span>
                </div>
            );
        case 'Tag':
        case 'Time Bomb':
            if (timeLeft === null) return null;
            return (
                <div className={`hb-panel-ink ${styles.objective} ${timeLeft <= 3 ? styles.urgent : ''}`} role="timer">
                    {title === 'Tag' ? <Clock className={styles.objectiveIcon} /> : <Bomb className={styles.objectiveIcon} />}
                    <span className={styles.objectiveValue} style={{ minWidth: '2.1em' }}><Num>{timeLeft.toFixed(1)}</Num></span>
                </div>
            );
        case 'Death Wall':
            if (!record) return null;
            return (
                <div className={`hb-panel-ink ${styles.objective}`}>
                    <span className={styles.objectiveValue}><Num>{distance}</Num>m</span>
                    <span className={styles.objectiveNote}>Max: <Num>{record}</Num>m</span>
                </div>
            );
        case 'Race':
            if (!race) return null;
            return (
                <div className={`hb-panel-ink ${styles.objective}`}>
                    <Flag className={styles.objectiveIcon} />
                    <span className={styles.objectiveValue}>{ordinal(race.place)}</span>
                    <span className={styles.objectiveNote}>
                        {race.laps > 1 ? <>Lap <Num>{race.lap}</Num> of {race.laps}</> : <>Gate <Num>{Math.min(race.gate + 1, race.course)}</Num> of {race.course}</>}
                    </span>
                </div>
            );
        case 'King of the Hill':
            if (boxes === null) return null;
            return (
                <div className={`hb-panel-ink ${styles.objective}`}>
                    <Crown className={styles.objectiveIcon} />
                    <span className={styles.objectiveValue}><Num>{boxes}</Num></span>
                    <span className={styles.objectiveNote}>of {POINTS_TO_WIN[title]}</span>
                </div>
            );
        case 'Collect the Boxes':
            if (boxes === null) return null;
            return (
                <div className={`hb-panel-ink ${styles.objective}`} role="img" aria-label={`${boxes} of ${BOXES_TO_WIN} boxes collected`}>
                    {Array.from({ length: BOXES_TO_WIN }, (_, i) => (
                        <span key={i} className={`${styles.crate} ${i < boxes ? styles.crateFull : ''}`}><Box /></span>
                    ))}
                </div>
            );
        default:
            return null;
    }
});

export const Winner = React.memo(({ winner }) => winner && (
    <div className={styles.winner} role="status">
        <Crown className={styles.winnerCrown} />
        <span className={styles.winnerChip} style={{ backgroundColor: winner.colour }} />
        <span className={styles.winnerName}>{winner.name} won!</span>
    </div>
));

export const Countdown = React.memo(({ value }) => value && (
    <div key={value} className={`${styles.countdown} ${value === 'Go!' ? styles.go : ''}`} role="timer">
        {value}
    </div>
));
