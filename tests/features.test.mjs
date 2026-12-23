import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate} from 'node:timers';
import './clutter-setup.mjs';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Keyboard} from 'resource:///org/gnome/shell/ui/keyboard.js';
import {Hooks, priv} from '../hooks.js';
import {Backspace} from '../features/backspace.js';
import {Modifiers} from '../features/modifiers.js';
import {AutoCaps} from '../features/auto-caps.js';
import {ChromeOskFix} from '../features/chrome-osk-fix.js';
import {Completion} from '../features/completion.js';
import {LettersReturn} from '../features/letters-return.js';
import {letterHints} from '../features/labels.js';
import {pendingSteps} from '../features/space-cursor.js';
import {automaticLayout, compactLayout} from '../features/layout-choice.js';

/** Fake keyboard with a controller that, like upstream, waits for the input method and falls back to key events. */
function fakeKeyboard() {
    const sent = [];
    class Controller {
        async commit(str) {
            await null;
            for (const ch of str) {
                this.keyvalPress(ch.codePointAt(0));
                this.keyvalRelease(ch.codePointAt(0));
            }
        }

        keyvalPress(k) {
            sent.push(k);
        }

        keyvalRelease() {}

        toggleDelete() {}

        destroy() {}
    }
    Object.assign(Keyboard.prototype, {
        _setActiveLevel(name) {
            this._currentPage = this._layers[name];
        }, _setLatched() {}, close() {}, _updateLevelFromHints() {}, _disableAllModifiers() {},
    });
    const kb = Object.assign(new Keyboard(), {
        _keyboardController: new Controller(), _focusTracker: {}, _modifiers: new Set(),
        _layers: {default: {}, shift: {shiftKeys: [{setLatched() {}}]}, opt: {}, 'opt+shift': {}},
    });
    kb._currentPage = kb._layers.shift;
    Main.keyboard._keyboard = kb;
    return {kb, sent, controller: kb._keyboardController};
}

test('characters from commit do not get Shift, special keys do', async () => {
    const {kb, sent, controller} = fakeKeyboard();
    const feature = new Modifiers(new Hooks(), {});
    feature.enable();
    kb._setLatched(false);                  // the user tapped Shift
    await controller.commit('A');
    assert.deepEqual(sent, [0x41]);
    sent.length = 0;
    controller.keyvalPress(0xff09);
    controller.keyvalRelease(0xff09);
    assert.deepEqual(sent, [0xffe1, 0xff09]);
    feature.disable();
});

test('an automatic capital does not add Shift to special keys', () => {
    const {kb, sent, controller} = fakeKeyboard();
    const feature = new Modifiers(new Hooks(), {});
    feature.enable();
    kb._setActiveLevel('default');
    kb._setActiveLevel('shift');            // no _setLatched: auto-capitalization
    controller.keyvalPress(0xff0d);
    assert.deepEqual(sent, [0xff0d]);
    sent.length = 0;
    kb._setActiveLevel('default');
    kb._setActiveLevel('shift');
    kb._setLatched(false);                  // tap on Shift
    controller.keyvalPress(0xff51);
    assert.deepEqual(sent, [0xffe1, 0xff51]);
    feature.disable();
});

test('the page of F1-F12 is not Shift; the Shift modifier skips characters and letter levels', async () => {
    const {kb, sent, controller} = fakeKeyboard();
    const args = [];
    const {commit} = Object.getPrototypeOf(controller);
    Object.getPrototypeOf(controller).commit = function (str, mods) {
        args.push(mods?.size ?? 0);
        return commit.call(this, str);
    };
    kb._modifierKeys = new Map([['0xffe1', [{}]], ['0xffe3', [{}]]]);
    Object.assign(Keyboard.prototype, {
        _setActiveLevel(name) {
            this._modifiers.clear();
            this._currentPage = this._layers[name];
        }, _setModifierEnabled(k, on) {
            this._modifiers[on ? 'add' : 'delete'](k);
        }, _disableAllModifiers() {
            this._modifiers.clear();
        },
    });
    const feature = new Modifiers(new Hooks(), {});
    feature.enable();
    kb._setActiveLevel('opt+shift');
    kb._setLatched(false);                  // upstream, after any levelSwitch
    controller.keyvalPress(0xffc2);
    assert.deepEqual(sent.splice(0), [0xffc2]);
    kb._setModifierEnabled('0xffe1', true);
    controller.keyvalPress(0xffc2);
    controller.keyvalRelease(0xffc2);
    assert.deepEqual(sent.splice(0), ['0xffe1', 0xffc2]);
    kb._setModifierEnabled('0xffe1', true);
    await controller.commit('@', kb._modifiers);
    kb._setModifierEnabled('0xffe3', true);
    await controller.commit('@', kb._modifiers);
    assert.deepEqual(args, [0, 2]);
    kb._setActiveLevel('opt');
    assert.deepEqual([...kb._modifiers], ['0xffe1', '0xffe3']);
    kb._setActiveLevel('default');
    assert.deepEqual([...kb._modifiers], ['0xffe3']);
    feature.disable();
});

test('the hints are read in GNOME 50 (_contentHint) and 51 (_contentHints)', async () => {
    for (const field of ['_contentHint', '_contentHints']) {
        const {kb, controller} = fakeKeyboard();
        const feature = new AutoCaps(new Hooks(), {});
        feature.enable();
        kb[field] = Clutter.InputContentHintFlags.HIDDEN_TEXT;      // PIN field: normal purpose
        await controller.commit('1234');
        assert.equal(feature._typed, '', field);
        kb[field] = Clutter.InputContentHintFlags.AUTO_CAPITALIZATION;
        await controller.commit('a.');
        assert.equal(feature._localLevel(kb), 'shift', field);
        priv.withoutAutoCaps(kb, () => assert.equal(kb[field], 0, field));
        assert.equal(kb[field], Clutter.InputContentHintFlags.AUTO_CAPITALIZATION, field);
        feature.disable();
    }
});

test('the text of passwords and PINs is not kept', async () => {
    const {controller} = fakeKeyboard();
    Main.inputMethod.content_purpose = Clutter.InputContentPurpose.PASSWORD;
    const feature = new AutoCaps(new Hooks(), {});
    feature.enable();
    await controller.commit('secret');
    assert.equal(feature._typed, '');
    Main.inputMethod.content_purpose = Clutter.InputContentPurpose.NORMAL;
    await controller.commit('ab');
    assert.equal(feature._typed, 'ab');
    Main.sessionMode.isLocked = true;
    await controller.commit('c');
    assert.equal(feature._typed, 'ab');     // c is not recorded (the session signal, not sent here, clears the rest)
    Main.sessionMode.isLocked = false;
    feature.disable();
});

test('a really empty field clears what was typed', () => {
    fakeKeyboard();
    const feature = new AutoCaps(new Hooks(), {});
    Main.inputMethod.getSurroundingText = () => ['', 0];
    feature._typed = 'hello';
    feature._probe();
    assert.equal(feature._typed, '');
    feature._typed = 'x';
    feature._awaiting = true;             // app that does not report its text: _typed is needed
    feature._probe();
    assert.equal(feature._typed, 'x');
});

test('⌫ removes one character: auto-capitalization does not come back', () => {
    const {controller} = fakeKeyboard();
    const feature = new AutoCaps(new Hooks(), {});
    feature.enable();
    const type = str => (feature._typed += str);
    const backspace = () => {
        controller.toggleDelete(true);
        controller.toggleDelete(false);
    };
    type('He');
    backspace();
    assert.equal(feature._typed, 'H');
    backspace();
    assert.equal(feature._typed, '');       // everything back to upstream
    type('Hello');
    controller.toggleDelete(true);          // long press: toggleDelete(true) twice
    controller.toggleDelete(true);
    controller.toggleDelete(false);
    assert.equal(feature._typed, '');
    feature.disable();
});

test('nothing follows the input while the screen is locked', () => {
    fakeKeyboard();
    let updated;
    Object.assign(Main.sessionMode, {
        connectObject: (_signal, handler) => (updated = handler),
        disconnectObject() {},
    });
    const lock = locked => {
        Main.sessionMode.isLocked = locked;
        updated();
    };
    const caps = new AutoCaps(new Hooks(), {});
    caps.enable();
    assert.equal(caps._signalIds.length, 2);
    caps._typed = 'x';
    lock(true);
    assert.equal(caps._signalIds.length, 0);
    assert.equal(caps._typed, '');
    lock(false);
    assert.equal(caps._signalIds.length, 2);
    caps.disable();
    assert.equal(caps._signalIds.length, 0);

    global.stage = {connect: () => 7, disconnect() {}};
    const chrome = new ChromeOskFix(new Hooks(),
        {get_boolean: () => true, connectObject() {}, disconnectObject() {}});
    chrome.enable();
    assert.equal(chrome._capturedId, 7);
    lock(true);
    assert.equal(chrome._capturedId, 0);
    lock(false);
    assert.equal(chrome._capturedId, 7);
    chrome.disable();
    assert.equal(chrome._capturedId, 0);
});

test('the automatic layout follows the first input source', () => {
    for (const [xkbId, id] of [['it', 'it'], ['it+winkeys', 'it'], ['us', 'us'], ['de+nodeadkeys', 'de'],
        ['at', 'de'], ['ch', 'de'], ['ch+fr', 'fr'], ['latam', 'es'], ['br', 'pt'],
        ['fr+oss', 'fr'], ['ca', 'fr'], ['ca+eng', 'us'],
        ['gb', 'us'], [undefined, 'us']])
        assert.equal(automaticLayout(xkbId), `gnome-magic-osk-${id}`, xkbId);
});

test('the layout without the number row has -compact at the end, once', () => {
    assert.equal(compactLayout('gnome-magic-osk-it'), 'gnome-magic-osk-it-compact');
    assert.equal(compactLayout('mine-compact'), 'mine-compact');
});

test('hints of the letters: digit on the right and accent on the left, or the accent alone', () => {
    assert.deepEqual(letterHints('e', ['3', 'è', 'é']), ['3', 'è']);
    assert.deepEqual(letterHints('q', ['1']), ['1', null]);
    assert.deepEqual(letterHints('e', ['è', 'é']), ['è', null]);
    assert.deepEqual(letterHints('s', ['ß']), [null, null]);
    assert.deepEqual(letterHints('A', ['À']), ['À', null]);
});

test('the space bar sends one arrow per step, also when the finger goes back', () => {
    assert.equal(pendingSteps(49, 24, 0), 2);
    assert.equal(pendingSteps(49, 24, 2), 0);
    assert.equal(pendingSteps(-30, 24, 2), -3);
    assert.equal(pendingSteps(-20, 24, 0), 0);
});

test('a space after a symbol goes back to the letters, not after a digit or in a numeric field', async () => {
    const {kb, controller} = fakeKeyboard();
    kb._layers.caps = {};
    Main.inputMethod.content_hints = 0;
    const feature = new LettersReturn(new Hooks(), {get_boolean: () => true});
    feature.enable();
    const type = async (text, purpose = Clutter.InputContentPurpose.NORMAL) => {
        Main.inputMethod.content_purpose = purpose;
        kb._setActiveLevel('default');
        kb._setActiveLevel('opt');
        for (const ch of text)
            await controller.commit(ch);
        return kb._currentPage === kb._layers.default ? 'letters' : 'symbols';
    };
    assert.equal(await type('? '), 'letters');
    // a destroyed keyboard still changing level leaves the flags of the current one alone
    await type('?');
    const destroyed = Object.assign(new Keyboard(), {_layers: {default: {}}});
    destroyed._setActiveLevel('default');
    assert.equal(feature._symbol, true);
    assert.equal(await type('?'), 'symbols');
    assert.equal(await type(' '), 'symbols');
    assert.equal(await type('10 + '), 'symbols');
    assert.equal(await type('+ ', Clutter.InputContentPurpose.NUMBER), 'symbols');

    // passwords, PINs and the unlock screen: the page stays and nothing is remembered
    const unseen = async (text, purpose) => {
        assert.equal(await type(text, purpose), 'symbols');
        assert.deepEqual([feature._symbol, feature._digit], [false, false]);
    };
    await unseen('? ', Clutter.InputContentPurpose.PASSWORD);
    await unseen('?', Clutter.InputContentPurpose.PASSWORD);
    await unseen('1', Clutter.InputContentPurpose.PASSWORD);
    Main.inputMethod.content_hints = Clutter.InputContentHintFlags.HIDDEN_TEXT;
    await unseen('1?');
    Main.inputMethod.content_hints = 0;
    Main.sessionMode.isLocked = true;
    await unseen('1?');
    await unseen('? ');
    Main.sessionMode.isLocked = false;
    assert.equal(await type('? '), 'letters');
    feature.disable();
});

test('keyboard created after enable(), without modifiers.js: commit is restored', () => {
    const {kb, controller} = fakeKeyboard();
    const proto = Object.getPrototypeOf(controller);
    const {commit} = proto;
    Main.keyboard._keyboard = null;
    const features = [AutoCaps, LettersReturn].map(F => new F(new Hooks(), {get_boolean: () => true}));
    features.forEach(f => f.enable());
    Main.keyboard._keyboard = kb;
    kb._setActiveLevel('default');              // first build of the keys, then the hints
    kb._updateLevelFromHints(false);
    assert.notEqual(proto.commit, commit);
    features.reverse().forEach(f => f.disable());
    assert.equal(proto.commit, commit);
});

test('⌫ is a real BackSpace; upstream goes on only if held, once the selection is gone', () => {
    const {sent, controller} = fakeKeyboard();
    const upstream = [];
    Object.getPrototypeOf(controller).toggleDelete = enabled => upstream.push(enabled);
    let timer = null;
    const {timeout_add: add, source_remove: remove} = GLib;
    GLib.timeout_add = (_priority, _ms, fn) => {
        timer = fn;
        return 1;
    };
    GLib.source_remove = () => (timer = null);
    let selection = [0, 5];
    const {getSurroundingText} = Main.inputMethod;
    Main.inputMethod.getSurroundingText = () => ['hello', ...selection];
    const feature = new Backspace(new Hooks(), {});
    const modifiers = new Modifiers(new Hooks(), {});
    try {
        feature.enable();
        modifiers.enable();
        controller.toggleDelete(true);           // tap
        controller.toggleDelete(false);
        assert.deepEqual(sent, [0xff08]);
        assert.deepEqual(upstream, [false]);
        assert.equal(timer, null);

        controller.toggleDelete(true);           // long press
        assert.equal(timer(), GLib.SOURCE_CONTINUE);
        assert.deepEqual(upstream, [false]);     // the app still reports the selection
        selection = [0, 0];
        timer();
        assert.deepEqual(upstream, [false, true]);
        controller.toggleDelete(true);           // GNOME 50: again on release
        controller.toggleDelete(false);
        assert.deepEqual(sent, [0xff08, 0xff08]);
        assert.deepEqual(upstream, [false, true, false]);
    } finally {
        modifiers.disable();
        feature.disable();
        Object.assign(GLib, {timeout_add: add, source_remove: remove});
        Main.inputMethod.getSurroundingText = getSurroundingText;
    }
});

/** Keyboard, controller and IBusManager as upstream, with typing-booster and an engine that takes time to change. */
function fakeCompletion() {
    const {kb, controller} = fakeKeyboard();
    const proto = Object.getPrototypeOf(controller);
    const ibus = {engine: 'xkb', pre: null, on: false};
    const setEngine = async name => {
        await new Promise(resolve => setImmediate(resolve));
        ibus.engine = name;                  // the signal of IBus comes before the reply
        await new Promise(resolve => setImmediate(resolve));
    };
    const setCompletionEnabled = async enabled => {
        if (enabled && ibus.engine !== 'xkb')
            return false;
        if (ibus.on === enabled)
            return enabled;
        ibus.on = enabled;
        if (enabled) {
            ibus.pre = ibus.engine;
            await setEngine('booster');
        } else if (ibus.pre) {
            await setEngine(ibus.pre);
            ibus.pre = null;
        }
        return ibus.on;
    };
    const calls = [];
    proto.setOskCompletion = async function (enabled) {
        calls.push(enabled);
        if (this._oskCompletionEnabled === enabled)
            return;
        this._oskCompletionEnabled = await setCompletionEnabled(enabled);
    };
    Object.assign(Keyboard.prototype, {
        open() {
            this._keyboardRequested = true;
            this._keyboardController.setOskCompletion(true);
        },
        close() {
            this._keyboardRequested = false;
            this._keyboardController.setOskCompletion(false);
        },
    });
    let bar = false, changed = null;
    const settings = {
        get_boolean: () => bar,
        connectObject: (_signal, handler) => (changed = handler),
        disconnectObject: () => (changed = null),
    };
    const setBar = on => {
        bar = on;
        changed?.();
    };
    const settle = async () => {
        for (let i = 0; i < 30; i++)
            await new Promise(resolve => setImmediate(resolve));
        return [ibus.engine, !!controller._oskCompletionEnabled];
    };
    return {kb, proto, calls, setBar, settle, create: () => new Completion(new Hooks(), settings)};
}

const ON = ['booster', true];
const OFF = ['xkb', false];

test('completion follows the suggestion bar, also with the keyboard open', async () => {
    const {kb, proto, calls, setBar, settle, create} = fakeCompletion();
    const {setOskCompletion} = proto;
    const feature = create();
    feature.enable();
    kb.open();
    assert.deepEqual(await settle(), OFF);
    assert.ok(!calls.includes(true));        // upstream only ever received false
    setBar(true);
    assert.deepEqual(await settle(), ON);
    setBar(false);
    assert.deepEqual(await settle(), OFF);
    kb.close();
    setBar(true);                            // closed: nothing to turn on until it opens
    assert.deepEqual(await settle(), OFF);
    kb.open();
    assert.deepEqual(await settle(), ON);
    kb.close();
    assert.deepEqual(await settle(), OFF);
    feature.disable();
    assert.equal(proto.setOskCompletion, setOskCompletion);
});

test('completion: quick changes end with the last one, and the engine is always restored', async () => {
    const {kb, setBar, settle, create} = fakeCompletion();
    const feature = create();
    feature.enable();
    kb.open();
    for (const last of [true, false]) {
        for (const on of [!last, last, !last, last])
            setBar(on);
        assert.deepEqual(await settle(), last ? ON : OFF);
    }
    feature.disable();
});

test('completion: turned on again before IBus has replied to the first off', async () => {
    const {kb, setBar, settle, create} = fakeCompletion();
    const feature = create();
    feature.enable();
    setBar(true);
    kb.open();
    assert.deepEqual(await settle(), ON);
    for (const on of [false, true, false])
        setBar(on);
    await new Promise(resolve => setImmediate(resolve));     // engine changed, reply still to come
    setBar(true);
    assert.deepEqual(await settle(), ON);
    kb.close();
    assert.deepEqual(await settle(), OFF);   // the engine to go back to has not been lost
    feature.disable();
});

test('completion: stays on through disable() and enable() with the bar on', async () => {
    const {kb, setBar, settle, create} = fakeCompletion();
    setBar(true);
    let feature = create();
    feature.enable();
    kb.open();
    assert.deepEqual(await settle(), ON);
    feature.disable();
    assert.deepEqual(await settle(), ON);
    feature = create();
    feature.enable();
    assert.deepEqual(await settle(), ON);
    kb.close();
    assert.deepEqual(await settle(), OFF);
    feature.disable();
});

test('completion: enable() and disable() with the keyboard open, opening or missing', async () => {
    const {kb, setBar, settle, create} = fakeCompletion();
    kb.open();                               // upstream still waits for IBus
    let feature = create();
    feature.enable();
    assert.deepEqual(await settle(), OFF);
    feature.disable();
    assert.deepEqual(await settle(), ON);
    feature = create();
    feature.enable();
    feature.disable();                       // off still in progress
    feature = create();
    feature.enable();
    assert.deepEqual(await settle(), OFF);
    feature.disable();
    kb.close();
    await settle();

    Main.keyboard._keyboard = null;
    feature = create();
    feature.enable();
    setBar(true);
    setBar(false);
    Main.keyboard._keyboard = kb;
    kb.open();
    assert.deepEqual(await settle(), OFF);
    kb.close();
    feature.disable();
    assert.deepEqual(await settle(), OFF);
});
