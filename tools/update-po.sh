#!/bin/bash
# Updates po/gnome-magic-osk.pot and the translations after a change of the strings. Needs gettext.
set -euo pipefail
cd "$(dirname "$0")/.."
POT=po/gnome-magic-osk.pot
xgettext --from-code=UTF-8 -L JavaScript -k_ --no-location --package-name=gnome-magic-osk \
    --msgid-bugs-address=https://github.com/stefanofoti/gnome-magic-osk/issues \
    -o "$POT" prefs.js features/panel-button.js
sed -i -e '/^"POT-Creation-Date:/d' -e 's/charset=CHARSET/charset=UTF-8/' "$POT"      # no diff if no string changed
for po in po/*.po; do
    msgmerge -q -U --backup=off --no-location "$po" "$POT"
    echo -n "$po: "; msgfmt --statistics -o /dev/null "$po"
done
