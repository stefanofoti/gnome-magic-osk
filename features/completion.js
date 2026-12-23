// SPDX-License-Identifier: GPL-3.0-or-later
// Word completion only with the suggestion bar (show-suggestions key).
//
// Upstream Keyboard.open calls KeyboardController.setOskCompletion(true), close and _onDestroy call it with false. With
// an xkb layout, and if ibus-typing-booster is installed, that makes it the IBus engine: characters go through
// Main.inputMethod.handleVirtualKey instead of commit, and the engine keeps the word in the preedit until a space or
// Enter. In an app that does not draw the preedit the letters appear all together at the end. Without the suggestion
// bar there is nothing to gain from it: here setOskCompletion always receives false while the bar is off, and what
// upstream asked for while it is on.
//
// open() does nothing if the keyboard is already visible, so with an open keyboard a change of the setting, enable()
// and disable() make the call themselves. What upstream would have asked for is _keyboardRequested, set by open and
// close. The controller prototype is reached from an instance: on activation, or at the first open(), which is the only
// place that turns the completion on.
//
// setOskCompletion is asynchronous: it returns at once if its field already has the value, but writes the field only
// when IBus has changed engine. Hence:
// - off while an earlier `true` is in progress (enable() right after open()) would be ignored: the field is forgotten
//   first. IBusManager then switches back at once, and both calls end with its current state, off;
// - on while an `off` is in progress would find ibus-typing-booster still active and give up, or lose the engine to go
//   back to: it waits for the end. The call then goes through the method installed at that time (that of upstream after
//   disable(), or the wrap of a new instance), so it cannot turn on what has been turned off in the meantime.

import {LOG, M, controllerPrototype, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';

const KEY = 'show-suggestions';

export class Completion extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'completion');
        this._ctrlProto = null;
        this._turningOff = null;         // promise of our last setOskCompletion(false), until it ends
    }

    enable() {
        const self = this;
        this.wrap(keyboardPrototype(), M.open, original => function (...args) {
            self.safe(() => self._hookController(this));     // keyboard created after enable()
            return original.apply(this, args);
        });
        this._hookController(currentKeyboard());
        this._settings.connectObject(`changed::${KEY}`, () => this._sync(), this);
        this._sync();
    }

    disable() {
        this._settings.disconnectObject(this);
        this.unwrap();
        this._ctrlProto = null;
        this._turnOn();
        this._turningOff = null;
    }

    _hookController(kb) {
        if (this._ctrlProto || !kb)
            return;
        const proto = controllerPrototype(kb);
        if (!proto)
            return;
        this._ctrlProto = proto;
        const self = this;
        this.wrap(proto, M.setOskCompletion, original => function (enabled, ...args) {
            return original.call(this, enabled && self._settings.get_boolean(KEY), ...args);
        });
    }

    /** Applies the setting to the existing keyboard. */
    _sync() {
        if (this._settings.get_boolean(KEY))
            this._turnOn();
        else
            this._turnOff();
    }

    _turnOff() {
        const controller = priv.controller(currentKeyboard());
        if (!controller)
            return;
        priv.forgetOskCompletion(controller);
        // IBusManager returns at once if an earlier off is still in progress: wait for that one too
        const done = Promise.all([this._turningOff, this._call(controller, false)]).then(() => {
            if (this._turningOff === done)
                this._turningOff = null;
        });
        this._turningOff = done;
    }

    /** Turns the completion on if upstream would have it on now: keyboard open or opening. */
    _turnOn() {
        const turnOn = () => {
            const kb = currentKeyboard();
            if (priv.keyboardRequested(kb))
                this._call(priv.controller(kb), true);
        };
        if (this._turningOff)
            this._turningOff.then(turnOn);
        else
            turnOn();
    }

    /** setOskCompletion with the wrap in force, if any; an error goes to the journal. */
    async _call(controller, enabled) {
        try {
            await controller[M.setOskCompletion](enabled);
        } catch (e) {
            console.warn(`${LOG} ${this._label}: ${e.message}`);
        }
    }
}
