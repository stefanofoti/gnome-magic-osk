// SPDX-License-Identifier: GPL-3.0-or-later
// Works around the upstream bug of a keyboard destroyed while open.
//
// Keyboard._animateShowComplete connects notify::height of Main.layoutManager.keyboardBox and only _animateHide
// disconnects it; _onDestroy does not. If the on-screen keyboard is turned off while open, the handler stays
// connected to the destroyed instance: during _onDestroy itself (keyboardBox.hide()) and then at every height change
// it logs two "already disposed" Gjs-CRITICAL messages. The extension changes the height often.
//
// The handler must be disconnected before keyboardBox.hide(). _onDestroy and _syncEnabled cannot be wrapped (they
// are bound to the instances at construction) and a destroy handler of ours runs after the upstream one. But the
// first thing _onDestroy calls is this._keyboardController.destroy(), looked up on the prototype: there the keyboard
// is still Main.keyboard._keyboard, and the handler is disconnected.
// The controller prototype is reached from an instance: on activation, or at the first _animateShowComplete (the
// handler only exists from then on).

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {M, controllerPrototype, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';

export class DestroyFix extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'destroy fix');
        this._ctrlProto = null;
    }

    enable() {
        const self = this;
        this.wrap(keyboardPrototype(), M.animateShowComplete, original => function (...args) {
            const result = original.apply(this, args);
            self.safe(() => self._hookController(this));
            return result;
        });
        this._hookController(currentKeyboard());
    }

    disable() {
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
        this.wrap(proto, M.controllerDestroy, original => function (...args) {
            self.safe(() => self._disconnectHeight(this));
            return original.apply(this, args);
        });
    }

    /** Disconnects notify::height of the keyboard using this controller, if still connected. */
    _disconnectHeight(controller) {
        const kb = currentKeyboard();
        if (!kb || priv.controller(kb) !== controller)
            return;
        const id = priv.heightNotifyId(kb);
        if (!id)
            return;
        Main.layoutManager.keyboardBox.disconnect(id);
        priv.clearHeightNotifyId(kb);
    }
}
