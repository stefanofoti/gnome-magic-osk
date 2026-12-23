// SPDX-License-Identifier: GPL-3.0-or-later
// Keyvals used by the features (X11/Clutter names). No imports: the module can be tested in Node too.

export const KEYVAL = Object.freeze({
    space: 0x20, BackSpace: 0xff08, Return: 0xff0d, KP_Enter: 0xff8d,
    Left: 0xff51, Up: 0xff52, Right: 0xff53, Down: 0xff54, Delete: 0xffff,
    F1: 0xffbe, F12: 0xffc9,
    Shift_L: 0xffe1, Shift_R: 0xffe2, Control_L: 0xffe3, Control_R: 0xffe4,
    Alt_L: 0xffe9, Alt_R: 0xffea, Super_L: 0xffeb, Super_R: 0xffec,
    ISO_Level3_Shift: 0xfe03,
});

// In the upstream _modifiers and _modifierKeys fields the keyvals are the strings of the JSON ('0xffe3'):
// compare them as numbers (as Key does, with parseInt in base 16).
export const toKeyval = v => typeof v === 'string' ? parseInt(v, 16) : v;

export const CTRL_KEYVALS = new Set([KEYVAL.Control_L, KEYVAL.Control_R]);
export const SHIFT_KEYVALS = new Set([KEYVAL.Shift_L, KEYVAL.Shift_R]);
export const ALT_KEYVALS = new Set([KEYVAL.Alt_L, KEYVAL.Alt_R]);
export const SUPER_KEYVALS = new Set([KEYVAL.Super_L, KEYVAL.Super_R]);
export const RETURN_KEYVALS = new Set([KEYVAL.Return, KEYVAL.KP_Enter]);

/** Shift, Ctrl, Caps Lock, Shift Lock, Meta, Alt, Super, Hyper (left and right) and AltGr. */
export const isModifierKeyval = keyval =>
    (keyval >= KEYVAL.Shift_L && keyval <= 0xffee) || keyval === KEYVAL.ISO_Level3_Shift;
export const isFunctionKey = keyval => keyval >= KEYVAL.F1 && keyval <= KEYVAL.F12;
/** Non-text keys (arrows, Tab, Esc…): characters have keyvals below 0xff00 or Unicode ones. */
export const isSpecialKeyval = keyval => keyval >= 0xff00 && keyval <= 0xffff;
