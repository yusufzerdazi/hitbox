import React from 'react';
import styles from './leaderboard.module.css';
import Num from './Num';

const Leaderboard = ({ loading, rows, myName }) => {
    if (loading) {
        return (
            <div className={styles.message}>
                <div className="hb-spinner" />
                <p>Loading leaderboard...</p>
            </div>
        );
    }
    if (!rows.length) return <div className={styles.message}><p>No scores yet.</p></div>;

    return (
        <table className={styles.table}>
            <thead>
                <tr>
                    {['Rank', 'Name', 'Wins', 'Kills', 'Deaths', 'K/D', 'Score'].map(name => <th key={name} scope="col">{name}</th>)}
                </tr>
            </thead>
            <tbody>
                {rows.slice(0, 20).map((player, index) => (
                    <tr key={player.id} className={player.name === myName ? styles.me : ''}>
                        <td><span className={`${styles.place} ${styles[`place${index + 1}`] || ''}`}><Num>{index + 1}</Num></span></td>
                        <td className={styles.name}>{player.name}</td>
                        <td><Num>{player.wins || 0}</Num></td>
                        <td><Num>{player.kills || 0}</Num></td>
                        <td><Num>{player.deaths || 0}</Num></td>
                        <td><Num>{player.killdeath || 0}</Num></td>
                        <td className={styles.score}><Num>{player.rank || 0}</Num></td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
};

export default Leaderboard;
