import React from 'react';
import { Link } from 'react-router-dom';
import styles from './styles.module.css';
import hitbox from '../../assets/hitbox.svg';
import ControlList, { CONTROLLER, KEYBOARD } from '../../components/hud/ControlList';

class Instructions extends React.Component {
  render() {
    return (
      <div className="hb-page" onClick={this.props.click}>
        <header className="hb-page-header">
          <Link to="/"><img src={hitbox} alt="Hitbox" /></Link>
          <Link to="/" className="hb-button hb-button-primary">Play</Link>
        </header>
        <main className="hb-panel hb-page-body">
          <h1 className={styles.title}>The Game</h1>
          <p className={styles.description}>
            The aim of the game, as usual, is to kill each other. Damage is dealt when players collide, the quicker player hurting the slower player.
            Quicker collisions deal more damage. Players can boost to quickly increase their speed, but must wait for their stamina to
            recover before boosting again. Crouching makes players invulnerable to horizontal damage, but they can't move and can still be hit from above.
            Holding crouch on a slope slides you down it, faster than you can run. Pound onto a slope to turn the fall into speed.
          </p>
          <div className={styles.controls}>
            <ControlList title="Controls (Keyboard)" controls={KEYBOARD} />
            <ControlList title="Controls (Controller)" controls={CONTROLLER} />
          </div>
        </main>
      </div>
    );
  }
}

export default Instructions;
