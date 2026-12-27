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
//
// The same wrap works around a crash of the shell. destroy() calls run_dispose() on the virtual input device, but
// notify_keyval only queues the event for the input thread of Mutter: if the event is handled after the disposal,
// Mutter reads freed state (segmentation fault in notify_keyval_in_impl). It happens when a key is sent right before
// the destruction, as the release of a held Ctrl+⌫. The disposal is delayed, so that the queue empties first.

import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {M, controllerPrototype, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';

const DISPOSE_DELAY_MS = 500;

export class DestroyFix extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'destroy fix');
        this._ctrlProto = null;
        this._disposeIds = new Set();    // timers of the devices waiting for the disposal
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
        // without run_dispose() the device goes with its last reference: the queued events hold one, so it is safe
        for (const id of this._disposeIds)
            GLib.source_remove(id);
        this._disposeIds.clear();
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
            const device = self.safe(() => priv.virtualDevice(this), null);
            if (!device)
                return original.apply(this, args);
            device.run_dispose = () => self._disposeLater(device);
            try {
                return original.apply(this, args);
            } finally {
                delete device.run_dispose;
            }
        });
    }

    _disposeLater(device) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DISPOSE_DELAY_MS, () => {
            this._disposeIds.delete(id);
            // run_dispose() is the call of upstream (KeyboardController.destroy), only made later. It is needed: if
            // the keyboard goes away while a key is held (a physical keyboard is attached), only the disposal
            // releases that key; without it the key would stay pressed until the next garbage collection.
            device.run_dispose();
            return GLib.SOURCE_REMOVE;
        });
        this._disposeIds.add(id);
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
