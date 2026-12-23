// SPDX-License-Identifier: GPL-3.0-or-later
// Base of the features: the wraps (all in this._hooks) and the exceptions that must not reach the shell.

import {LOG} from '../hooks.js';

export class Feature {
    /** label: name of the feature in the journal messages */
    constructor(hooks, settings, label) {
        this._hooks = hooks;
        this._settings = settings;
        this._label = label;
    }

    /** Wraps prototype[name] (see Hooks.override); false if the hook could not be applied. */
    wrap(prototype, name, factory) {
        return this._hooks.override(prototype, name, factory);
    }

    /** Restores all the wraps of the feature. */
    unwrap() {
        this._hooks.restoreAll();
    }

    /** Runs fn(); an exception goes to the journal and fallback is returned. */
    safe(fn, fallback) {
        try {
            return fn();
        } catch (e) {
            console.warn(`${LOG} ${this._label}: ${e.message}`);
            return fallback;
        }
    }
}
