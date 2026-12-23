// SPDX-License-Identifier: GPL-3.0-or-later
// The focused field wants digits: used by numeric-hint.js and numeric-page.js.
//
// Read from Main.inputMethod, because KeyboardController may not have copied the purpose yet.
// PIN: Clutter has no PIN purpose, and Mutter delivers GTK PIN fields as NORMAL with the HIDDEN_TEXT and
// SENSITIVE_DATA hints (passwords arrive as PASSWORD instead): a normal field with hidden text counts as a PIN.

import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const PURPOSES = [
    Clutter.InputContentPurpose.DIGITS,
    Clutter.InputContentPurpose.NUMBER,
    Clutter.InputContentPurpose.PHONE,
];

export function isNumericField() {
    const purpose = Main.inputMethod.content_purpose;
    if (PURPOSES.includes(purpose))
        return true;
    const hidden = (Main.inputMethod.content_hints & Clutter.InputContentHintFlags.HIDDEN_TEXT) !== 0;
    return purpose === Clutter.InputContentPurpose.NORMAL && hidden;     // PIN
}
