// Picks at random, leaning towards what hasn't come up for a while. What came up
// last time is never picked again straight away, unless there's nothing else.
class Recent {
    round: number = 0;
    lastSeen: Map<string, number> = new Map();

    pick<T extends { name: string }>(options: T[]): T {
        const weights = options.map(o => this.weight(o.name, options.length));
        const total = weights.reduce((sum, w) => sum + w, 0);
        let roll = Math.random() * total, i = 0;
        while(i < options.length - 1 && roll >= weights[i]) roll -= weights[i++];
        const picked = options[total > 0 ? i : 0];
        this.lastSeen.set(picked.name, ++this.round);
        return picked;
    }

    // Grows with every round it sits out, until it has missed about as many as there
    // are things to choose from. What hasn't been seen at all counts as that too.
    private weight(name: string, most: number){
        const missed = this.lastSeen.has(name) ? this.round - this.lastSeen.get(name) : most;
        return Math.min(missed, most) ** 2;
    }
}

export default Recent;
