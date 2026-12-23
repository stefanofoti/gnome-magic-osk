// SPDX-License-Identifier: GPL-3.0-or-later
// Variants with the first one preselected.
//
// Upstream the long press opens the variants popup and then the wanted one is tapped. Here the first variant is
// highlighted as soon as the popup opens, and the finger that opened it chooses:
// - released on the key: the highlighted variant is inserted;
// - dragged over another variant: the highlight follows, and that one is inserted on release;
// - released elsewhere: no choice, the popup stays open and works as upstream (tap).
// The choice goes through the clicked signal of the subkey, the same path as an upstream tap.
//
// The finger is followed with the LongPressGesture of the key: once recognized, the events of the sequence only go to
// the gesture (the stage no longer sees them), and the gesture is cancelled as soon as the finger moves beyond
// cancel-threshold. During the popup the threshold is disabled (-1), the position is read from the last event of the
// gesture (which has no signal for movements: it is read every 30 ms) and the release arrives as the end signal. At
// the end the previous threshold is restored. The search for the actor under the finger (an expensive stage pick) is
// only done if the finger has moved since the last read.
//
// GNOME 50 (timer-based long press, hooks.longPressMode): the popup is a BoxPointer and, while it is open, an upstream
// captured-event handler stops the events outside the popup. Here a captured-event handler is connected before the
// upstream one (in the wrap of _showSubkeys, before the original): it follows the finger (TOUCH_UPDATE/MOTION) and on
// its release chooses the variant with Key._release, the same path as a tap on the subkey. A new tap ends the tracking
// and leaves things to upstream.
//
// If the keys are rebuilt while the popup is open, the tracking ends with the destroy signal of the key.
//
// Key is not exported: its prototype is reached from an existing key. If there is no keyboard yet on activation, the
// hook is completed after the first _updateLayout.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import {LOG, M, keyPrototype, keyboardPrototype, longPressMode, priv} from '../hooks.js';
import {Feature} from './feature.js';

const PRESELECTED = 'gnome-magic-osk-preselected';
const POLL_MS = 30;

export class Variants extends Feature {
    constructor(hooks, settings) {
        super(hooks, settings, 'long-press variants');
        this._keyProto = null;
        this._waiting = false;
        this._tracking = null;           // {key, subkeys, selected, eventId}
    }

    enable() {
        if (this._hookKeys())
            return;
        // no keys yet: wait for the first build of the levels
        const self = this;
        this._waiting = this.wrap(keyboardPrototype(), M.updateLayout, original => function (...args) {
            const result = original.apply(this, args);
            if (self._waiting && self._hookKeys(this))
                self._waiting = false;
            return result;
        });
    }

    disable() {
        this._stopTracking();
        this.unwrap();
        this._keyProto = null;
        this._waiting = false;
    }

    _hookKeys(keyboard) {
        const proto = keyPrototype(keyboard);
        if (!proto)
            return false;
        if (typeof proto[M.showSubkeys] !== 'function') {
            console.warn(`${LOG} long-press variants: Key.${M.showSubkeys} not found, preselection disabled`);
            return true;                 // nothing to wait for
        }
        const self = this;
        const okShow = this.wrap(proto, M.showSubkeys, original => function (...args) {
            // 50: the handler must be connected before the one upstream connects in _showSubkeys
            const captureId = longPressMode(this) === 'timer' ? self.safe(() => self._capture(this)) ?? 0 : 0;
            const result = original.apply(this, args);
            self.safe(() => self._startTracking(this, captureId));
            return result;
        });
        const okHide = this.wrap(proto, M.hideSubkeys, original => function (...args) {
            self.safe(() => self._stopTracking(this));
            return original.apply(this, args);
        });
        if (okShow || okHide)
            this._keyProto = proto;
        return true;
    }

    /** GNOME 50: handler of the events of the finger that opened the popup. */
    _capture(key) {
        return global.stage.connect('captured-event', (_actor, event) =>
            this.safe(() => this._onCaptured(key, event)) ?? Clutter.EVENT_PROPAGATE);
    }

    _onCaptured(key, event) {
        const t = this._tracking;
        if (!t || t.key !== key)
            return Clutter.EVENT_PROPAGATE;
        const type = event.type();
        const ET = Clutter.EventType;
        if (type === ET.TOUCH_BEGIN || type === ET.BUTTON_PRESS) {
            this._stopTracking();            // new tap: the popup is left to upstream
            return Clutter.EVENT_PROPAGATE;
        }
        if (type === ET.TOUCH_UPDATE || type === ET.MOTION) {
            this._select(this._targetAt(t, ...event.get_coords()));
            return Clutter.EVENT_PROPAGATE;
        }
        if (type === ET.TOUCH_END || type === ET.BUTTON_RELEASE) {
            const chosen = this._targetAt(t, ...event.get_coords());
            this._stopTracking();
            if (!chosen)
                return Clutter.EVENT_PROPAGATE;   // release elsewhere: popup open, as upstream
            priv.keyRelease(key, chosen);   // commit, released, popup closed
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _startTracking(key, captureId = 0) {
        this._stopTracking();
        const subkeys = priv.subkeys(key);
        if (subkeys.length === 0) {
            if (captureId)
                global.stage.disconnect(captureId);
            return;
        }
        for (const s of subkeys)
            s.remove_style_class_name(PRESELECTED);
        const gesture = priv.longPress(key, Clutter.LongPressGesture);
        const t = {key, subkeys, selected: null, gesture, threshold: null, ids: [], pollId: 0, captureId, x: NaN, y: NaN,
            destroyId: 0};
        // keys rebuilt with the popup open: upstream has already destroyed the subkeys
        t.destroyId = key.connect('destroy', () => this.safe(() => {
            t.selected = null;
            this._stopTracking(key);
        }));
        this._tracking = t;
        this._select(subkeys[0]);
        if (captureId)
            return;                          // 50: _onCaptured does the rest

        // popup opened by a long press in progress: follow the finger until its release
        if (gesture?.state !== Clutter.GestureState.RECOGNIZING)
            return;
        t.threshold = gesture.cancel_threshold;
        gesture.cancel_threshold = -1;
        t.ids = [
            gesture.connect('end', () => this.safe(() => this._onEnd(t))),
            gesture.connect('cancel', () => this.safe(() => this._stopTracking())),
        ];
        t.pollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POLL_MS, () => {
            this.safe(() => this._select(this._target(t)));
            return GLib.SOURCE_CONTINUE;
        });
    }

    _stopTracking(key = null) {
        const t = this._tracking;
        if (!t || (key && t.key !== key))
            return;
        this._tracking = null;
        t.key.disconnect(t.destroyId);
        if (t.pollId)
            GLib.source_remove(t.pollId);
        if (t.captureId)
            global.stage.disconnect(t.captureId);
        for (const id of t.ids)
            t.gesture.disconnect(id);
        if (t.threshold !== null)
            t.gesture.cancel_threshold = t.threshold;
        t.selected?.remove_style_class_name(PRESELECTED);
    }

    _select(subkey) {
        const t = this._tracking;
        if (!t || t.selected === subkey)
            return;
        t.selected?.remove_style_class_name(PRESELECTED);
        t.selected = subkey;
        subkey?.add_style_class_name(PRESELECTED);
    }

    /** Subkey under the finger; the key itself counts as the first variant; null elsewhere. */
    _target(t) {
        const event = t.gesture.get_point_event(0);
        if (!event)
            return t.selected;
        const [x, y] = event.get_coords();
        if (x === t.x && y === t.y)      // finger still: the last choice counts (_select follows it at every read)
            return t.selected;
        t.x = x;
        t.y = y;
        return this._targetAt(t, x, y);
    }

    _targetAt(t, x, y) {
        const actor = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        if (!actor)
            return null;
        const subkey = t.subkeys.find(s => s === actor || s.contains(actor));
        if (subkey)
            return subkey;
        const button = priv.keyButton(t.key);
        if (button && (button === actor || button.contains(actor)))
            return t.subkeys[0];
        return null;
    }

    /** Release of the finger that opened the popup. */
    _onEnd(t) {
        const chosen = this._target(t);
        this._stopTracking();
        chosen?.emit('clicked', 1);      // commit and popup closed, like a tap on the subkey
    }
}
