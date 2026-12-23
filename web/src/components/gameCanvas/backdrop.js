import Theme from './backdrop/theme';
import Sky from './backdrop/sky';
import Land from './backdrop/land';
import Clouds from './backdrop/clouds';
import Sea from './backdrop/sea';
import Fish from './backdrop/fish';
import Weather from './backdrop/weather';
import { WATER_Y } from './constants';
import Utils from '../../utils';

// Everything behind and below the level: islands and sea, or the surface of the
// moon (`space` fades from one to the other). All of it follows or wraps round the
// camera, so it looks the same however far a match runs.
class Backdrop {
    constructor(scene){
        this.theme = new Theme();
        this.time = { value: 0 };
        this.water = { value: -WATER_Y };
        const shared = {
            uTime: this.time,
            uSpace: this.theme.space,
            uWater: this.water,          // height of the surface
            haze: this.theme.colours.haze
        };
        this.sky = new Sky(scene, shared, this.theme);
        this.land = new Land(scene, shared, this.theme, Utils.isMobile());
        this.clouds = new Clouds(scene, shared, this.theme);
        this.sea = new Sea(scene, shared, this.theme);
        this.fish = new Fish(scene, shared, this.theme);
        this.weather = new Weather(scene, shared, Utils.isMobile());
    }

    update(frame){
        this.time.value = frame.time;
        this.water.value = -frame.waterY;
        this.theme.update(frame.level, frame.dt);
        const space = this.theme.space.value;
        this.sky.update(frame, space);
        this.land.update(frame, space);
        this.clouds.update(frame, space);
        this.sea.update(frame);
        this.fish.update(frame, this.sea.front, Math.max(space, this.theme.glow));
        this.weather.update(frame, this.theme.name);
    }

    dispose(){
        [this.sky, this.land, this.clouds, this.sea, this.fish, this.weather].forEach(part => part.dispose());
    }
}

export default Backdrop;
