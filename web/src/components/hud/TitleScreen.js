import React, { useEffect, useRef } from 'react';
import styles from './titleScreen.module.css';
import wordmark from '../../assets/hitbox.svg';
import { useKeyGuard } from './Modal';

const TitleScreen = ({ onPlayAnonymously, onGoogleLogin }) => {
    const screen = useRef(null);
    useKeyGuard(screen);

    useEffect(() => {
        const timer = setTimeout(() => {
            if (window.gapi?.signin2) {
                window.gapi.signin2.render('hud-g-signin2', {
                    'scope': 'profile email',
                    'theme': 'dark',
                    'onsuccess': onGoogleLogin,
                    'width': 240,
                    'height': 44
                });
            }
        }, 1000);
        return () => clearTimeout(timer);
    }, [onGoogleLogin]);

    return (
        <div ref={screen} className={styles.screen}>
            <h1 className={styles.wordmark}>
                <img src={wordmark} alt="Welcome to Hitbox" width="1055" height="374" />
            </h1>
            <div className={styles.options}>
                <button
                    type="button"
                    className={`hb-button hb-button-primary hb-button-big ${styles.play}`}
                    onClick={onPlayAnonymously}
                >
                    Play Anonymously
                </button>
                <div className={`hb-panel-ink ${styles.google}`}>
                    <span>or</span>
                    <div id="hud-g-signin2" className={styles.googleButton}></div>
                </div>
            </div>
        </div>
    );
};

export default React.memo(TitleScreen);
