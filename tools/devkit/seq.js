// Timed sequences of taps on the keyboard (after tap.js). Defines globalThis.oskSeq(steps, ms = 150):
// each step is the name of a key (as in oskTap), or ['long', name] (long press: long-press signal), ['wait', ms],
// ['js', function]. After each step it logs the level and the active modifiers in globalThis.oskSeqLog, which can be
// read with tools/devkit/eval.sh 'JSON.stringify(oskSeqLog)'.
(() => {
    const {GLib} = imports.gi;
    const wait = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { r(); return GLib.SOURCE_REMOVE; }));
    globalThis.oskSeq = async (steps, ms = 150) => {
        const log = globalThis.oskSeqLog = [];
        for (const step of steps) {
            let what = step;
            if (Array.isArray(step) && step[0] === 'wait') {
                await wait(step[1]);
                continue;
            } else if (Array.isArray(step) && step[0] === 'long') {
                const k = oskFind(step[1]);
                k ? k.emit('long-press') : (what = `${step[1]}:?`);
            } else if (Array.isArray(step) && step[0] === 'js') {
                try { what = `js:${step[1]()}`; } catch (e) { what = `js!${e.message}`; }
            } else {
                what = oskTap(step)[0];
            }
            await wait(ms);
            log.push([String(what), oskState().level, oskState().mods.join('+')]);
        }
        log.push('end');
        return log;
    };
    return 'ok';
})()
