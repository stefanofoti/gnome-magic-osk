// SPDX-License-Identifier: GPL-3.0-or-later
// Panel button that opens and closes the keyboard.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

const BUTTON_ID = 'gnome-magic-osk-button';

export function createPanelButton(onActivate) {
    const button = new PanelMenu.Button(0.5, _('On-screen keyboard'), true);
    button.add_child(new St.Icon({icon_name: 'input-keyboard-symbolic', style_class: 'system-status-icon'}));
    // tap and click on release, like the panel buttons; GNOME 50 has no Clutter.ClickGesture
    if (GObject.type_from_name('ClutterClickGesture')) {
        const click = new Clutter.ClickGesture();
        click.connect('recognize', () => onActivate());
        button.add_action(click);
    } else {
        button.connect('button-release-event', () => {
            onActivate();
            return Clutter.EVENT_STOP;
        });
        button.connect('touch-event', (_actor, event) => {
            if (event.type() === Clutter.EventType.TOUCH_END)
                onActivate();
            return Clutter.EVENT_PROPAGATE;
        });
    }
    Main.panel.addToStatusArea(BUTTON_ID, button);
    return button;
}
