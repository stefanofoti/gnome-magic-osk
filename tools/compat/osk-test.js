// Test functions loaded with org.gnome.Shell.Eval into the headless test shell.
// Portable between GNOME Shell versions: taps go through a virtual touchscreen, not through the clicked signal of
// the keys (50 uses its own press/release). Each test returns {ok, info}; tests that wait store their result in
// globalThis.oskResult (read with a second Eval).
(() => {
    const {Clutter, GLib} = imports.gi;
    const seat = global.stage.context.get_backend().get_default_seat();
    globalThis._oskTouchDev ??= seat.create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const dev = globalThis._oskTouchDev;
    const wait = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        r();
        return GLib.SOURCE_REMOVE;
    }));
    const kb = () => Main.keyboard._keyboard;
    const ext = () => Main.extensionManager.lookup('gnome-magic-osk@stefanofoti.github.io');
    const keysOf = page => page?.get_children().filter(c => c.keyButton) ?? [];
    const level = () => Object.entries(kb()._layers).find(([, p]) => p === kb()._currentPage)?.[0];
    const find = name => keysOf(kb()._currentPage).find(k =>
        k.keyButton.get_label?.() === name || k._icon?.icon_name === `${name}-symbolic`);
    const center = name => {
        const b = find(name)?.keyButton;
        if (!b)
            return null;
        const [x, y] = b.get_transformed_position(), [w, h] = b.get_transformed_size();
        return [x + w / 2, y + h / 2];
    };
    // a different slot for each tap: if a release were lost, Mutter does not find the slot taken
    // (an assertion in meta_seat_impl_acquire_touch_state, which ends the shell)
    let slot = 0;
    const nextSlot = () => (slot = (slot + 1) % 8);
    const ensureOpen = async () => {
        if (!Main.keyboard.visible) {
            Main.keyboard.open(Main.layoutManager.primaryIndex);
            await wait(1200);
        }
    };
    const tap = async (name, holdMs = 60) => {
        await ensureOpen();
        const c = center(name);
        if (!c)
            throw new Error(`key ${name} not found in level ${level()}`);
        const t = () => GLib.get_monotonic_time();
        const s = nextSlot();
        dev.notify_touch_down(t(), s, ...c);
        await wait(holdMs);
        dev.notify_touch_up(t(), s);
        await wait(250);
    };
    // destroying a focused entry leaves Clutter 51 with an input focus on freed memory: the next request of the
    // surrounding text could crash the shell
    const destroyEntry = entry => {
        global.stage.set_key_focus(null);
        entry.destroy();
    };
    /** key presses seen by the shell while fn runs */
    const pressed = async fn => {
        const seen = [];
        const id = global.stage.connect('captured-event', (_a, ev) => {
            if (ev.type() === Clutter.EventType.KEY_PRESS)
                seen.push(ev.get_key_symbol());
            return Clutter.EVENT_PROPAGATE;
        });
        try {
            await fn();
            await wait(200);
        } finally {
            global.stage.disconnect(id);
        }
        return seen;
    };
    // field with the hints of the app: _contentHint in GNOME 50 (keys with _press), _contentHints in 51
    const hintsField = () => typeof Object.getPrototypeOf(find('osk-delete'))._press === 'function'
        ? '_contentHint' : '_contentHints';
    // here the virtual touchscreen turns touch mode on, which keeps the keyboard even with the system key off:
    // destroy it and create it again as KeyboardManager would
    const destroyKeyboard = () => {
        kb()?.destroy();
        Main.keyboard._keyboard = null;
    };

    const run = fn => {
        globalThis.oskResult = null;
        fn().then(r => {
            globalThis.oskResult = r;
        }).catch(e => {
            globalThis.oskResult = {ok: false, info: `error: ${e.message}`};
        });
        return 'started';
    };

    // result on one line without quotes, easy to read from the output of gdbus: PASS|FAIL, tab, details
    // no backslashes in this file: gdbus interprets the escape sequences of the code it receives
    const TAB = String.fromCharCode(9);
    const clean = text => [...String(text)].map(c => '"`'.includes(c) || c.charCodeAt(0) < 32 ||
        c.charCodeAt(0) === 39 || c.charCodeAt(0) === 92 ? ' ' : c).join('');
    globalThis.oskFmt = r => {
        if (!r)
            return `FAIL${TAB}no result`;
        return `${r.ok ? 'PASS' : 'FAIL'}${TAB}${clean(r.info)}`;
    };
    globalThis.oskTry = fn => {
        try {
            return oskFmt(fn());
        } catch (e) {
            return oskFmt({ok: false, info: `error: ${e.message}`});
        }
    };

    globalThis.oskTest = {
        state() {
            const e = ext();
            const s = e?.stateObj;
            const active = s?._active?.map(a => a[0]) ?? [];
            const off = Object.entries(s?._features ?? {}).filter(([, v]) => !v).map(([n]) => n);
            return {ok: e?.state === 1 && off.length === 0,
                info: `state ${e?.state}; active ${active.length}: ${active.join(', ')}; disabled: ${off.join(', ') || 'none'}`};
        },

        open() {
            Main.keyboard.open(Main.layoutManager.primaryIndex);
            return 'ok';
        },

        defaults() {
            // a new installation: four rows, suggestion bar shown, 0.40 of the height for five rows
            const s = ext().stateObj.getSettings();
            const rows = kb()._currentPage.getRatio()[1];
            const bar = kb()._suggestions.visible;
            const barHeight = kb()._suggestions.height;
            const full = Main.layoutManager.keyboardMonitor.height * 0.4;
            const expected = Math.round(barHeight + (full - barHeight) * 4 / 5);
            return {ok: rows === 4 && bar && s.get_double('height-landscape') === 0.4 && Math.abs(kb().height - expected) <= 1,
                info: `rows ${rows}, suggestion bar ${bar}, keyboard ${kb().height} px, expected ${expected}`};
        },

        layout() {
            const names = Object.keys(kb()?._layers ?? {});
            const labels = keysOf(kb()._layers.default).map(k => k.keyButton.get_label?.()).filter(Boolean);
            const ok = names.join() === 'default,shift,caps,opt,opt+shift' && labels.includes('Esc') && labels.includes('Canc');
            return {ok, info: `levels ${names.join(', ')}; ${keysOf(kb()._layers.default).length} keys in the base level`};
        },

        geometry() {
            const keys = keysOf(kb()._currentPage).filter(k => k.mapped);
            const rows = {};
            for (const k of keys) {
                const [x, y] = k.get_transformed_position();
                const yy = Math.round(y);
                rows[yy] = Math.max(rows[yy] ?? 0, Math.round(x + k.width));
            }
            const edges = [...new Set(Object.values(rows))];
            const q = find('q');
            const ratio = q ? q.keyButton.width / q.keyButton.height : 0;
            const m = Main.layoutManager.keyboardMonitor;
            return {ok: edges.length === 1 && ratio >= 1.4,
                info: `monitor ${m.width}×${m.height}, keyboard ${Math.round(kb().height)} px, right edges ${edges.join('/')}, letter ${q?.keyButton.width}×${q?.keyButton.height} (${ratio.toFixed(2)})`};
        },

        hints() {
            let hints = 0, labels = 0;
            for (const k of keysOf(kb()._layers.default)) {
                if (!k._icon && k.keyButton.get_child && !(k.keyButton.get_child() instanceof Clutter.Text))
                    hints++;
                if (k.keyButton.has_style_class_name('gnome-magic-osk-label'))
                    labels++;
            }
            return {ok: hints >= 15 && labels >= 5, info: `${hints} hints, ${labels} text labels in the base level`};
        },

        shift: () => run(async () => {
            await tap('osk-shift');
            const l1 = level();
            const hl = kb()._currentPage.shiftKeys?.map(k => k.keyButton.has_style_pseudo_class('latched')) ?? [];
            await tap('A');
            await wait(300);
            const l2 = level();
            return {ok: l1 === 'shift' && hl.every(Boolean) && l2 === 'default',
                info: `after Shift ${l1}, highlighted ${hl.join('/')}; after A ${l2}`};
        }),

        symbols: () => run(async () => {
            // ?123: digits in a grid; the page of F1-F12 does not add Shift, its Shift key does, and not to letters
            await tap('?123');
            const at = d => center(d).map(Math.round);
            const rows = ['789', '456', '123'].map(r => [...r].map(at));
            const grid = rows.every(r => r.every(([x, y], i) => x === rows[0][i][0] && y === r[0][1])) &&
                at('0')[0] === rows[0][1][0] && at('0')[1] > rows[2][0][1];
            await tap('F1-12');
            const page = level();
            const S = Clutter.KEY_Shift_L, F5 = Clutter.KEY_F5;
            const plain = await pressed(() => tap('F5'));
            const shifted = await pressed(async () => {
                await tap('osk-shift');
                await tap('F5');
            });
            await tap('osk-shift');
            const on = kb()._modifiers.size;
            await tap('ABC');
            const left = kb()._modifiers.size;
            return {ok: grid && page === 'opt+shift' && plain.includes(F5) && !plain.includes(S) &&
                shifted.includes(F5) && shifted.includes(S) && on === 1 && left === 0 && level() === 'default',
                info: `digits aligned ${grid}; F5 ${plain.includes(F5)}, with Shift ${plain.includes(S)}; after Shift ${shifted.includes(S)}; modifiers ${on}, in the letters ${left}`};
        }),

        capsLock: () => run(async () => {
            await tap('osk-caps-lock');
            const l1 = level();
            await tap('A');
            await wait(300);
            const l2 = level();
            await tap('osk-caps-lock');
            const l3 = level();
            return {ok: l1 === 'caps' && l2 === 'caps' && l3 === 'default', info: `${l1} → after A ${l2} → ${l3}`};
        }),

        lock: () => run(async () => {
            await tap('Ctrl');
            await tap('Ctrl');
            // GNOME 50.0-50.1: _modifierKeys is a Map used as an object, the keys are properties (hooks.js)
            const ctrl = () => kb()._modifierKeys.get('0xffe3') ?? kb()._modifierKeys['0xffe3'] ?? [];
            const locked = ctrl().some(k => k.keyButton.has_style_class_name('gnome-magic-osk-locked'));
            await tap('go-previous');
            const kept = [...kb()._modifiers].length;
            await tap('Ctrl');
            const after = [...kb()._modifiers].length;
            return {ok: locked && kept === 1 && after === 0,
                info: `locked ${locked}, modifiers after ← ${kept}, after unlocking ${after}`};
        }),

        superTap: () => run(async () => {
            // GNOME may show the overview at startup: check that the tap changes its state
            await ensureOpen();
            const before = Main.overview.visible;
            await tap('view-app-grid');
            let now = before;
            for (let i = 0; i < 30 && now === before; i++) {
                await wait(100);
                now = Main.overview.visible;
            }
            if (Main.overview.visible)
                Main.overview.hide();
            await wait(800);
            return {ok: now !== before, info: `overview ${before ? 'open' : 'closed'} before, ${now ? 'open' : 'closed'} after the tap`};
        }),

        repeat: () => run(async () => {
            await ensureOpen();
            const c = center('go-previous');
            let events = 0;
            const id = global.stage.connect('captured-event', (_a, ev) => {
                if (ev.type() === Clutter.EventType.KEY_PRESS && ev.get_key_symbol() === Clutter.KEY_Left)
                    events++;
                return Clutter.EVENT_PROPAGATE;
            });
            const t = () => GLib.get_monotonic_time();
            const s = nextSlot();
            dev.notify_touch_down(t(), s, ...c);
            await wait(2000);
            dev.notify_touch_up(t(), s);
            await wait(400);
            global.stage.disconnect(id);
            return {ok: events > 5, info: `← held for 2 s: ${events} key events seen by the shell`};
        }),

        lettersReturn: () => run(async () => {
            // ?123: symbol and space go back to the letters; not after a digit, nor with the setting off
            const got = [];
            const type = async (...keys) => {
                kb()._setActiveLevel('default');
                await tap('?123');
                for (const k of keys)
                    await tap(k);
                got.push(level());
            };
            const s = ext().stateObj.getSettings();
            await type('?', ' ');
            await type('?', '!');
            await type('1', '+', ' ');
            await type(' ');
            s.set_boolean('symbols-return', false);
            await type('?', ' ');
            s.reset('symbols-return');
            kb()._setActiveLevel('default');
            return {ok: got.join() === 'default,opt,opt,opt,opt',
                info: `? and space ${got[0]}, no space ${got[1]}, after a digit ${got[2]}, space alone ${got[3]}, setting off ${got[4]}`};
        }),

        spaceCursor: () => run(async () => {
            // sliding on space sends arrows and no space, with Shift they select; a tap is a space; held it repeats
            await ensureOpen();
            const t = () => GLib.get_monotonic_time();
            const got = [];
            const ctrl = kb()._keyboardController;
            ctrl.commit = function (str, ...rest) {
                got.push(str);
                return Object.getPrototypeOf(this).commit.call(this, str, ...rest);
            };
            const count = (seen, k) => seen.filter(x => x === k).length;
            const slide = dx => pressed(async () => {
                const s = nextSlot();
                const [x, y] = center(' ');
                dev.notify_touch_down(t(), s, x, y);
                await wait(40);
                for (let i = 1; i <= 10; i++) {
                    dev.notify_touch_motion(t(), s, x + dx * i / 10, y);
                    await wait(20);
                }
                await wait(700);                 // finger still: neither long press nor repetition
                dev.notify_touch_up(t(), s);
            });
            const L = Clutter.KEY_Left, R = Clutter.KEY_Right, S = Clutter.KEY_Shift_L;
            const left = await slide(-200), right = await slide(200);
            await tap('osk-shift');
            const shifted = await slide(-200);
            const back = level();
            await tap('Ctrl');
            const ctrled = await slide(-200);
            const mods = kb()._modifiers.size;
            const spaces = got.length;
            await tap(' ');
            const typed = got.length - spaces;
            const held = count(await pressed(() => tap(' ', 1500)), Clutter.KEY_space);
            const settings = ext().stateObj.getSettings();
            settings.set_boolean('space-cursor', false);
            const off = count(await slide(-200), L);
            settings.reset('space-cursor');
            delete ctrl.commit;
            const n = [count(left, L), count(right, R), count(shifted, L), count(shifted, S), count(ctrled, L), count(ctrled, Clutter.KEY_Control_L)];
            return {ok: n[0] >= 6 && n[1] === n[0] && n[2] === n[0] && n[3] === n[0] && n[4] === n[0] && n[5] === n[0] && mods === 0 && !left.includes(R) && spaces === 0 &&
                typed === 1 && held > 3 && off === 0 && back === 'default',
                info: `200 px: ← ${n[0]}, → ${n[1]}, with Shift ${n[2]}/${n[3]} then ${back}, with Ctrl ${n[4]}/${n[5]} then ${mods} modifiers; spaces while sliding ${spaces}, tap ${typed}, held ${held}; setting off ${off}`};
        }),

        superLong: () => run(async () => {
            // long press on Super: still latched after the release (in 50 the release arrives anyway)
            await ensureOpen();
            await tap('view-app-grid', 1200);
            await wait(300);
            const mods = [...kb()._modifiers].map(String);
            const ov = Main.overview.visible;
            if (mods.length)
                await tap('view-app-grid');      // turned off with a tap
            const after = [...kb()._modifiers].length;
            return {ok: mods.includes('0xffeb') && after === 0,
                info: `after the long press modifiers ${mods.join(',') || 'none'}, overview ${ov ? 'open' : 'closed'}; after a tap ${after}`};
        }),

        variants: () => run(async () => {
            // long press on e, finger moved to the second variant (é), release: é is inserted
            await ensureOpen();
            const key = find('e');
            const c = center('e');
            // without an active field commit produces no key events: record the calls to commit
            const got = [];
            const ctrl = kb()._keyboardController;
            ctrl.commit = function (str, ...rest) {
                got.push(str);
                return Object.getPrototypeOf(this).commit.call(this, str, ...rest);
            };
            const t = () => GLib.get_monotonic_time();
            const s = nextSlot();
            dev.notify_touch_down(t(), s, ...c);
            await wait(1200);
            const subkeys = key._menu?.box?.get_children?.() ?? key._extendedKeyboard?.get_children?.() ?? [];
            const second = subkeys[1];
            let target = null;
            if (second) {
                const [x, y] = second.get_transformed_position(), [w, h] = second.get_transformed_size();
                target = [x + w / 2, y + h / 2];
                dev.notify_touch_motion(t(), s, ...target);
                await wait(300);
            }
            const preselected = subkeys.findIndex(b => b.has_style_class_name('gnome-magic-osk-preselected'));
            dev.notify_touch_up(t(), s);
            await wait(600);
            delete ctrl.commit;
            const popupOpen = key._menu?.isOpen ?? key._boxPointer?.visible ?? false;
            return {ok: got.join('') === 'é' && preselected === 1 && !popupOpen,
                info: `${subkeys.length} variants, no. ${preselected + 1} highlighted, inserted: ${got.join('') || 'nothing'}, popup ${popupOpen ? 'open' : 'closed'}`};
        }),

        variantsRebuild: () => run(async () => {
            // keys rebuilt while the finger holds the variants popup open: nothing keeps following destroyed keys
            await ensureOpen();
            const variants = ext().stateObj._active.find(x => x[0] === 'variants')[1];
            const t = () => GLib.get_monotonic_time();
            const s = nextSlot();
            const c = center('e');
            dev.notify_touch_down(t(), s, ...c);
            await wait(1200);
            const before = !!variants._tracking;
            kb()._updateLayout('us', Clutter.InputContentPurpose.NORMAL);
            const after = !!variants._tracking;
            await wait(300);
            dev.notify_touch_motion(t(), s, c[0] + 5, c[1]);
            await wait(100);
            dev.notify_touch_up(t(), s);
            await wait(300);
            kb()._setActiveLevel('default');
            return {ok: before && !after && !variants._tracking, info: `followed before ${before}, after the rebuild ${after}`};
        }),

        userLayout: () => run(async () => {
            // an invalid layout does not remove the keyboard; the folder is monitored even if it did not exist
            const dir = GLib.build_filenamev([GLib.get_user_data_dir(), 'gnome-magic-osk', 'layouts']);
            const file = GLib.build_filenamev([dir, 'gnome-magic-osk-it.json']);
            const row = strings => Array.from({length: 10}, () => ({strings}));
            const layout = strings => JSON.stringify({levels: [{level: 'default', mode: 'default',
                rows: [row(strings), row(['b']), row(['c']), row(['d'])]}]});
            const count = () => keysOf(kb()?._layers?.default).length;
            await ensureOpen();
            const full = count();
            GLib.file_set_contents(file, layout(['a']));
            await wait(1500);
            const mine = count();
            GLib.file_set_contents(file, layout('a'));
            await wait(1500);
            const broken = count();
            destroyKeyboard();
            Main.keyboard._syncEnabled();
            await wait(1500);
            const recreated = count();
            GLib.unlink(file);
            await wait(1500);
            return {ok: mine === 40 && broken === full && recreated === full,
                info: `keys: built-in ${full}, user ${mine}, invalid ${broken}, keyboard recreated ${recreated}`};
        }),

        usLayout: () => run(async () => {
            // choice of the layout: us and back to the default
            await ensureOpen();
            const s = ext().stateObj.getSettings();
            const labels = () => keysOf(kb()._layers.default).map(k => k.keyButton.get_label?.());
            const at2 = () => keysOf(kb()._layers.shift)[2].keyButton.get_label();
            s.set_string('fixed-layout-name', 'gnome-magic-osk-us');
            await wait(1000);
            const us = labels().includes('Del') && at2() === '@';
            // every other built-in layout loads in the shell: its Delete key has the label of the language
            const loaded = [];
            for (const [id, label] of [['de', 'Entf'], ['es', 'Supr'], ['pt', 'Del'], ['fr', 'Suppr']]) {
                s.set_string('fixed-layout-name', `gnome-magic-osk-${id}`);
                await wait(1000);
                if (labels().includes(label))
                    loaded.push(id);
            }
            s.reset('fixed-layout-name');
            await wait(1000);
            return {ok: us && loaded.join() === 'de,es,pt,fr' && labels().includes('Canc'),
                info: `us ${us}, loaded ${loaded}, it again ${labels().includes('Canc')}`};
        }),

        autoLayout: () => run(async () => {
            // automatic choice: from the first input source, without changing when the active one does
            await ensureOpen();
            const sources = new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.input-sources'});
            const set = async (...ids) => {
                sources.set_value('sources', new GLib.Variant('a(ss)', ids.map(id => ['xkb', id])));
                await wait(1500);
                const labels = keysOf(kb()._layers.default).map(k => k.keyButton.get_label?.());
                return labels.includes('Canc') ? 'it' : labels.includes('Entf') ? 'de' : 'us';
            };
            const got = [await set('de', 'it'), await set('it', 'us')];
            return {ok: got.join() === 'de,it', info: `de first ${got[0]}, it first ${got[1]}`};
        }),

        numberRow: () => run(async () => {
            // number-row off: four rows, keys as high as before, digits with a long press; then back
            await ensureOpen();
            const s = ext().stateObj.getSettings();
            const size = () => [Math.round(kb().height), Math.round(find('q').keyButton.height), kb()._currentPage.getRatio()[1]];
            const before = size();
            s.set_boolean('number-row', false);
            await wait(1200);
            const after = size();
            const labels = find('e').keyButton.get_child().get_children().map(l => l.text).join('');
            const got = [];
            const ctrl = kb()._keyboardController;
            ctrl.commit = function (str, ...rest) {
                got.push(str);
                return Object.getPrototypeOf(this).commit.call(this, str, ...rest);
            };
            await tap('q', 1200);
            await tap('e', 1200);
            delete ctrl.commit;
            await tap('?123');
            const keypad = center('0')[0] === center('2')[0] && !!find('osk-hide');
            kb()._setActiveLevel('default');
            s.set_boolean('number-row', true);
            await wait(1200);
            const back = size();
            return {ok: after[2] === 4 && Math.abs(after[1] - before[1]) <= 2 && after[0] < before[0] * 0.85 &&
                labels === 'e3è' && got.join('') === '13' && keypad && back.join() === before.join(),
                info: `keyboard, key and rows ${before.join('/')} → ${after.join('/')} → ${back.join('/')}; hints of e ${labels}; held q and e: ${got.join(' ')}; keypad ${keypad}`};
        }),

        numericField: () => run(async () => {
            // numeric fields open ?123; the user can leave it; other fields go back to the letters
            await ensureOpen();
            const im = Main.inputMethod;
            const P = Clutter.InputContentPurpose, H = Clutter.InputContentHintFlags;
            const got = [];
            const step = async fn => {
                await fn();
                await wait(300);
                got.push(level());
            };
            await step(() => (im.content_purpose = P.NUMBER));
            await step(() => tap('ABC'));
            await step(() => tap('q'));
            await step(async () => {
                Main.keyboard.close();
                await wait(800);
                await ensureOpen();
            });
            await step(() => (im.content_purpose = P.NORMAL));
            await step(() => (im.content_hints = H.HIDDEN_TEXT | H.SENSITIVE_DATA));    // PIN
            await step(() => (im.content_hints = H.NONE));
            await step(() => (im.content_purpose = P.PASSWORD));
            im.content_purpose = P.NORMAL;
            const s = ext().stateObj.getSettings();
            s.set_boolean('numeric-symbols', false);
            await step(() => (im.content_purpose = P.NUMBER));
            s.reset('numeric-symbols');
            im.content_purpose = P.NORMAL;
            return {ok: got.join() === 'opt,default,default,opt,default,opt,default,default,default',
                info: `number ${got[0]}, ABC ${got[1]}, q ${got[2]}, reopened ${got[3]}, text ${got[4]}, PIN ${got[5]}, text ${got[6]}, password ${got[7]}, setting off ${got[8]}`};
        }),

        lockScreen: () => run(async () => {
            // unlock-dialog session mode: the extension stays on, the handlers that follow the input are disconnected
            const feature = name => ext().stateObj._active.find(a => a[0] === name)[1];
            const s = ext().stateObj.getSettings();
            s.set_boolean('chrome-osk-fix', true);
            await wait(200);
            const state = () => `${feature('autoCaps')._signalIds.length}/${feature('chromeOskFix')._capturedId ? 1 : 0}`;
            const before = state();
            Main.sessionMode.pushMode('unlock-dialog');
            await wait(500);
            const enabled = ext().state === 1;
            const locked = state();
            // symbols typed on the unlock screen leave no trace in letters-return.js
            const letters = feature('lettersReturn');
            let flags = 'no keyboard';
            if (kb()) {
                kb()._setActiveLevel('opt');
                await kb()._keyboardController.commit('?');
                flags = `${letters._symbol}/${letters._digit}`;
                kb()._setActiveLevel('default');
            }
            Main.sessionMode.popMode('unlock-dialog');
            await wait(1000);
            const after = state();
            s.reset('chrome-osk-fix');
            return {ok: enabled && before === '2/1' && locked === '0/0' && after === '2/1' && flags === 'false/false',
                info: `enabled ${enabled}; signals ${before}, locked ${locked}, unlocked ${after}; symbol/digit remembered ${flags}`};
        }),

        lockFieldChange: () => run(async () => {
            // the lock goes away when the field changes (upstream calls _updateKeys)
            await ensureOpen();
            kb()._toggleModifier('0xffe3');
            kb()._toggleModifier('0xffe3');
            const before = kb()._modifiers.size;
            kb()._updateKeys();
            return {ok: before === 1 && kb()._modifiers.size === 0, info: `modifiers ${before} → ${kb()._modifiers.size}`};
        }),

        backspaceCaps: () => run(async () => {
            // after "Ci" and ⌫, in a field that has not reported its text yet, Shift does not come back
            await ensureOpen();
            const im = Main.inputMethod;
            // without a field of an app no hints arrive: set them on the keyboard
            const field = hintsField();
            const before = kb()[field];
            kb()[field] = before | Clutter.InputContentHintFlags.AUTO_CAPITALIZATION;
            await kb()._keyboardController.commit('C');
            kb()._updateLevelFromHints(true);
            im.vfunc_set_surrounding('C', 1, 1);    // the app reports its text: it is not a "blind" app
            await wait(300);
            await tap('i');
            im.vfunc_set_surrounding('Ci', 2, 2);
            await wait(300);
            await tap('osk-delete');
            const typed = ext().stateObj._active.find(a => a[0] === 'autoCaps')[1]._typed;
            im.vfunc_set_surrounding('', 0, 0);     // late empty reply, like Chrome
            await wait(500);
            const after = level();
            kb()[field] = before;
            kb()._setActiveLevel('default');
            return {ok: after === 'default' && typed.endsWith('C'), info: `after C, i, ⌫: level ${after}, last remembered ${typed.slice(-1)}`};
        }),

        privateText: () => run(async () => {
            // nothing is kept of a password, and a space after a symbol does not change page
            await ensureOpen();
            const caps = () => ext().stateObj._active.find(a => a[0] === 'autoCaps')[1];
            const im = Main.inputMethod;
            im.content_purpose = Clutter.InputContentPurpose.PASSWORD;
            await kb()._keyboardController.commit('secret');
            const secret = caps()._typed;
            const letters = ext().stateObj._active.find(a => a[0] === 'lettersReturn')[1];
            kb()._setActiveLevel('opt');
            await kb()._keyboardController.commit('?');
            const flags = `${letters._symbol}/${letters._digit}`;
            await kb()._keyboardController.commit(' ');
            const page = level();
            kb()._setActiveLevel('default');
            im.content_purpose = Clutter.InputContentPurpose.NORMAL;
            // PIN field, as Mutter delivers it
            im.content_hints = Clutter.InputContentHintFlags.HIDDEN_TEXT | Clutter.InputContentHintFlags.SENSITIVE_DATA;
            await kb()._keyboardController.commit('1234');
            const pin = caps()._typed;
            im.content_hints = Clutter.InputContentHintFlags.NONE;
            await kb()._keyboardController.commit('ab');
            const normal = caps()._typed;
            return {ok: secret === '' && pin === '' && normal.endsWith('ab') && flags === 'false/false' && page === 'opt',
                info: `symbol/digit remembered ${flags}, page after ? and space ${page}; remembered after the password ${secret.length}, after the PIN ${pin.length}, after the text ${normal.length}`};
        }),

        shiftCommit: () => run(async () => {
            // a character typed in the shift level in a text field (input method path, falling back to key
            // events) does not bring a Shift along; Tab does
            await ensureOpen();
            const St = imports.gi.St;
            const entry = new St.Entry({width: 200, height: 40});
            Main.layoutManager.addChrome(entry);
            entry.grab_key_focus();
            await wait(1500);
            await ensureOpen();
            const seen = [];
            const id = global.stage.connect('captured-event', (_a, ev) => {
                if (ev.type() === Clutter.EventType.KEY_PRESS)
                    seen.push(ev.get_key_symbol());
                return Clutter.EVENT_PROPAGATE;
            });
            kb()._setActiveLevel('shift');
            const focused = !!Main.inputMethod.currentFocus;
            await kb()._keyboardController.commit('A');
            await wait(500);
            const forChar = seen.filter(k => k === Clutter.KEY_Shift_L).length;
            const keys = seen.length;
            seen.length = 0;
            kb()._setActiveLevel('shift');
            kb()._setLatched(false);                // as a tap on Shift
            kb()._keyboardController.keyvalPress(Clutter.KEY_Tab);
            kb()._keyboardController.keyvalRelease(Clutter.KEY_Tab);
            await wait(500);
            const forTab = seen.filter(k => k === Clutter.KEY_Shift_L).length;
            global.stage.disconnect(id);
            destroyEntry(entry);
            return {ok: focused && forChar === 0 && forTab === 1,
                info: `active field ${focused}; events for A ${keys}, of which Shift ${forChar}; Shift for Tab ${forTab}`};
        }),

        autoShift: () => run(async () => {
            // after an automatic capital Enter is sent alone; after a tap on Shift arrows get Shift
            await ensureOpen();
            const im = Main.inputMethod;
            const seen = [];
            const id = global.stage.connect('captured-event', (_a, ev) => {
                if (ev.type() === Clutter.EventType.KEY_PRESS)
                    seen.push(ev.get_key_symbol());
                return Clutter.EVENT_PROPAGATE;
            });
            kb()._setActiveLevel('default');
            im.content_hints = Clutter.InputContentHintFlags.AUTO_CAPITALIZATION;
            await wait(200);
            im.vfunc_set_surrounding('Hello.', 6, 6);
            await wait(200);
            const auto = level();
            await tap('osk-enter');
            const enter = seen.splice(0);
            im.content_hints = Clutter.InputContentHintFlags.NONE;
            kb()._setActiveLevel('default');
            await tap('osk-shift');
            await tap('go-previous');
            const arrow = seen.splice(0);
            global.stage.disconnect(id);
            const S = Clutter.KEY_Shift_L;
            return {ok: auto === 'shift' && enter.includes(Clutter.KEY_Return) && !enter.includes(S) &&
                arrow.includes(S) && arrow.includes(Clutter.KEY_Left),
                info: `automatic level ${auto}; Shift with Enter ${enter.includes(S)}, with ← after a tap on Shift ${arrow.includes(S)}`};
        }),

        deleteHold: () => run(async () => {
            // ⌫ held deletes until the finger is lifted, alone and with Ctrl
            const entry = new imports.gi.St.Entry({width: 400, height: 40, text: 'word '.repeat(100)});
            Main.layoutManager.addChrome(entry);
            entry.grab_key_focus();
            await wait(1200);
            await ensureOpen();
            const full = entry.text.length;
            await tap('osk-delete', 1500);
            const released = entry.text.length;
            await wait(1200);
            const later = entry.text.length;
            destroyEntry(entry);
            await wait(300);
            await ensureOpen();
            let events = 0;
            const id = global.stage.connect('captured-event', (_a, ev) => {
                if (ev.type() === Clutter.EventType.KEY_PRESS && ev.get_key_symbol() === Clutter.KEY_BackSpace)
                    events++;
                return Clutter.EVENT_PROPAGATE;
            });
            await tap('Ctrl');
            await tap('osk-delete', 1500);
            const during = events;
            await wait(1000);
            global.stage.disconnect(id);
            const mods = kb()._modifiers.size;
            return {ok: released < full && later === released && during > 1 && events === during && mods === 0,
                info: `characters ${full} → ${released} at release → ${later}; Ctrl+⌫ ${during} events, ${events - during} after release, modifiers ${mods}`};
        }),

        deleteSelection: () => run(async () => {
            // ⌫ deletes the selection even if the text reported by the app is old: cursor at the start, no selection
            const entry = new imports.gi.St.Entry({width: 400, height: 40, text: 'hello world'});
            Main.layoutManager.addChrome(entry);
            entry.grab_key_focus();
            await wait(1200);
            await ensureOpen();
            const outcome = {};
            for (const [name, hold] of [['tap', 60], ['hold', 900]]) {
                entry.text = 'hello world';
                entry.clutter_text.set_selection(0, -1);
                await wait(200);
                Main.inputMethod.vfunc_set_surrounding('hello world', 0, 0);
                await tap('osk-delete', hold);
                outcome[name] = entry.text.length;
            }
            // without a selection a tap deletes one character, and Shift is not added to ⌫
            entry.text = 'hello world';
            entry.clutter_text.set_selection(-1, -1);
            await wait(200);
            await tap('osk-shift');
            const keys = await pressed(() => tap('osk-delete'));
            const left = entry.text;
            destroyEntry(entry);
            await wait(300);
            return {ok: outcome.tap === 0 && outcome.hold === 0 && left === 'hello worl' &&
                !keys.includes(Clutter.KEY_Shift_L),
                info: `characters left: tap ${outcome.tap}, hold ${outcome.hold}; without selection ${left}; Shift ${keys.includes(Clutter.KEY_Shift_L)}`};
        }),

        suggestions: () => run(async () => {
            // the height of the bar does not depend on what it contains, nor do the keyboard and the keys
            await ensureOpen();
            const s = ext().stateObj.getSettings();
            const M = Main.keyboard;
            const states = {
                empty: () => M.resetSuggestions(),
                words: () => ['hello', 'help', 'Ågypt'].forEach(w => M.addSuggestion(w, () => {})),
                hidden: () => M.setSuggestionsVisible(false),
                emoji: () => {
                    M.resetSuggestions();
                    ['😀', 'नमस्ते', '你好'].forEach(w => M.addSuggestion(w, () => {}));
                },
                cleared: () => M.resetSuggestions(),
            };
            const seen = [];
            s.set_boolean('show-suggestions', true);
            for (const height of [0.4, 0.2]) {       // the second is below the minimum: the content decides
                s.set_double('height-landscape', height);
                await wait(500);
                const sizes = new Set();
                for (const fn of Object.values(states)) {
                    fn();
                    M.open(Main.layoutManager.primaryIndex);     // a field that gets the focus: new layout
                    await wait(250);
                    const q = find('q').keyButton;
                    sizes.add([kb()._suggestions.height, kb().height, Math.round(q.get_transformed_position()[1]), q.height]
                        .map(Math.round).join('/'));
                }
                seen.push([...sizes]);
            }
            s.reset('show-suggestions');
            s.reset('height-landscape');
            await wait(500);
            return {ok: seen.every(sizes => sizes.length === 1),
                info: `bar/keyboard/position of q/height of q: ${seen.map(x => x.join(' ')).join('; low keyboard: ')}`};
        }),

        suggestionsStyle: () => run(async () => {
            // text size changed with the keyboard open: the bar follows it, without opening the keyboard again
            await ensureOpen();
            const s = ext().stateObj.getSettings();
            const desktop = new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
            const measure = async () => {
                await wait(700);
                const bar = kb()._suggestions;
                return [Math.round(bar.height), Math.ceil(bar.get_first_child().get_preferred_height(-1)[1])];
            };
            try {
                s.set_boolean('show-suggestions', true);
                await wait(300);
                Main.keyboard.resetSuggestions();
                Main.keyboard.addSuggestion('hello', () => {});
                const [before] = await measure();
                desktop.set_double('text-scaling-factor', 1.5);
                const [large, word] = await measure();
                desktop.reset('text-scaling-factor');
                const [after] = await measure();
                return {ok: large > before && large >= word && after === before,
                    info: `bar ${before} → ${large} (word ${word}) → ${after} px`};
            } finally {
                desktop.reset('text-scaling-factor');
                Main.keyboard.resetSuggestions();
                s.reset('show-suggestions');
                await wait(500);
            }
        }),

        completion: () => run(async () => {
            // the IBus engine does not start here: a fake IBusManager.setCompletionEnabled that takes time, like the
            // real one, and has typing-booster records the calls and the state
            await ensureOpen();
            const e = ext().stateObj;
            const s = e.getSettings();
            const {getIBusManager} = await import('resource:///org/gnome/shell/misc/ibusManager.js');
            const manager = getIBusManager();
            const controller = () => kb()._keyboardController;
            const seen = [], bad = [];
            let state = false;
            const expect = async (step, on) => {
                await wait(400);
                const ok = state === on && !!controller()._oskCompletionEnabled === on;
                seen.push(`${step} ${state ? 'on' : 'off'}`);
                if (!ok)
                    bad.push(`${step}: manager ${state}, controller ${controller()._oskCompletionEnabled}`);
            };
            const reopen = async () => {
                Main.keyboard.close();
                await wait(500);
                Main.keyboard.open(Main.layoutManager.primaryIndex);
            };
            manager.setCompletionEnabled = async enabled => {
                if (state !== enabled) {
                    state = enabled;
                    await wait(50);
                }
                return state;
            };
            try {
                s.set_boolean('show-suggestions', false);
                await reopen();
                await expect('bar off', false);
                s.set_boolean('show-suggestions', true);
                await expect('turned on while open', true);
                s.set_boolean('show-suggestions', false);
                await expect('turned off while open', false);
                for (const on of [true, false, true])
                    s.set_boolean('show-suggestions', on);
                await expect('quick changes', true);
                Main.keyboard.close();
                await expect('closed', false);
                Main.keyboard.open(Main.layoutManager.primaryIndex);
                await expect('bar on', true);
                e.disable();
                await expect('disabled with the bar on', true);
                e.enable();
                await expect('enabled with the bar on', true);
                s.set_boolean('show-suggestions', false);
                await expect('off again', false);
                e.disable();
                await expect('extension disabled', true);
                e.enable();
                await expect('enabled', false);
                e.disable();
                e.enable();
                await expect('disabled and enabled at once', false);
                e.disable();
                await reopen();
                e.enable();                  // the call of upstream is still in progress
                await expect('enabled while opening', false);
                destroyKeyboard();
                Main.keyboard._syncEnabled();
                await wait(1000);
                await ensureOpen();
                await expect('keyboard recreated', false);
            } finally {
                delete manager.setCompletionEnabled;
                s.reset('show-suggestions');
                await wait(500);
            }
            return {ok: bad.length === 0, info: bad.length ? bad.join('; ') : seen.join(', ')};
        }),

        destroyHeld: () => run(async () => {
            // keyboard destroyed while Ctrl+⌫ is held (a physical keyboard is attached): the key is released first
            await ensureOpen();
            const modifiers = ext().stateObj._active.find(a => a[0] === 'modifiers')[1];
            kb()._toggleModifier('0xffe3');
            kb()._keyboardController.toggleDelete(true);
            const held = !!modifiers._held;
            destroyKeyboard();
            const left = !!modifiers._held;
            Main.keyboard._syncEnabled();
            await wait(1000);
            await ensureOpen();
            Main.keyboard.close();
            await wait(500);
            await ensureOpen();
            return {ok: held && !left, info: `held before ${held}, after the destruction ${left}`};
        }),

        lateKeyboard: () => run(async () => {
            // extension enabled without a keyboard: the hooks are checked again when it is created
            // direct disable and enable, without waiting: nobody recreates the keyboard in between
            const s = ext().stateObj;
            s.disable();
            destroyKeyboard();
            s.enable();
            const watching = !!s._watcher;
            if (!kb())
                Main.keyboard._syncEnabled();
            await wait(2000);
            const off = Object.entries(s._features).filter(([, ok]) => !ok).map(([n]) => n);
            return {ok: watching && !!kb() && s._rechecked === true && off.length === 0 && s._active.length === 21,
                info: `waiting for the keyboard ${watching}, checked again ${s._rechecked === true}, active ${s._active.length}, disabled ${off.length}`};
        }),

        /** wrapped methods left (must be 0 after disabling) */
        wrapped() {
            const k = kb();
            const protos = [['Keyboard', Object.getPrototypeOf(k)],
                ['KeyboardController', Object.getPrototypeOf(k._keyboardController)],
                ['Key', Object.getPrototypeOf(keysOf(k._layers.default)[0])]];
            const list = [];
            for (const [n, p] of protos) {
                for (const m of Object.getOwnPropertyNames(p)) {
                    try {
                        if (typeof p[m] === 'function' && new RegExp(['self', 'original[.]'].join('|')).test(p[m].toString()))
                            list.push(`${n}.${m}`);
                    } catch {}
                }
            }
            return {ok: true, info: list.length, list};
        },
    };
    return 'ok';
})()
