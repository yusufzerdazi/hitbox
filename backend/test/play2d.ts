// Plays the main Hitbox game in headless Chrome: logs in anonymously (PlayFab is
// faked), joins a match, runs a scripted set of moves and captures a screenshot after each.
//
//   npx tsx test/play2d.ts --mode Tag --map Hills --out /some/dir \
//       --script "wait:500,shot:idle,d:600,shot:run,dd,shot:boost,jump,shot:air,s:400,shot:duck"
//
// Script steps:
//   wait:<ms>            do nothing
//   shot:<name>          save <out>/<name>.png
//   a:<ms> d:<ms> s:<ms> hold a key (left / right / crouch)
//   a+ a- d+ d- s+ s-    press / release without waiting
//   aa dd                double tap to boost
//   jump                 tap space (which also joins, when a controller is playing)
//   enter                tap enter (the keyboard leaves again)
//   zoom:<deltaY>        wheel (negative zooms in)
//   burst:<name>:<n>:<ms>  n screenshots spaced ms apart
//   eval:<js>            evaluate in the page and print (no commas)
//   pad:<button>:<ms>    hold a button on a pretend Xbox controller (see --pad)
//   stick:<x>            push its left stick, -1 to 1, and leave it there
//   pad2:<button>:<ms> stick2:<x>   the same on the second controller, and so on
//   unplug:<n> plug:<n>  take the nth controller away, or put it back
//   padinfo              print whether the page is still reading it, and how many messages
//                        the page has sent since the last time
//   click:<text>         click the first button whose text contains <text>
//
// Flags: --port (Chrome debugging port, use distinct ports for parallel runs),
// --pad <slot> plugs in a pretend controller, with slot 0 to 3 (--padheld: A is already
// held down when the page loads), --pads <n> plugs in that many, from that slot on,
// --size 1440x900, --spectate (don't log in), --url (default localhost:3000).
import { spawn } from "child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import http from "http";
import WebSocket from "ws";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DEFAULT_SCRIPT = "wait:1500,shot:idle,d:500,shot:run,dd,wait:60,shot:boost,jump,wait:150,shot:air,wait:900,s:350,shot:duck,wait:500,shot:end";

const args = process.argv.slice(2);
const flag = (name: string, fallback: string = null) => {
    const i = args.indexOf("--" + name);
    return i >= 0 ? args[i + 1] : fallback;
};
const PORT = parseInt(flag("port", "9340"), 10);
const OUT = flag("out", join(tmpdir(), "hitbox-play"));
const [WIDTH, HEIGHT] = flag("size", "1440x900").split("x").map(Number);
const SPECTATE = args.includes("--spectate");
const PADS = parseInt(flag("pads", "1"), 10);
const PAD = flag("pad", PADS > 1 ? "0" : null);
// What the page sees instead of a real controller.
const pretendPads = (slot: number, count: number, held: boolean) => `(() => {
    const names = ["A","B","X","Y","LB","RB","LT","RT","Back","Start","LS","RS","Up","Down","Left","Right"];
    const make = index => ({ id: "Xbox pretend", index, connected: true, mapping: "standard", timestamp: 1, axes: [0, 0, 0, 0],
        buttons: names.map((n, i) => ({ pressed: ${held} && i === 0, touched: false, value: ${held} && i === 0 ? 1 : 0 })) });
    const pads = [null, null, null, null];
    const all = Array.from({ length: ${count} }, (_, i) => pads[${slot} + i] = make(${slot} + i));
    // Something else that calls itself a controller, as some headsets and keyboards do.
    if(${slot}) pads[0] = { id: "Something else", index: 0, connected: true, mapping: "", timestamp: 1, axes: [0, 0], buttons: [] };
    window.testPad = { reads: 0, sent: 0,
        press: (name, down, which = 0) => { const pad = all[which], b = pad.buttons[names.indexOf(name)]; b.pressed = down; b.value = down ? 1 : 0; pad.timestamp++; },
        stick: (x, which = 0) => { const pad = all[which]; pad.axes[0] = x; pad.timestamp++; },
        plug: (which, there) => { const pad = all[which]; pads[pad.index] = there ? pad : null; } };
    navigator.getGamepads = () => { testPad.reads++; return pads; };
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function(...args){ testPad.sent++; return send.apply(this, args); };
})()`;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const KEYS: { [k: string]: { windowsVirtualKeyCode: number, code: string, key: string } } = {
    a: { windowsVirtualKeyCode: 65, code: "KeyA", key: "a" },
    d: { windowsVirtualKeyCode: 68, code: "KeyD", key: "d" },
    s: { windowsVirtualKeyCode: 83, code: "KeyS", key: "s" },
    jump: { windowsVirtualKeyCode: 32, code: "Space", key: " " },
    enter: { windowsVirtualKeyCode: 13, code: "Enter", key: "Enter" },
};

function getJson(path: string): Promise<any> {
    return new Promise((resolve, reject) => {
        http.get({ host: "localhost", port: PORT, path }, res => {
            let data = "";
            res.on("data", c => data += c);
            res.on("end", () => { try { resolve(JSON.parse(data)); } catch (e) { reject(e); } });
        }).on("error", reject);
    });
}

async function main(){
    mkdirSync(OUT, { recursive: true });
    const profile = mkdtempSync(join(tmpdir(), "hitbox-chrome-"));
    const chrome = spawn(CHROME, [
        "--headless=new", "--enable-unsafe-swiftshader", "--use-angle=" + flag("angle", "metal"),
        `--window-size=${WIDTH},${HEIGHT}`, `--remote-debugging-port=${PORT}`,
        "--no-first-run", "--mute-audio", "--autoplay-policy=no-user-gesture-required",
        "--user-data-dir=" + profile, "about:blank"
    ], { stdio: "ignore" });

    try {
        let page: any;
        for(let i = 0; i < 40 && !page; i++){
            await sleep(250);
            try { page = (await getJson("/json")).find((t: any) => t.type === "page"); } catch (e) { }
        }
        if(!page) throw new Error("no page target");

        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise(r => ws.on("open", r));
        let nextId = 1;
        const pending = new Map<number, (v: any) => void>();
        const problems = new Map<string, number>();
        ws.on("message", (raw: any) => {
            const m = JSON.parse(raw.toString());
            if(m.method === "Fetch.requestPaused") answerPlayFab(m.params);
            if(m.id && pending.has(m.id)){
                pending.get(m.id)(m);
                pending.delete(m.id);
            }
            let problem: string;
            if(m.method === "Runtime.exceptionThrown"){
                const d = m.params.exceptionDetails;
                problem = "EXCEPTION " + (d.exception?.description || d.text).slice(0, 600);
            } else if(m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)){
                problem = m.params.type.toUpperCase() + " " + m.params.args.map((a: any) => a.value ?? a.description ?? "").join(" ").slice(0, 400);
            }
            if(problem) problems.set(problem, (problems.get(problem) || 0) + 1);
        });
        const send = (method: string, params: any = {}) => new Promise<any>(resolve => {
            const id = nextId++;
            pending.set(id, resolve);
            ws.send(JSON.stringify({ id, method, params }));
        });
        // Logging in for real would create a new account in the live PlayFab
        // title on every run (and soon hit its rate limit), so answer locally.
        const answerPlayFab = ({ requestId, request }: any) => {
            const call = new URL(request.url).pathname.split("/").pop();
            const data: { [call: string]: any } = {
                LoginWithCustomID: { PlayFabId: "PLAYTEST", SessionTicket: "PLAYTEST-ticket" },
                GetPlayerProfile: { PlayerProfile: { PlayerId: "PLAYTEST" } },
                GetPlayerStatistics: { Statistics: [] },
                GetLeaderboard: { Leaderboard: [] },
            };
            send("Fetch.fulfillRequest", {
                requestId,
                responseCode: 200,
                responseHeaders: [
                    { name: "Content-Type", value: "application/json" },
                    { name: "Access-Control-Allow-Origin", value: "*" },
                    { name: "Access-Control-Allow-Headers", value: request.headers["Access-Control-Request-Headers"] || "*" },
                ],
                body: Buffer.from(JSON.stringify({ code: 200, status: "OK", data: data[call] || {} })).toString("base64"),
            });
        };
        const evaluate = async (expression: string) => {
            const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
            return r.result?.exceptionDetails ? "threw: " + r.result.exceptionDetails.exception?.description : r.result?.result?.value;
        };
        const click = (text: string) => evaluate(`(() => {
            const b = [...document.querySelectorAll('button')].find(b => b.textContent.toLowerCase().includes(${JSON.stringify(text.toLowerCase())}));
            if(b) b.click();
            return !!b;
        })()`);
        const waitFor = async (text: string, ms = 25000) => {
            for(const end = Date.now() + ms; Date.now() < end; await sleep(200)){
                if(await click(text)) return true;
            }
            return false;
        };
        const shoot = async (name: string) => {
            const shot = await send("Page.captureScreenshot", { format: "png" });
            const file = join(OUT, name + ".png");
            writeFileSync(file, Buffer.from(shot.result.data, "base64"));
            console.log("saved " + file);
        };
        const key = (type: string, k: string) => send("Input.dispatchKeyEvent", { type, ...KEYS[k] });
        const tap = async (k: string, ms = 40) => { await key("keyDown", k); await sleep(ms); await key("keyUp", k); };

        await send("Page.enable");
        await send("Runtime.enable");
        await send("Fetch.enable", { patterns: [{ urlPattern: "*playfabapi.com*" }] });
        await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });

        if(PAD !== null) await send("Page.addScriptToEvaluateOnNewDocument", { source: pretendPads(Number(PAD), PADS, args.includes("--padheld")) });
        const url = new URL(flag("url", "http://localhost:3000/"));
        if(flag("mode")) url.searchParams.set("gameMode", flag("mode"));
        if(flag("map")) url.searchParams.set("map", flag("map"));
        // A private room keeps parallel runs out of each other's matches.
        url.searchParams.set("room", flag("room", "play-" + PORT + "-" + Date.now()));
        await send("Page.navigate", { url: url.toString() });

        if(!SPECTATE){
            if(!await waitFor("play anonymously")) console.log("no login button");
            if(!await waitFor("join game")) console.log("no join button (login failed?)");
        }
        await sleep(2500);

        for(const step of flag("script", DEFAULT_SCRIPT).split(",").map(s => s.trim()).filter(Boolean)){
            const [op, a, b, c] = step.split(":");
            if(op === "wait") await sleep(Number(a));
            else if(op === "shot") await shoot(a);
            else if(op === "burst") for(let i = 0; i < Number(b); i++){ await shoot(`${a}-${i + 1}`); await sleep(Number(c)); }
            else if(op === "zoom") await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: WIDTH / 2, y: HEIGHT / 2, deltaX: 0, deltaY: Number(a) });
            else if(op === "eval") console.log("eval:", await evaluate(step.slice(5)));
            else if(/^pad\d?$/.test(op)){
                const which = Number(op.slice(3) || 1) - 1;
                await evaluate(`testPad.press("${a}", true, ${which})`);
                await sleep(Number(b));
                await evaluate(`testPad.press("${a}", false, ${which})`);
            }
            else if(/^stick\d?$/.test(op)) await evaluate(`testPad.stick(${Number(a)}, ${Number(op.slice(5) || 1) - 1})`);
            else if(op === "plug" || op === "unplug") await evaluate(`testPad.plug(${Number(a) - 1}, ${op === "plug"})`);
            else if(op === "padinfo"){
                await evaluate("testPad.reads = testPad.sent = 0");
                await sleep(Number(a) || 500);
                console.log("pad:", await evaluate("(testPad.reads ? 'being read' : 'NOT being read') + ' and ' + testPad.sent + ' messages sent'"));
            }
            else if(op === "click") console.log("click " + a + ":", await click(a));
            else if(op === "jump" || op === "enter") await tap(op, 60);
            else if(op === "aa" || op === "dd"){ await tap(op[0]); await sleep(50); await tap(op[0], 120); }
            else if(/^[ads][+-]$/.test(op)) await key(op[1] === "+" ? "keyDown" : "keyUp", op[0]);
            else if(/^[ads]$/.test(op)) await tap(op, Number(a));
            else console.log("unknown step: " + step);
        }

        console.log("fps:", await evaluate(`new Promise(done => {
            let n = 0; const t0 = performance.now();
            const f = () => { n++; performance.now() - t0 < 2000 ? requestAnimationFrame(f) : done(Math.round(n / 2)); };
            requestAnimationFrame(f);
        })`));
        problems.forEach((count, text) => console.log(`[x${count}] ${text}`));
        ws.close();
    } finally {
        const closed = new Promise(r => chrome.on("exit", r));
        chrome.kill();
        await Promise.race([closed, sleep(3000)]);
        try { rmSync(profile, { recursive: true, force: true }); } catch (e) { }
    }
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
