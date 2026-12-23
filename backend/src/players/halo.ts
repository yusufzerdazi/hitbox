import Orb from './orb';

// The halo in Tag while nobody has it.
class Halo extends Orb {
    constructor(){
        super();
        this.type = "halo";
        this.clientId = "halo";
        this.highest = 250;
    }
}

export default Halo;
