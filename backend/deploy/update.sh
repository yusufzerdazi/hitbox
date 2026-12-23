#!/bin/bash
# Keeps the game server on the Raspberry Pi up to date with master. Cron runs it every
# couple of minutes:
#
#   */2 * * * * /home/yusuf/Code/hitbox/backend/deploy/update.sh
#
# When master has moved and something in backend/ changed, it builds the new version next
# to the running one, swaps them and restarts. If the build fails the old one carries on;
# if the new one doesn't answer, the old one is put back. A commit that failed isn't tried
# again until there's a newer one, or ~/.hitbox/failed is deleted.
#
# What it did is in ~/.hitbox/update.log.

export PATH=/usr/local/bin:/usr/bin:/bin
BACKEND=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
STATE=$HOME/.hitbox
BRANCH=master
PORT=2567
WAIT=${HITBOX_WAIT:-10}         # seconds the new version gets to settle, or fall over

say() { echo "$(date '+%F %T') $*"; }

fail() {
    say "FAILED: $*"
    echo "$new" > "$STATE/failed"
    exit 1
}

restart() {
    # 9>&- so that pm2, if this is what starts it, doesn't hang on to the lock.
    pm2 restart hitbox > /dev/null 2>&1 9>&- || pm2 start build/index.js --name hitbox > /dev/null 9>&- || return 1
    sleep "$WAIT"
    # Any answer will do, twice, in case it's going round in circles.
    curl -s -m 5 -o /dev/null "http://localhost:$PORT/" && sleep 3 && curl -s -m 5 -o /dev/null "http://localhost:$PORT/"
}

swap_back() {
    [ -d build.old ] && rm -rf build && mv build.old build
    [ -d node_modules.old ] && rm -rf node_modules && mv node_modules.old node_modules
}

main() {
    mkdir -p "$STATE"
    exec 9> "$STATE/lock"
    flock -n 9 || exit 0
    cd "$BACKEND" || exit 1

    # Offline is nothing to write home about.
    git fetch -q origin "$BRANCH" 2> /dev/null || exit 0
    new=$(git rev-parse "origin/$BRANCH")
    old=$(cat "$STATE/deployed" 2> /dev/null)
    [ "$new" = "$old" ] && exit 0
    [ "$new" = "$(cat "$STATE/failed" 2> /dev/null)" ] && exit 0

    exec >> "$STATE/update.log" 2>&1 < /dev/null
    say "Updating to $(git log -1 --format='%h %s' "$new")"
    git merge -q --ff-only "$new" || fail "couldn't fast-forward; are there local changes?"

    if [ -n "$old" ] && git diff --quiet "$old" "$new" -- .; then
        echo "$new" > "$STATE/deployed"
        say "Nothing for the server in it"
        exit 0
    fi

    rm -rf build.new build.old node_modules.old
    if [ -z "$old" ] || [ ! -d node_modules ] || ! git diff --quiet "$old" "$new" -- package.json package-lock.json; then
        say "Installing packages"
        [ -d node_modules ] && mv node_modules node_modules.old
        nice -n 15 npm ci --no-audit --no-fund || { swap_back; fail "npm ci"; }
    fi
    nice -n 15 node_modules/.bin/tsc --outDir build.new || { rm -rf build.new; swap_back; fail "the build"; }

    [ -d build ] && mv build build.old
    mv build.new build
    if ! restart; then
        swap_back
        restart || say "The old version isn't answering either"
        fail "the new version didn't answer, so the old one is back"
    fi
    rm -rf build.old node_modules.old
    echo "$new" > "$STATE/deployed"
    rm -f "$STATE/failed"
    say "Running $(git log -1 --format=%h)"
}

# In one piece, because the update may replace this very file while it's running.
main
exit
