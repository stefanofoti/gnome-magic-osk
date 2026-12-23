// SPDX-License-Identifier: GPL-3.0-or-later
// Cursor moved by sliding on the space bar (space-cursor key).
//
// GNOME 51: a Clutter.PanGesture on the space key. Every STEP_RATIO of the height of the key is a ← or a →, sent like the arrow
// keys. Once the pan is recognized no space is inserted, and the finger may leave the key. Space held still repeats
// (repeat.js): the first of the two to be recognized wins.
// - the arrows go through controller.keyvalPress/keyvalRelease, so Shift extends the selection and Ctrl moves by word
//   (modifiers.js). Modifiers apply to one key: here they are turned on again at every step, and off at the end;
// - while sliding _updateLevelFromHints does nothing, as in repeat.js: the page would change under the finger and the
//   gesture would be cancelled. The level is updated at the end.
// In 51 the other gestures of the key are cancelled when the pan is recognized. GNOME 50 (timer-based long press,
// hooks.longPressMode): Key stops the touch events of its button and a gesture does not see them. The finger is followed
// with captured-event on the button, the press of the key is cancelled when the slide begins, and after a long press
// there is no slide.

import Clutter from 'gi://Clutter';
import {M, currentKeyboard, keyboardPrototype, longPressMode, priv} from '../hooks.js';
import {Feature} from './feature.js';
import {KEYVAL} from './keyvals.js';

const BEGIN_THRESHOLD = 20;              // pixels: more than the movement of a careless tap
const STEP_RATIO = 0.35;
const STEP_MIN = 14;

/** Arrows still to send (negative: to the left) for a finger moved by dx pixels, after `sent` of them. */
export const pendingSteps = (dx, step, sent) => Math.trunc(dx / step) - sent + 0;    // + 0: no -0

export class SpaceCursor extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'space cursor');
        this._gestures = new Map();      // space key → pan gesture (null in GNOME 50)
        this._slide = null;              // {kb, controller, x, step, sent, modifiers}
    }

    enable() {
        const proto = keyboardPrototype();
        const self = this;
        this.wrap(proto, M.updateLayout, original => function (...args) {
            self.safe(() => self._end());
            const result = original.apply(this, args);
            self.safe(() => self._connectKeys(this));
            return result;
        });
        this.wrap(proto, M.updateLevelFromHints, original => function (...args) {
            if (self._slide?.kb === this)
                return undefined;
            return original.apply(this, args);
        });
        this.wrap(proto, M.close, original => function (...args) {
            self.safe(() => self._end());
            return original.apply(this, args);
        });
        this.safe(() => this._connectKeys(currentKeyboard()));
    }

    disable() {
        this.safe(() => this._end());
        this._disconnectKeys();
        this.unwrap();
    }

    _connectKeys(kb) {
        this._disconnectKeys();
        for (const [, , keys] of priv.levels(kb)) {
            for (const key of keys) {
                if (priv.keyKeyval(key) || priv.keyButton(key)?.get_label() !== ' ')
                    continue;
                const gesture = longPressMode(key) === 'timer' ? null : this._addGesture(kb, key);
                if (!gesture)
                    this._followEvents(kb, key);
                key.connectObject('destroy', () => {
                    this._disconnectKey(key, gesture);
                    this._gestures.delete(key);
                }, this);
                this._gestures.set(key, gesture);
            }
        }
    }

    /** GNOME 51 */
    _addGesture(kb, key) {
        const gesture = new Clutter.PanGesture({pan_axis: Clutter.PanAxis.X});
        gesture.set_begin_threshold(BEGIN_THRESHOLD);
        const x = () => gesture.get_centroid_abs().x;
        gesture.connectObject(
            'may-recognize', () => this._enabled(),
            'recognize', () => this.safe(() => {
                this._begin(kb, key, gesture.get_begin_centroid_abs().x);
                this._update(x());
            }),
            'pan-update', () => this.safe(() => this._update(x())),
            'end', () => this.safe(() => this._end()),
            'cancel', () => this.safe(() => this._end()), this);
        priv.keyButton(key).add_action(gesture);
        return gesture;
    }

    /** GNOME 50: x where the finger went down, null when there is nothing to follow. */
    _followEvents(kb, key) {
        let start = null;
        key.connectObject('long-press', () => (start = null), this);
        priv.keyButton(key).connectObject('captured-event', (_actor, event) => {
            this.safe(() => {
                const type = event.type();
                const ET = Clutter.EventType;
                if (type === ET.TOUCH_BEGIN || type === ET.BUTTON_PRESS) {
                    start = this._slide ? null : event.get_coords()[0];
                } else if (type === ET.TOUCH_UPDATE || type === ET.MOTION) {
                    if (start === null)
                        return;
                    const [x] = event.get_coords();
                    if (!this._slide && Math.abs(x - start) >= BEGIN_THRESHOLD && this._enabled()) {
                        priv.cancelPress(key);
                        this._begin(kb, key, start);
                    }
                    this._update(x);
                } else if (type === ET.TOUCH_END || type === ET.TOUCH_CANCEL || type === ET.BUTTON_RELEASE) {
                    start = null;
                    this._end();
                }
            });
            return Clutter.EVENT_PROPAGATE;
        }, this);
    }

    _enabled() {
        return this._settings.get_boolean('space-cursor');
    }

    _disconnectKey(key, gesture) {
        key.disconnectObject(this);
        gesture?.disconnectObject(this);
        priv.keyButton(key)?.disconnectObject(this);
    }

    _disconnectKeys() {
        for (const [key, gesture] of this._gestures) {
            this._disconnectKey(key, gesture);
            if (gesture)
                priv.keyButton(key)?.remove_action(gesture);
        }
        this._gestures.clear();
    }

    _begin(kb, key, x) {
        const controller = priv.controller(kb);
        if (!controller)
            return;
        this._slide = {
            kb, controller, x, sent: 0,
            step: Math.max(STEP_MIN, priv.keyButton(key).height * STEP_RATIO),
            modifiers: priv.modifiers(kb),
        };
    }

    _update(x) {
        const s = this._slide;
        if (!s)
            return;
        const steps = pendingSteps(x - s.x, s.step, s.sent);
        const keyval = steps < 0 ? KEYVAL.Left : KEYVAL.Right;
        for (let i = 0; i < Math.abs(steps); i++) {
            const active = priv.modifiers(s.kb);
            for (const m of s.modifiers) {
                if (!active.includes(m) && priv.hasModifierKey(s.kb, m))
                    priv.setModifierEnabled(s.kb, m, true);
            }
            s.controller.keyvalPress(keyval);
            s.controller.keyvalRelease(keyval);
        }
        s.sent += steps;
    }

    _end() {
        const s = this._slide;
        if (!s)
            return;
        this._slide = null;
        if (!priv.alive(s.kb))
            return;
        priv.disableAllModifiers(s.kb);
        priv.updateLevelFromHints(s.kb);
    }
}
