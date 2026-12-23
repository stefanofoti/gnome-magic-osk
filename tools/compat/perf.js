// Performance measurements loaded with org.gnome.Shell.Eval after the tests of osk-test.js.
// Two kinds of rows:
// - check: counts that do not depend on the CPU and must not get worse: no setRatio with the level already active, a
//   single stylesheet and a single rebuild for several settings changed together… They count as tests (PASS/FAIL);
// - time: microseconds per call, only indicative (they depend on the machine): they go into timings.tsv.
// The settings touched are put back; at the end the extension is disabled for a comparison with the GNOME keyboard
// and enabled again.
// Usage: oskPerf.start(), then oskPerf.done; rows with oskPerf.row(i) (tab-separated fields).
// No backslashes in this file: gdbus interprets the escape sequences of the code it receives.
(() => {
    const {Clutter, GLib, St} = imports.gi;
    const UUID = 'gnome-magic-osk@stefanofoti.github.io';
    const TAB = String.fromCharCode(9);
    const clean = text => [...String(text)].map(c => '"`'.includes(c) || c.charCodeAt(0) < 32 ||
        c.charCodeAt(0) === 39 || c.charCodeAt(0) === 92 ? ' ' : c).join('');
    const wait = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        r();
        return GLib.SOURCE_REMOVE;
    }));
    const now = () => GLib.get_monotonic_time();
    /** microseconds per call of fn(i), over n calls */
    const perCall = (n, fn) => {
        const t = now();
        for (let i = 0; i < n; i++)
            fn(i);
        return (now() - t) / n;
    };
    const us = v => `${v.toFixed(1)} µs`;
    const ensureOpen = async () => {
        if (!Main.keyboard.visible) {
            Main.keyboard.open(Main.layoutManager.primaryIndex);
            await wait(1200);
        }
        return Main.keyboard._keyboard;
    };
    const countActors = actor => {
        let n = 1;
        for (const child of actor.get_children())
            n += countActors(child);
        return n;
    };
    const allKeys = kb => Object.values(kb._layers).flatMap(page => page.get_children());

    globalThis.oskPerf = {
        rows: [],
        done: false,

        check(name, ok, info) {
            this.rows.push(['check', name, ok ? 'PASS' : 'FAIL', info]);
        },

        time(name, value) {
            this.rows.push(['time', name, value]);
        },

        row(i) {
            const r = this.rows[i];
            return r ? r.map(clean).join(TAB) : '';
        },

        start() {
            this.rows = [];
            this.done = false;
            this._run().catch(e => this.check('Performance measurements', false, `error: ${e.message}`))
                .finally(() => {
                    this.done = true;
                });
            return 'started';
        },

        async _run() {
            const settings = Main.extensionManager.lookup(UUID)?.stateObj?._settings;
            if (!settings)
                throw new Error('extension not active');
            let kb = await ensureOpen();
            if (!kb)
                throw new Error('no keyboard');

            // 1. _setActiveLevel: with the level already active (several times per key) and with a page change
            const aspect = kb._aspectContainer;
            let ratios = 0;
            aspect.setRatio = function (...args) {
                ratios++;
                return Object.getPrototypeOf(this).setRatio.apply(this, args);
            };
            try {
                kb._setActiveLevel('default');
                await wait(100);
                ratios = 0;
                const same = perCall(500, () => kb._setActiveLevel('default'));
                this.check('Level already active: no relayout', ratios === 0, `setRatio ${ratios} over 500 calls`);
                this.time('_setActiveLevel, level already active', us(same));
                ratios = 0;
                const change = perCall(200, i => kb._setActiveLevel(i % 2 ? 'default' : 'shift'));
                this.time('_setActiveLevel, page change', `${us(change)} (setRatio ${ratios} over 200)`);
                kb._setActiveLevel('default');
                this.time('_updateLevelFromHints after a key', us(perCall(500, () => kb._updateLevelFromHints(true))));
                this.time('actors in the default page / in the keyboard',
                    `${countActors(kb._layers.default)} / ${countActors(kb)}`);
            } finally {
                delete aspect.setRatio;
            }

            // 2. Caps Lock highlighted only in the caps level
            const capsKeys = page => page.get_children().filter(k =>
                k._icon?.icon_name === 'osk-caps-lock-symbolic' && !(page.shiftKeys ?? []).includes(k));
            const latched = () => Object.values(kb._layers).flatMap(capsKeys)
                .filter(k => k.keyButton.has_style_pseudo_class('latched')).length;
            kb._setActiveLevel('caps');
            const inCaps = latched();
            kb._setActiveLevel('default');
            const inDefault = latched();
            this.check('Caps Lock highlighted only in caps', inCaps > 0 && inDefault === 0,
                `in caps ${inCaps}, in default ${inDefault}`);

            // 3. Highlighted digits: right classes, and focus changes that do not go through all the keys
            const im = Main.inputMethod;
            const P = Clutter.InputContentPurpose, H = Clutter.InputContentHintFlags;
            const numeric = () => allKeys(kb).filter(k => k.keyButton?.has_style_class_name('gnome-magic-osk-numeric')).length;
            const numericWas = settings.get_boolean('numeric-hint');
            settings.set_boolean('numeric-hint', true);
            try {
                im.content_purpose = P.DIGITS;
                const on = numeric();
                const hints = perCall(200, i => {
                    im.content_hints = i % 2 ? H.NONE : H.SPELLCHECK;
                });
                const kept = numeric();
                const toggle = perCall(100, i => {
                    im.content_purpose = i % 2 ? P.NUMBER : P.NORMAL;
                });
                im.content_purpose = P.NORMAL;
                const off = numeric();
                this.check('Digits highlighted in numeric fields', on > 0 && kept === on && off === 0,
                    `digits in a numeric field ${on}, after 200 notifications ${kept}, in a normal field ${off}`);
                this.time('hints notification in a numeric field', us(hints));
                this.time('alternating numeric / normal purpose', us(toggle));
            } finally {
                im.content_hints = H.NONE;
                im.content_purpose = P.NORMAL;
                settings.set_boolean('numeric-hint', numericWas);
            }

            // 4. Style: a single sheet for several quick changes (each sheet recomputes the style of the whole shell)
            const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
            let loads = 0;
            theme.load_stylesheet = function (file) {
                loads++;
                return Object.getPrototypeOf(this).load_stylesheet.call(this, file);
            };
            const gap = settings.get_int('key-gap');
            try {
                const t = now();
                for (let i = 1; i <= 6; i++)
                    settings.set_int('key-gap', (gap + i) % 9);
                const handlers = (now() - t) / 1000;
                await wait(500);
                this.check('Style: one sheet for 6 quick changes', loads === 1, `sheets loaded ${loads}`);
                this.time('6 key-gap changes, time in the handlers', `${handlers.toFixed(1)} ms`);
            } finally {
                delete theme.load_stylesheet;
                settings.set_int('key-gap', gap);
                await wait(500);
            }

            // 5. Layout: a single rebuild for several settings changed together (like Restore)
            let builds = 0;
            kb._updateLayout = function (...args) {
                builds++;
                return Object.getPrototypeOf(this)._updateLayout.apply(this, args);
            };
            const dir = settings.get_string('user-layouts-dir');
            const fixed = settings.get_boolean('fixed-layout');
            try {
                const t = now();
                settings.set_string('user-layouts-dir', '/tmp/osk-perf-no-folder');
                settings.set_boolean('fixed-layout', !fixed);
                settings.set_boolean('fixed-layout', fixed);
                settings.set_string('user-layouts-dir', dir);
                const handlers = (now() - t) / 1000;
                await wait(800);
                this.check('Layout: one rebuild for 4 changes together', builds === 1, `rebuilds ${builds}`);
                this.time('4 layout changes, time in the handlers', `${handlers.toFixed(1)} ms`);
            } finally {
                delete kb._updateLayout;
            }

            // 6. Height: applied once after several changes, then restored
            const key = Main.layoutManager.keyboardMonitor.width > Main.layoutManager.keyboardMonitor.height
                ? 'height-landscape' : 'height-portrait';
            const was = settings.get_double(key);
            const target = was < 0.45 ? was + 0.05 : was - 0.05;
            const h0 = kb.height;
            const t = now();
            for (let i = 1; i <= 5; i++)
                settings.set_double(key, was + (target - was) * i / 5);
            const handlers = (now() - t) / 1000;
            await wait(500);
            const h1 = kb.height;
            settings.set_double(key, was);
            await wait(500);
            this.check('Height: applied after 5 changes and restored', h1 !== h0 && kb.height === h0,
                `${h0} → ${h1} → ${kb.height} px`);
            this.time('5 height changes, time in the handlers', `${handlers.toFixed(1)} ms`);

            // 7. Comparison with the GNOME keyboard (system layout: other keys, only indicative)
            Main.extensionManager.disableExtension(UUID);
            await wait(1500);
            kb = await ensureOpen();
            if (kb?._layers?.shift) {
                this.time('without the extension: _setActiveLevel, level already active',
                    us(perCall(500, () => kb._setActiveLevel('default'))));
                this.time('without the extension: _setActiveLevel, page change',
                    us(perCall(200, i => kb._setActiveLevel(i % 2 ? 'default' : 'shift'))));
            }
            Main.extensionManager.enableExtension(UUID);
            await wait(1500);
        },
    };
})();
