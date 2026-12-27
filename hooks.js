// SPDX-License-Identifier: GPL-3.0-or-later
// The only module that knows the private symbols of GNOME Shell.
// Features ask here for their hook points and apply their wraps with Hooks.override, which goes through
// InjectionManager: disable() restores everything with Hooks.destroy().

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as KeyboardUI from 'resource:///org/gnome/shell/ui/keyboard.js';

export const LOG = 'gnome-magic-osk:';

// Names of the private methods wrapped by the features (which only use them from here).
export const M = {
    setActiveLevel: '_setActiveLevel',
    relayout: '_relayout',
    updateLayout: '_updateLayout',
    updateKeys: '_updateKeys',
    shouldShowEmoji: '_shouldShowEmoji',
    addSuggestion: 'addSuggestion',
    disableAllModifiers: '_disableAllModifiers',
    updateLevelFromHints: '_updateLevelFromHints',
    toggleModifier: '_toggleModifier',
    setLatched: '_setLatched',
    showSubkeys: '_showSubkeys',
    keyRelease: '_release',          // GNOME 50 only (timer-based long press)
    hideSubkeys: '_hideSubkeys',
    close: 'close',
    open: 'open',
    gestureActivate: 'gestureActivate',
    animateShowComplete: '_animateShowComplete',
    setupKeyboard: '_setupKeyboard',  // optional: opening a keyboard created while a field already has the focus
    // KeyboardController (prototype reached from the instance)
    keyvalPress: 'keyvalPress',
    keyvalRelease: 'keyvalRelease',
    commit: 'commit',
    toggleDelete: 'toggleDelete',
    setOskCompletion: 'setOskCompletion',
    controllerDestroy: 'destroy',
};

// Clutter.GridLayout columns per width unit (KEY_SIZE in keyboard.js, not exported).
export const KEY_SIZE = 2;

// GNOME 50.0 and 50.1: keyboard.js creates _modifierKeys with `new Map()` but then uses it as a
// plain object (`this._modifierKeys[key.keyval] = [...]`): the keys end up as properties of the Map, and get(),
// has() and entries() do not find them (the Map is empty). 50.6 and 51 use the Map API. Moreover, there clear()
// does not remove those properties: after a layout rebuild the destroyed keys are still there, and are discarded
// by keeping only those still in the pages of the keyboard.
function modifierKeyEntries(kb) {
    const map = kb?._modifierKeys;
    if (!map)
        return [];
    const entries = [...map.entries()];
    const props = Object.entries(map).filter(([k, v]) => Array.isArray(v) && !map.has(k));
    if (props.length === 0)
        return entries;
    const live = new Set(Object.values(kb?._layers ?? {}).flatMap(page => page.get_children()));
    for (const [keyval, keys] of props) {
        const alive = keys.filter(key => live.has(key));
        if (alive.length > 0)
            entries.push([keyval, alive]);
    }
    return entries;
}

function modifierKeyList(kb, keyval) {
    const map = kb?._modifierKeys;
    if (!map)
        return [];
    return map.get(keyval) ?? modifierKeyEntries(kb).find(([k]) => k === keyval)?.[1] ?? [];
}

// Keys of every level, computed once per build: upstream replaces _layers at every _updateLayout.
const levelsCache = new WeakMap();

// Field of Keyboard with the hints: _contentHint in 50 (KeyboardController has _contentHints there too), _contentHints
// in 51. It does not exist until the first hints arrive.
const hintsField = kb => '_contentHint' in kb ? '_contentHint' : '_contentHints';

const isKey = actor => !!actor && '_extendedKeys' in actor;

// Access to the private fields of a Keyboard instance.
export const priv = {
    /**
     * The keyboard has not been destroyed. Upstream does not disconnect the surrounding-text-set handler of
     * _updateLevelFromHints (the "first character" branch returns before the disconnect), so a destroyed
     * keyboard still receives _setActiveLevel: the wraps must not touch it. _onDestroy clears _focusTracker,
     * which is set at the start of _init (before _setupKeyboard, when the keyboard is not
     * Main.keyboard._keyboard yet).
     */
    alive: kb => !!kb && (kb === currentKeyboard() || !!kb._focusTracker),
    aspectContainer: kb => kb?._aspectContainer ?? null,
    /** width/height ratio set with setRatio (undefined if the field is missing: always set again) */
    aspectRatio: aspect => aspect?._ratio,
    currentPage: kb => kb?._currentPage ?? null,
    suggestions: kb => kb?._suggestions ?? null,
    /** [columns, rows] of the current page, in layout units (KeyContainer.getRatio) */
    pageRatio: kb => kb?._currentPage?.getRatio() ?? null,
    relayout: kb => kb?._relayout(),
    /** name of the current level ('default', 'shift', …); called at every key: no temporary arrays */
    levelName: kb => {
        const layers = kb?._layers;
        for (const name in layers) {
            if (layers[name] === kb._currentPage)
                return name;
        }
        return null;
    },
    /** hints from the app (Clutter.InputContentHintFlags); 0 until the app sends them */
    contentHints: kb => (kb && kb[hintsField(kb)]) ?? 0,
    /**
     * Runs fn() with the auto-capitalization hints removed from its field: _updateLevelFromHints
     * (synchronous) ignores them and does not request the surrounding text.
     */
    withoutAutoCaps: (kb, fn) => {
        const field = hintsField(kb);
        const saved = kb[field];
        kb[field] = (saved ?? 0) &
            ~(Clutter.InputContentHintFlags.AUTO_CAPITALIZATION | Clutter.InputContentHintFlags.TITLECASE);
        try {
            return fn();
        } finally {
            kb[field] = saved;
        }
    },
    /** _updateLevelFromHints has a pending surrounding-text-set handler (and does not connect another) */
    hasSurroundingHandler: kb => !!kb?._surroundingTextId,
    /**
     * Disconnects the surrounding-text-set handler left by _updateLevelFromHints: in the "empty text" branch
     * upstream sets `shift` and returns without disconnecting, so with an app that does not report its text
     * the handler stays connected and sets `shift` again at every reply.
     */
    dropSurroundingHandler: kb => {
        if (kb?._surroundingTextId)
            Main.inputMethod.disconnect(kb._surroundingTextId);
        if (kb)
            kb._surroundingTextId = 0;
    },
    /** the app has reported a selection (cursor and anchor of the last surrounding text) */
    hasSelection: () => {
        const [, cursor, anchor] = Main.inputMethod.getSurroundingText();
        return cursor !== anchor;
    },
    /** the current level is locked (long press on Shift) */
    latched: kb => !!kb?._latched,
    /** Shift keys (osk-shift-symbolic icon) of the page; each has setLatched(bool) */
    shiftKeys: page => page?.shiftKeys ?? [],
    /** rebuilds the keys with the current group and purpose (goes through _updateLayout) */
    updateKeys: kb => kb?._updateKeys(),
    /** subkeys of the variants popup of a Key (buttons with the extendedKey field): _menu in 51, _extendedKeyboard in 50 */
    subkeys: key => key._menu?.box.get_children() ?? key._extendedKeyboard?.get_children() ?? [],
    /** GNOME 50: release of a key button as upstream does it (commit or keyval, released, popup closed) */
    keyRelease: (key, button) => key._release(button, button.extendedKey),
    /** GNOME 50: the release will not emit keyval/commit (upstream only emits them if _pressed) */
    clearPressed: key => {
        key._pressed = false;
    },
    /** GNOME 50: forgets the press in progress on the key, which will emit neither long-press nor keyval/commit */
    cancelPress: key => {
        key.cancel?.();
        key._pressed = false;
        key.keyButton.remove_style_pseudo_class('active');
    },
    keyButton: key => key?.keyButton ?? null,
    /** long-press gesture of the key (Clutter.LongPressGesture added by Key._makeKey) */
    longPress: (key, LongPress) => key?.keyButton?.get_actions().find(a => a instanceof LongPress) ?? null,
    /** long-press gesture being recognized on a key of the current page (null in 50 and for a tap) */
    recognizingGesture: kb => {
        const {LongPressGesture, GestureState} = Clutter;
        if (!LongPressGesture)
            return null;
        for (const key of kb?._currentPage?.get_children() ?? []) {
            const gesture = isKey(key) ? priv.longPress(key, LongPressGesture) : null;
            if (gesture?.state === GestureState.RECOGNIZING)
                return gesture;
        }
        return null;
    },
    /** purpose of the focused field (Clutter.InputContentPurpose), as KeyboardController sees it */
    purpose: kb => kb?._keyboardController?.purpose ?? null,
    /** the keyboard is open (or opening) */
    keyboardVisible: kb => !!kb?._keyboardVisible,
    /** open() has been called and close() has not: the keyboard is open or about to open */
    keyboardRequested: kb => !!kb?._keyboardRequested,
    /** the next setOskCompletion() reaches the IBusManager even if the controller already has that value */
    forgetOskCompletion: controller => {
        controller._oskCompletionEnabled = undefined;
    },
    /** the KeyboardManager's Gio.Settings for org.gnome.desktop.a11y.applications (read by _syncEnabled) */
    managerA11ySettings: manager => manager?._a11yApplicationsSettings ?? null,
    /** creates or destroys the keyboard following the upstream rules (system key, touch mode) */
    syncEnabled: manager => manager._syncEnabled(),
    /** KeyboardController of the instance */
    controller: kb => kb?._keyboardController ?? null,
    /** virtual keyboard (Clutter.VirtualInputDevice) that sends the keys of the controller */
    virtualDevice: controller => controller?._virtualDevice ?? null,
    /** keyvals of the active modifiers (Ctrl 0xffe3, Alt 0xffe9, Super 0xffeb…) */
    modifiers: kb => [...(kb?._modifiers ?? [])],
    /** the layout has at least one key for this modifier (_setModifierEnabled needs it) */
    hasModifierKey: (kb, keyval) => modifierKeyList(kb, keyval).length > 0,
    /** turns a modifier, and the :latched state of its keys, on or off */
    setModifierEnabled: (kb, keyval, enabled) => kb._setModifierEnabled(keyval, enabled),
    disableAllModifiers: kb => kb?._disableAllModifiers(),
    /** changes level ('default', 'opt'…) going through any wrap */
    setActiveLevel: (kb, name) => kb._setActiveLevel(name),
    layer: (kb, name) => kb?._layers?.[name] ?? null,
    hasLevel: (kb, name) => !!kb?._layers?.[name],
    /** id of the keyboardBox notify::height handler connected by _animateShowComplete (0 if disconnected) */
    heightNotifyId: kb => kb?._keyboardHeightNotifyId ?? 0,
    clearHeightNotifyId: kb => {
        kb._keyboardHeightNotifyId = 0;
    },
    /** [level name, page, keys (Key)] for every level of the keyboard */
    levels: kb => {
        const layers = kb?._layers;
        if (!layers)
            return [];
        let levels = levelsCache.get(layers);
        if (!levels) {
            levels = Object.entries(layers).map(([name, page]) => [name, page, page.get_children().filter(isKey)]);
            levelsCache.set(layers, levels);
        }
        return levels;
    },
    /** numeric keyval of the key (0 if the key inserts text or has an action) */
    keyKeyval: key => key?._keyval || 0,
    /** long-press variants (strings) */
    extendedKeys: key => key?._extendedKeys ?? [],
    /** the key shows an icon instead of a label */
    hasIcon: key => !!key?._icon,
    /** [keyval as in the JSON, keys (Key)] of every modifier of the layout */
    modifierKeyEntries: kb => modifierKeyEntries(kb),
    /**
     * GNOME 50.0-50.1, before a rebuild: forgets the keys of the modifiers, which upstream would keep after they are
     * destroyed and then touch when a modifier is turned off. As in 51, no modifier stays active after a rebuild.
     */
    forgetModifierKeys: kb => {
        const map = kb?._modifierKeys;
        const stale = Object.keys(map ?? {}).filter(k => Array.isArray(map[k]));
        if (stale.length === 0)
            return;
        kb._modifiers.clear();
        for (const k of stale)
            delete map[k];
    },
    /** updates the level after a key, as upstream does after keyval keys */
    updateLevelFromHints: kb => kb?._updateLevelFromHints(true),
    /**
     * dedicated Caps Lock keys of the page (osk-caps-lock-symbolic icon); Shift keys, which upstream shows
     * with the same icon when the level is locked by a long press, are excluded
     */
    capsLockKeys: page => page?.get_children().filter(k =>
        k?._icon?.icon_name === 'osk-caps-lock-symbolic' && !(page.shiftKeys ?? []).includes(k)) ?? [],
};

/** URI where KeyboardModel looks for a layout (keyboard.js, _loadModel). */
export const layoutUri = name => `resource:///org/gnome/shell/osk-layouts/${name}.json`;

/**
 * Runs fn() with the layout `name` read from `file` instead of the resources of GNOME Shell.
 * KeyboardModel cannot be reached (neither exported nor kept on the instance) and reads the layout with
 * Gio.File.new_for_uri(layoutUri(name)): only for the duration of the call, which is synchronous, that URI returns
 * the file of the extension or of the user.
 *
 * Gio.File.new_for_uri is replaced only while the synchronous upstream _updateLayout() runs, only for that one
 * resource URI, and restored in `finally`; no other code can run in between.
 */
export function withLayoutFile(name, file, fn) {
    const uri = layoutUri(name);
    const original = Gio.File.new_for_uri;
    Gio.File.new_for_uri = function (u) {
        return u === uri ? file : original.call(this, u);
    };
    try {
        return fn();
    } finally {
        Gio.File.new_for_uri = original;
    }
}

// Hooks required by each feature. keyboard / manager: methods of the exported prototypes;
// fields: fields of the Keyboard instance; controller: methods of the KeyboardController prototype,
// which is not exported and can only be reached from an instance.
export const FEATURES = {
    geometry: {
        keyboard: ['_setActiveLevel', '_setLatched', '_relayout', 'addSuggestion'],
        fields: ['_aspectContainer', '_currentPage', '_suggestions', '_layers', '_latched'],
    },
    completion: {
        keyboard: ['open'],
        fields: ['_keyboardController', '_keyboardRequested'],
        controller: ['setOskCompletion'],
    },
    fixedLayout: {
        // _shouldShowEmoji is optional: it does not exist in 50, where emoji only depends on the purpose
        keyboard: ['_updateLayout', '_updateKeys', '_setActiveLevel', '_disableAllModifiers'],
        fields: ['_keyboardController', '_layers'],
        controller: ['getCurrentGroup'],
    },
    backspace: {
        keyboard: ['_setActiveLevel'],
        fields: ['_keyboardController'],
        controller: ['toggleDelete', 'keyvalPress', 'keyvalRelease', 'destroy'],
    },
    modifiers: {
        keyboard: ['_setActiveLevel', '_setLatched', '_disableAllModifiers', '_setModifierEnabled', 'close'],
        fields: ['_modifiers', '_modifierKeys', '_keyboardController', '_layers', '_currentPage', '_latched'],
        controller: ['keyvalPress', 'keyvalRelease', 'commit', 'toggleDelete', 'destroy'],
    },
    deleteFix: {
        keyboard: ['_updateLayout', '_setActiveLevel', '_updateLevelFromHints', 'close'],
        fields: ['_keyboardController', '_layers', '_currentPage'],
        controller: ['toggleDelete', 'destroy'],
    },
    variants: {
        key: ['_showSubkeys', '_hideSubkeys'],
        keyFields: ['_extendedKeys', 'keyButton'],
    },
    style: {},                   // no private symbol: only the theme (St.ThemeContext)
    chromeOskFix: {},            // no private symbol: stage, focused window, Main.keyboard.open
    destroyFix: {
        keyboard: ['_animateShowComplete'],
        controller: ['destroy'],
    },
    capsLock: {
        keyboard: ['_updateLevelFromHints', '_setActiveLevel'],
        fields: ['_layers', '_currentPage'],
    },
    autoCaps: {
        keyboard: ['_updateLevelFromHints', '_setActiveLevel', 'close'],
        fields: ['_layers', '_currentPage', '_latched'],
        controller: ['commit', 'keyvalPress', 'toggleDelete'],
    },
    superKey: {
        keyboard: ['_toggleModifier', '_updateLayout', '_setModifierEnabled'],
        fields: ['_modifiers', '_modifierKeys', '_keyboardController'],
        controller: ['keyvalPress', 'keyvalRelease'],
        keyFields: ['keyButton'],
    },
    modifierLock: {
        keyboard: ['_toggleModifier', '_disableAllModifiers', '_setModifierEnabled', '_updateKeys', '_updateLayout',
            'close'],
        fields: ['_modifiers', '_modifierKeys'],
        keyFields: ['keyButton'],
    },
    labels: {
        keyboard: ['_updateLayout'],
        fields: ['_layers'],
        keyFields: ['_extendedKeys', 'keyButton', '_keyval'],
    },
    numericHint: {
        keyboard: ['_updateLayout'],
        fields: ['_layers', '_keyboardController'],
        keyFields: ['keyButton'],
    },
    numericPage: {
        keyboard: ['_updateKeys', '_setActiveLevel', 'open'],
        fields: ['_layers', '_currentPage', '_keyboardVisible'],
    },
    visibility: {
        keyboard: ['open', 'gestureActivate'],
        manager: ['_syncEnabled'],
        managerFields: ['_a11yApplicationsSettings'],
    },
    lettersReturn: {
        keyboard: ['_setActiveLevel'],
        fields: ['_layers', '_currentPage', '_keyboardController'],
        controller: ['commit'],
    },
    spaceCursor: {
        keyboard: ['_updateLayout', '_updateLevelFromHints', '_setModifierEnabled', '_disableAllModifiers', 'close'],
        fields: ['_layers', '_keyboardController', '_modifiers'],
        controller: ['keyvalPress', 'keyvalRelease'],
        keyFields: ['keyButton', '_keyval'],
    },
    repeat: {
        keyboard: ['_updateLayout', '_updateLevelFromHints', 'close'],
        fields: ['_layers', '_keyboardController'],
        controller: ['keyvalPress', 'keyvalRelease'],
        keyFields: ['keyButton', '_keyval'],
    },
};

/**
 * How the long press of the keys works, which differs between versions (see tools/compat):
 * - 'gesture' (51): Clutter.LongPressGesture; once it is recognized the key does not emit clicked, and
 *   lifting the finger arrives as the end/cancel signal of the gesture;
 * - 'timer' (50): Key._press/_release with a timer; after long-press the release still reaches
 *   Key._release, which emits keyval or commit (if _pressed) and then released.
 */
export function longPressMode(key) {
    if (priv.longPress(key, Clutter.LongPressGesture))
        return 'gesture';
    const proto = key ? Object.getPrototypeOf(key) : null;
    if (typeof proto?._press === 'function' && typeof proto?._release === 'function' && '_pressTimeoutId' in key)
        return 'timer';
    return null;
}

/** Current keyboard instance, or null if the on-screen keyboard is off. */
export function currentKeyboard() {
    return Main.keyboard?._keyboard ?? null;
}

/** KeyboardController prototype, reachable only if there is a keyboard. */
export function controllerPrototype(keyboard = currentKeyboard()) {
    const controller = keyboard?._keyboardController;
    return controller ? Object.getPrototypeOf(controller) : null;
}

/** An instance of Key (class not exported) taken from the levels of the current keyboard. */
export function anyKey(keyboard = currentKeyboard()) {
    for (const page of Object.values(keyboard?._layers ?? {})) {
        const key = page.get_children().find(isKey);
        if (key)
            return key;
    }
    return null;
}

/** Key prototype, reachable only if the keyboard has keys. */
export function keyPrototype(keyboard = currentKeyboard()) {
    const key = anyKey(keyboard);
    return key ? Object.getPrototypeOf(key) : null;
}

export const keyboardPrototype = () => KeyboardUI.Keyboard?.prototype ?? null;
export const managerPrototype = () => KeyboardUI.KeyboardManager?.prototype ?? null;

/**
 * Wraps of the private methods of one feature, all restored together.
 * Each feature has its own Hooks: InjectionManager saves as original the method found when wrapping, so
 * two wraps of the same method in the same manager would lose the original. With one manager per feature
 * the wraps stack up and come off in reverse activation order.
 */
export class Hooks {
    constructor() {
        this._injections = new InjectionManager();
    }

    /**
     * Wraps prototype[name]. factory(original) returns the new method, which must call original (wraps can
     * be chained). Returns false if the hook could not be applied.
     */
    override(prototype, name, factory) {
        try {
            if (typeof prototype?.[name] !== 'function')
                throw new Error(`method ${name} not found`);
            this._injections.overrideMethod(prototype, name, factory);
            return true;
        } catch (e) {
            console.warn(`${LOG} could not hook ${name}: ${e.message}`);
            return false;
        }
    }

    /** Restores all the wrapped methods; the instance can be used again. */
    restoreAll() {
        this._injections?.clear();
    }

    destroy() {
        this._injections?.clear();
        this._injections = null;
    }
}
