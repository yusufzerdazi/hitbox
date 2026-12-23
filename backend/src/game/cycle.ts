import GameMode from './gameMode';

interface Round {
    mode: typeof GameMode;
    map: string;
}

// Every game mode on every map it can be played on, one round of each, then over
// again. Modes take turns, each on the map that has come up least so far, so all
// the modes and maps show up early on.
class Cycle {
    rounds: Round[];
    number: number;

    // `first` is the round to start from, counting from 1.
    constructor(modes: (typeof GameMode)[], map?: string, first: number = 1){
        const maps = modes.map(mode => mode.levels().map(l => l.name));
        const onMap = maps.map(names => names.filter(n => n.toLowerCase() == map?.toLowerCase()));
        const left = onMap.some(names => names.length > 0) ? onMap : maps;

        const seen = new Map<string, number>();
        const timesSeen = (name: string) => seen.get(name) || 0;
        this.rounds = [];
        while(left.some(names => names.length > 0)){
            left.forEach((names, i) => {
                if(names.length == 0) return;
                const fewest = Math.min(...names.map(timesSeen));
                const [name] = names.splice(names.findIndex(n => timesSeen(n) == fewest), 1);
                seen.set(name, timesSeen(name) + 1);
                this.rounds.push({ mode: modes[i], map: name });
            });
        }
        this.number = (first - 1) % this.rounds.length;
    }

    next(): Round {
        const round = this.rounds[this.number % this.rounds.length];
        this.number = this.number % this.rounds.length + 1;
        return round;
    }
}

export default Cycle;
