// SPDX-License-Identifier: GPL-3.0-or-later
// Auto-capitalization only where it makes sense.
//
// With the AUTO_CAPITALIZATION/TITLECASE hints, upstream reads the text before the cursor
// (`surrounding-text-set`) and, if it is empty or the cursor is at 0 ("first character"), switches the keyboard to
// `shift`. In the "empty text" branch the upstream handler does not disconnect: it stays connected and sets `shift`
// again at every empty text it receives. Apps that do not report the surrounding text, or report it empty (Chrome in
// login fields, terminals…), therefore always look empty and Shift comes back after every letter.
//
// Here auto-capitalization is removed:
// - in credential fields (hidden text, sensitive data, password or PIN purpose) and in terminals: always;
// - in "blind" apps: a field where a character has just been typed cannot be empty, so if the text arrives empty
//   after an inserted character (wrap of KeyboardController.commit), the app is not reporting it.
//
// One decision per key, never `shift` and then `default` (Shift would flash): a probe connected to
// `surrounding-text-set` on activation, hence before the upstream handlers, looks at the text and, if the app is
// "blind", for the duration of that emission turns the `shift` upstream is about to set into `default` (wrap of
// _setActiveLevel). Upstream _updateLevelFromHints is then called without the auto-capitalization hints (no text
// requests, no new handlers) and the leftover handler is disconnected.
// The app is "sighted" again as soon as a non-empty text arrives (apps send it by themselves at every change), and
// everything starts over when the focused window changes. The first character in an app not recognized yet stays
// uppercase, because there is no way to know earlier.
//
// Late text: Chrome may report the surrounding text many characters later and upstream decides on that, so Shift
// stays on for several letters. The upstream rule only looks at the last character (TITLECASE) or at the last
// non-space one (AUTO_CAPITALIZATION): after what the keyboard has just typed the decision is made here, from
// _typed, and upstream is called without auto-capitalization. _typed is cleared when the field or window changes,
// when the keyboard closes and by special keys (Enter adds a newline; ⌫ removes the last character, and clears
// everything when held), and never records passwords and PINs; until it holds a non-space character upstream
// decides. Limit: after a tap that moves the cursor the last typed character still counts, until the next key.
//
// Unlock screen: there is nothing to capitalize in a password. While the screen is locked the signals are
// disconnected, nothing is remembered and the wraps only call the original (they cannot be removed one by one:
// those of other features may be stacked on top).

import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {M, controllerPrototype, currentKeyboard, keyboardPrototype, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {KEYVAL, RETURN_KEYVALS, isModifierKeyval, isSpecialKeyval, toKeyval} from './keyvals.js';
import {isPrivateField} from './private-field.js';

const AUTO_CAPS_HINTS = Clutter.InputContentHintFlags.AUTO_CAPITALIZATION | Clutter.InputContentHintFlags.TITLECASE;
const FIXED_CASE_HINTS = Clutter.InputContentHintFlags.LOWERCASE | Clutter.InputContentHintFlags.UPPERCASE;
const TYPED_MAX = 32;                // typed characters remembered: the last non-space one is enough

export class AutoCaps extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'auto-capitalization');
        this._ctrlProto = null;
        this._awaiting = false;          // a character has been inserted and the text has not arrived yet
        this._typed = '';                // last characters typed by the keyboard since the last reset
        this._blind = false;             // the focused app does not report the surrounding text
        this._veto = false;              // during the current emission: no automatic `shift`
        this._deleting = false;          // ⌫ pressed (from toggleDelete(true) to toggleDelete(false))
        this._signalIds = [];
    }

    enable() {
        const self = this;
        const proto = keyboardPrototype();

        this.wrap(proto, M.setActiveLevel, original => function (name, ...args) {
            if (self._veto && name === 'shift' && priv.alive(this))
                name = 'default';
            const result = original.call(this, name, ...args);
            // keyboard created after enable(): hooked here like the other features, so that the wraps of the
            // controller come off in the right order
            if (priv.alive(this))
                self.safe(() => self._hookController(this));
            return result;
        });

        this.wrap(proto, M.updateLevelFromHints, original => function (...args) {
            if (Main.sessionMode.isLocked || !priv.alive(this))
                return original.apply(this, args);
            const excluded = self.safe(() => self._isExcluded(this), false);
            if (excluded || self._blind) {
                self.safe(() => priv.dropSurroundingHandler(this));
                return priv.withoutAutoCaps(this, () => original.apply(this, args));
            }
            if (!args[0])                    // hints changed (another field): what was typed no longer counts
                self._typed = '';
            const local = self.safe(() => self._localLevel(this), null);
            if (local) {
                self.safe(() => priv.dropSurroundingHandler(this));
                const result = priv.withoutAutoCaps(this, () => original.call(this, false, ...args.slice(1)));
                if (priv.levelName(this) !== local)
                    priv.setActiveLevel(this, local);
                return result;
            }
            // Upstream handler still pending: upstream does not request the text again. After a character it is
            // requested here, so an app that does not send it by itself is recognized at once.
            const pending = priv.hasSurroundingHandler(this);
            const result = original.apply(this, args);
            if (pending && self._awaiting)
                self.safe(() => Main.inputMethod.request_surrounding());
            return result;
        });

        this.wrap(proto, M.close, original => function (...args) {
            self._typed = '';
            return original.apply(this, args);
        });

        this._hookController(currentKeyboard());
        global.display.connectObject('notify::focus-window', () => this._reset(), this);
        Main.sessionMode.connectObject('updated', () => this._syncSignals(), this);
        this._syncSignals();
    }

    disable() {
        global.display.disconnectObject(this);
        Main.sessionMode.disconnectObject(this);
        this._disconnectSignals();
        this.unwrap();
        this._ctrlProto = null;
        this._reset();
    }

    /** Signals of the input method: connected only while the screen is not locked. */
    _syncSignals() {
        if (Main.sessionMode.isLocked) {
            this._disconnectSignals();
            this._reset();
        } else if (this._signalIds.length === 0) {
            // probe before the upstream handlers (one left from the unlock screen goes; the others are connected
            // later, at every request), reset after all of them
            priv.dropSurroundingHandler(currentKeyboard());
            this._signalIds = [
                Main.inputMethod.connect('surrounding-text-set', () => this.safe(() => this._probe())),
                Main.inputMethod.connect_after('surrounding-text-set', () => {
                    this._veto = false;
                }),
            ];
        }
    }

    _disconnectSignals() {
        for (const id of this._signalIds)
            Main.inputMethod.disconnect(id);
        this._signalIds = [];
    }

    /** Forgets what was typed and what is known of the app. */
    _reset() {
        this._blind = false;
        this._awaiting = false;
        this._veto = false;
        this._deleting = false;
        this._typed = '';
    }

    /** Field without auto-capitalization: credentials (hidden text, sensitive data, password, PIN) or terminal. */
    _isExcluded(kb) {
        return isPrivateField(kb) || Main.inputMethod.content_purpose === Clutter.InputContentPurpose.TERMINAL;
    }

    /** What is typed now must not be remembered: credential field. */
    _isPrivate() {
        const kb = currentKeyboard();
        return !kb || this.safe(() => this._isExcluded(kb), true);
    }

    /** KeyboardController prototype, reachable only when there is a keyboard: used to see the inserted characters. */
    _hookController(kb) {
        if (this._ctrlProto || !kb)
            return;
        const proto = controllerPrototype(kb);
        if (!proto)
            return;
        this._ctrlProto = proto;
        const self = this;
        this.wrap(proto, M.commit, original => function (str, modifiers, ...args) {
            if (!Main.sessionMode.isLocked && str) {
                self._awaiting = true;
                // with Ctrl, Alt or Super it is a shortcut, not text; nothing is kept of passwords and PINs
                self._typed = modifiers?.size > 0 || self._isPrivate()
                    ? '' : (self._typed + str).slice(-TYPED_MAX);
            }
            return original.call(this, str, modifiers, ...args);
        });
        // commit itself falls back to keyvalPress with character keyvals: only special keys count
        this.wrap(proto, M.keyvalPress, original => function (keyval, ...args) {
            if (Main.sessionMode.isLocked)
                return original.call(this, keyval, ...args);
            const k = toKeyval(keyval);
            // a ⌫ sent as a key by toggleDelete (preedit, no active field) has already been counted there
            if (k === KEYVAL.BackSpace && self._deleting)
                return original.call(this, keyval, ...args);
            if (isSpecialKeyval(k) && !isModifierKeyval(k))
                self._typed = RETURN_KEYVALS.has(k) ? (self._typed + '\n').slice(-TYPED_MAX) : '';
            return original.call(this, keyval, ...args);
        });
        this.wrap(proto, M.toggleDelete, original => function (enabled, ...args) {
            if (!enabled)
                self._deleting = false;
            else if (!Main.sessionMode.isLocked)
                self.safe(() => self._onDelete());
            return original.call(this, enabled, ...args);
        });
    }

    /**
     * ⌫ removes the last remembered character: typing "Ci" and deleting the i leaves "C", and Shift does not come
     * back even if the app reports its text late. A second toggleDelete(true) without a release is the long press,
     * which deletes an unknown number of characters; so does Ctrl+⌫ (one word).
     */
    _onDelete() {
        const held = this._deleting;
        this._deleting = true;
        this._typed = held || priv.modifiers(currentKeyboard()).length > 0
            ? '' : [...this._typed].slice(0, -1).join('');
    }

    /**
     * Level decided from what the keyboard has just typed, with the upstream rule; null if upstream decides
     * (no auto-capitalization, level locked or not a letter level, no useful character typed).
     */
    _localLevel(kb) {
        const hints = priv.contentHints(kb);
        if ((hints & AUTO_CAPS_HINTS) === 0 || (hints & FIXED_CASE_HINTS) !== 0)
            return null;
        if (priv.latched(kb) || !priv.hasLevel(kb, 'shift') || !['default', 'shift'].includes(priv.levelName(kb)))
            return null;
        const trimmed = this._typed.trimEnd();
        if (!trimmed)
            return null;
        if ((hints & Clutter.InputContentHintFlags.TITLECASE) !== 0)
            return this._typed.endsWith(' ') ? 'shift' : 'default';
        return trimmed.endsWith('.') ? 'shift' : 'default';
    }

    /** Before the upstream handlers: decides whether the app is "blind" and the `shift` of this emission must go. */
    _probe() {
        const [text] = Main.inputMethod.getSurroundingText();
        const awaiting = this._awaiting;
        this._awaiting = false;
        if (text) {
            this._blind = false;
            this._veto = false;
        } else {
            this._blind ||= awaiting;
            this._veto = this._blind;
            if (!this._blind)            // field really empty (for example another field): start over
                this._typed = '';
        }
    }
}
