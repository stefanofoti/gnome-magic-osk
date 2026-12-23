// SPDX-License-Identifier: GPL-3.0-or-later
// The focused field holds a password or a PIN: used by auto-caps.js and letters-return.js, which keep nothing of it.

import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {priv} from '../hooks.js';

const HINTS = Clutter.InputContentHintFlags.HIDDEN_TEXT | Clutter.InputContentHintFlags.SENSITIVE_DATA;
const PURPOSES = [Clutter.InputContentPurpose.PASSWORD, Clutter.InputContentPurpose.PIN];

export function isPrivateField(kb) {
    // a keyboard just created may not have received the hints yet
    return ((priv.contentHints(kb) | Main.inputMethod.content_hints) & HINTS) !== 0 ||
        PURPOSES.includes(Main.inputMethod.content_purpose);
}
