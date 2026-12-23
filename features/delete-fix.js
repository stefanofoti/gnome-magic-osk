// SPDX-License-Identifier: GPL-3.0-or-later
// Stops ⌫ when the finger is lifted after a long press (GNOME 51).
//
// Upstream a long press on ⌫ calls toggleDelete(true), and only the `released` signal of the key calls
// toggleDelete(false). With Clutter.LongPressGesture a recognized key emits neither clicked nor released: the text
// keeps being deleted until the next tap on ⌫, even after the keyboard is closed. With Ctrl (modifiers.js) it is a
// real BackSpace that stays pressed.
// Here, when toggleDelete(true) comes from a gesture being recognized, its end (finger lifted) or cancel (finger
// moved away) calls toggleDelete(false); so do closing or destroying the keyboard and disable(). A tap calls true and
// then false by itself, and in GNOME 50 (timer-based long press) the release always arrives: nothing to do there.
// While ⌫ is held the level does not change: another page would hide the key and cancel the gesture. The level is
// updated on release, as upstream does after a tap.

import {M, controllerPrototype, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';

export class DeleteFix extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'delete fix');
        this._ctrlProto = null;
        this._held = null;               // {kb, controller, gesture}
    }

    enable() {
        const proto = keyboardPrototype();
        const self = this;
        this.wrap(proto, M.updateLayout, original => function (...args) {
            self.safe(() => self._stop());
            return original.apply(this, args);
        });
        // keyboard created after enable(): hook its controller here, after modifiers.js (inner wrap) has done it, so
        // that the wraps of the same methods come off in the right order
        this.wrap(proto, M.setActiveLevel, original => function (...args) {
            const result = original.apply(this, args);
            if (priv.alive(this))
                self.safe(() => self._hookController(this));
            return result;
        });
        this.wrap(proto, M.updateLevelFromHints, original => function (...args) {
            if (self._held?.kb === this)
                return undefined;
            return original.apply(this, args);
        });
        this.wrap(proto, M.close, original => function (...args) {
            self.safe(() => self._stop());
            return original.apply(this, args);
        });
        this._hookController(currentKeyboard());
    }

    disable() {
        this.safe(() => this._stop());
        this.unwrap();
        this._ctrlProto = null;
    }

    _hookController(kb) {
        if (this._ctrlProto || !kb)
            return;
        const proto = controllerPrototype(kb);
        if (!proto)
            return;
        this._ctrlProto = proto;
        const self = this;
        this.wrap(proto, M.toggleDelete, original => function (enabled) {
            if (enabled)
                self.safe(() => self._watch(this));
            else
                self._forget();
            return original.call(this, enabled);
        });
        this.wrap(proto, M.controllerDestroy, original => function (...args) {
            if (self._held?.controller === this)     // the virtual device still exists: the key can be released
                self.safe(() => self._stop(false));
            return original.apply(this, args);
        });
    }

    _watch(controller) {
        const kb = currentKeyboard();
        if (this._held || priv.controller(kb) !== controller)
            return;
        const gesture = priv.recognizingGesture(kb);
        if (!gesture)
            return;
        // a handler left waiting for the text would change the level when it arrives
        priv.dropSurroundingHandler(kb);
        this._held = {kb, controller, gesture};
        gesture.connectObject(
            'end', () => this.safe(() => this._stop()),
            'cancel', () => this.safe(() => this._stop()), this);
    }

    _forget() {
        this._held?.gesture.disconnectObject(this);
        this._held = null;
    }

    _stop(updateLevel = true) {
        const held = this._held;
        if (!held)
            return;
        held.controller.toggleDelete(false);     // goes through the wrap above, which forgets the gesture
        if (updateLevel)
            priv.updateLevelFromHints(held.kb);
    }
}
