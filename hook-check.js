// SPDX-License-Identifier: GPL-3.0-or-later
// Check of the hooks listed in hooks.FEATURES.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {
    FEATURES, anyKey, controllerPrototype, currentKeyboard, keyboardPrototype, managerPrototype,
} from './hooks.js';

/**
 * Checks the hooks. Fields and controller are only checked if the keyboard exists
 * (pending: extension.js repeats the check when it is created).
 *
 * @returns {{features: Object<string, boolean>, missing: string[], pending: string[]}}
 */
export function checkHooks() {
    const keyboard = currentKeyboard();
    const kbProto = keyboardPrototype();
    const ctrlProto = controllerPrototype(keyboard);
    const key = anyKey(keyboard);
    const keyProto = key ? Object.getPrototypeOf(key) : null;
    const missing = new Set();
    const pending = new Set();
    const features = {};

    for (const [name, needs] of Object.entries(FEATURES)) {
        let ok = true;
        for (const m of needs.keyboard ?? []) {
            if (typeof kbProto?.[m] !== 'function') {
                missing.add(`Keyboard.prototype.${m}`);
                ok = false;
            }
        }
        for (const m of needs.manager ?? []) {
            if (typeof managerPrototype()?.[m] !== 'function') {
                missing.add(`KeyboardManager.prototype.${m}`);
                ok = false;
            }
        }
        for (const f of needs.managerFields ?? []) {
            if (Main.keyboard?.[f] === undefined) {
                missing.add(`Main.keyboard.${f}`);
                ok = false;
            }
        }
        for (const f of needs.fields ?? []) {
            if (!keyboard)
                pending.add(`keyboard.${f}`);
            else if (keyboard[f] === undefined) {
                missing.add(`keyboard.${f}`);
                ok = false;
            }
        }
        for (const m of needs.controller ?? []) {
            if (!ctrlProto)
                pending.add(`KeyboardController.prototype.${m}`);
            else if (typeof ctrlProto[m] !== 'function') {
                missing.add(`KeyboardController.prototype.${m}`);
                ok = false;
            }
        }
        for (const m of needs.key ?? []) {
            if (!keyProto)
                pending.add(`Key.prototype.${m}`);
            else if (typeof keyProto[m] !== 'function') {
                missing.add(`Key.prototype.${m}`);
                ok = false;
            }
        }
        for (const f of needs.keyFields ?? []) {
            if (!key)
                pending.add(`key.${f}`);
            else if (key[f] === undefined) {
                missing.add(`key.${f}`);
                ok = false;
            }
        }
        features[name] = ok;
    }
    return {features, missing: [...missing], pending: [...pending]};
}
