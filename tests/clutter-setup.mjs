// Clutter values read by the modules while loading: must be imported before them.
import Clutter from 'gi://Clutter';

global.display = {connectObject() {}, disconnectObject() {}};
Clutter.unicode_to_keysym = cp => cp;
Clutter.InputContentHintFlags = {
    AUTO_CAPITALIZATION: 1, TITLECASE: 2, HIDDEN_TEXT: 4, SENSITIVE_DATA: 8, LOWERCASE: 16, UPPERCASE: 32,
};
Clutter.InputContentPurpose = {NORMAL: 0, PASSWORD: 1, PIN: 2, TERMINAL: 3, DIGITS: 4, NUMBER: 5, PHONE: 6};
