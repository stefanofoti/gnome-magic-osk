#!/usr/bin/env python3
"""Test of chrome-osk-fix, run inside the container (started by session.sh, with the shell already running).

Usage: driver.py matrix   behaviour with the option off
       driver.py full     all the cases with the option on
       driver.py report   comparisons between the runs and final report

Environment: OSK_MODE (touch | a11y), OSK_OUT, OSK_CHROME (Chrome/Chromium executable), OSK_FIREFOX (optional).
The state of the test page is read from the window title.
"""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
MODE = os.environ.get('OSK_MODE', 'touch')
OUT = Path(os.environ.get('OSK_OUT', '/out'))
CHROME = os.environ.get('OSK_CHROME', '')
FIREFOX = os.environ.get('OSK_FIREFOX', '')
UUID = 'gnome-magic-osk@stefanofoti.github.io'
SCHEMA = 'org.gnome.shell.extensions.gnome-magic-osk'
CHROME_CLASS = r'chrom(e|ium)'
PAGE = (HERE / 'page.html').as_uri()
SETTLE = 1.6                          # wait after a tap: opening (250 ms + 100 ms) and animation
LOG_ERRORS = ('JS ERROR', 'gnome-magic-osk', 'already disposed', 'Gjs-CRITICAL')


def evaluate(code):
    from gi.repository import Gio, GLib
    bus = Gio.bus_get_sync(Gio.BusType.SESSION)
    reply = bus.call_sync('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell', 'Eval',
                          GLib.Variant('(s)', (code,)), None, Gio.DBusCallFlags.NONE, 30000, None)
    ok, value = reply.unpack()
    if not ok:
        raise RuntimeError(f'Eval: {value} ({code[:120]})')
    return json.loads(value) if value else None


def js(expr, *args):
    return evaluate(f'{expr}({", ".join(json.dumps(a) for a in args)})')


def state():
    return js('T.state')


def visible():
    return state()['visible']


def wait_for(fn, seconds=20, step=0.25):
    end = time.time() + seconds
    while time.time() < end:
        value = fn()
        if value:
            return value
        time.sleep(step)
    return None


# --- gestures ----------------------------------------------------------------------------------------------------

_slot = [0]


def next_slot():
    # a different slot for each finger (a lost release would make a Mutter assertion fail)
    _slot[0] = (_slot[0] + 1) % 8
    return _slot[0]


def tap(point, hold=0.08, settle=SETTLE):
    s = next_slot()
    js('T.down', s, *point)
    time.sleep(hold)
    js('T.up', s)
    time.sleep(settle)


def swipe(point, dx, dy, fingers=1, steps=8, settle=SETTLE):
    slots = [next_slot() for _ in range(fingers)]
    for i, s in enumerate(slots):
        js('T.down', s, point[0] + 120 * i, point[1])
    for step in range(1, steps + 1):
        time.sleep(0.02)
        for i, s in enumerate(slots):
            js('T.motion', s, point[0] + 120 * i + dx * step / steps, point[1] + dy * step / steps)
    time.sleep(0.02)
    for s in slots:
        js('T.up', s)
    time.sleep(settle)


def two_finger_tap(point, settle=SETTLE):
    a, b = next_slot(), next_slot()
    js('T.down', a, *point)
    js('T.down', b, point[0] + 80, point[1])
    time.sleep(0.08)
    js('T.up', b)
    js('T.up', a)
    time.sleep(settle)


def click(point):
    js('T.move', *point)
    time.sleep(0.2)
    js('T.button', True)
    time.sleep(0.1)
    js('T.button', False)
    time.sleep(0.3)


def osk_key(name):
    point = js('T.osk', name)
    if not point:
        raise RuntimeError(f'key {name} not found')
    return point


def hide_keyboard():
    """Closes the keyboard with its "hide" key, as the user does."""
    if visible():
        tap(osk_key('osk-hide'))
    if visible():
        raise RuntimeError('the hide key did not close the keyboard')


# --- windows -------------------------------------------------------------------------------------------------

procs = {}


def launch(name, argv, pattern, maximize=True, env=None):
    log = open(OUT / f'{name}-{MODE}.log', 'ab')
    procs[name] = subprocess.Popen(argv, stdout=log, stderr=log, env={**os.environ, **(env or {})})
    if not wait_for(lambda: js('T.win', pattern), 60):
        raise RuntimeError(f'{name}: no window within 60 s')
    time.sleep(3)
    js('T.activate', pattern, maximize)
    time.sleep(2)


def quit_app(name, pattern):
    js('T.closeWindows', pattern)
    proc = procs.pop(name, None)
    if proc:
        try:
            proc.wait(8)
        except subprocess.TimeoutExpired:
            proc.kill()
    time.sleep(1.5)


def launch_chrome():
    profile = f'/tmp/chrome-profile-{os.getpid()}-{time.time_ns()}'
    extra = os.environ.get('OSK_CHROME_ARGS', '').split()
    launch('chrome', [CHROME, '--ozone-platform=wayland', '--no-sandbox', '--test-type', '--no-first-run',
                      '--no-default-browser-check', '--password-store=basic', f'--user-data-dir={profile}',
                      *extra, PAGE], CHROME_CLASS, env={'WAYLAND_DEBUG': '1'})


def launch_firefox():
    profile = Path(f'/tmp/firefox-profile-{os.getpid()}-{time.time_ns()}')
    profile.mkdir()
    prefs = {'browser.shell.checkDefaultBrowser': False, 'browser.startup.homepage_override.mstone': 'ignore',
             'datareporting.policy.dataSubmissionEnabled': False, 'browser.aboutwelcome.enabled': False,
             'trailhead.firstrun.didSeeAboutWelcome': True, 'toolkit.telemetry.reportingpolicy.firstRun': False,
             'termsofuse.acceptedVersion': 999, 'termsofuse.bypassNotification': True,
             'app.update.disabledForTesting': True}
    (profile / 'user.js').write_text(''.join(f'user_pref({json.dumps(k)}, {json.dumps(v)});\n'
                                             for k, v in prefs.items()))
    launch('firefox', [FIREFOX, '--no-remote', '--profile', str(profile), PAGE], 'firefox',
           env={'MOZ_ENABLE_WAYLAND': '1'})


def launch_gtk():
    launch('gtk', ['gjs', '-m', str(HERE / 'gtk-field.js')], '^gjs$', maximize=False)


def page(pattern=CHROME_CLASS):
    """State of the test page, from the title "OSK|{json}| - Chrome"."""
    win = js('T.win', pattern)
    title = win['title'] if win else ''
    if not title.startswith('OSK|'):
        raise RuntimeError(f'unexpected title: {title[:80]}')
    return json.loads(title.split('|')[1])


def point(element, pattern=CHROME_CLASS):
    """Point on the screen of an element of the page (maximized window: the content ends at the bottom)."""
    win, data = js('T.win', pattern), page(pattern)
    x, y, w, h = win['frame']
    ex, ey = data['r'][element]
    return [x + (w - data['w']) // 2 + ex + win['offset'][0], y + h - data['h'] + ey + win['offset'][1]]


def address_bar():
    x, y, w, _h = js('T.win', CHROME_CLASS)['frame']
    return [x + w // 2, y + 63]


def gtk_points():
    win = js('T.win', '^gjs$')
    x, y, w, _h = win['frame']
    dx, dy = win['offset']
    # title bar (~47), button at +40, field at +140 (margins and heights of gtk-field.js)
    return {'button': [x + w // 2 + dx, y + 47 + 70 + dy], 'field': [x + w // 2 + dx, y + 47 + 170 + dy]}


def shot(name):
    path = f'/tmp/shot-{MODE}-{name}.png'
    js('T.screenshot', path)
    if wait_for(lambda: evaluate(f'T.shots[{json.dumps(path)}]'), 10) is True:
        (OUT / 'screenshots').mkdir(exist_ok=True)
        (OUT / 'screenshots' / f'{MODE}-{name}.png').write_bytes(Path(path).read_bytes())


def setting(key, value):
    subprocess.run(['gsettings', '--schemadir',
                    str(Path.home() / f'.local/share/gnome-shell/extensions/{UUID}/schemas'),
                    'set', SCHEMA, key, value], check=True)
    time.sleep(0.8)


# --- behaviour with the option off (and, for GTK and Firefox, also on) ---------------------------------

def sequence(points):
    """Fixed sequence of taps; returns the visibility after each."""
    result = {}
    for step, where in points:
        if where == 'hide':
            if visible():
                tap(osk_key('osk-hide'))
        else:
            tap(where())
        result[step] = visible()
    if visible():
        tap(osk_key('osk-hide'))
    return result


def behaviour_gtk():
    launch_gtk()
    result = sequence([('button', lambda: gtk_points()['button']), ('field', lambda: gtk_points()['field']),
                       ('field again', lambda: gtk_points()['field']),
                       ('hide', 'hide'), ('same field', lambda: gtk_points()['field']),
                       ('button with the keyboard open', lambda: gtk_points()['button'])])
    shot('gtk')
    quit_app('gtk', '^gjs$')
    return result


def behaviour_browser(name, pattern, start):
    start()
    result = sequence([
        ('empty area', lambda: point('blank', pattern)), ('field A', lambda: point('a', pattern)),
        ('field A again', lambda: point('a', pattern)), ('field B', lambda: point('b', pattern)),
        ('hide', 'hide'), ('same field', lambda: point('b', pattern)),
        ('button', lambda: point('button', pattern))])
    quit_app(name, pattern)
    return result


def layout_dump():
    """Geometry and names of the keys of every level, with the keyboard opened manually."""
    evaluate('Main.overview.hide(); Main.keyboard.open(Main.layoutManager.primaryIndex); 1')
    if not wait_for(visible, 10):
        # in touch mode the keyboard is created at the first tap
        tap([960, 500])
        evaluate('Main.keyboard.open(Main.layoutManager.primaryIndex); 1')
        wait_for(visible, 10)
    time.sleep(1)
    result = {}
    for level in js('T.levels'):
        js('T.level', level)
        time.sleep(0.6)
        result[level] = js('T.page')
    js('T.level', 'default')
    evaluate('Main.keyboard.close(); 1')
    time.sleep(SETTLE)
    return result


def matrix():
    data = {'gtk': behaviour_gtk()}
    if CHROME:
        data['chrome'] = behaviour_browser('chrome', CHROME_CLASS, launch_chrome)
    if FIREFOX:
        data['firefox'] = behaviour_browser('firefox', 'firefox', launch_firefox)
    data['layout'] = layout_dump()
    return data


# --- cases with the option on --------------------------------------------------------------------------------

results = []


def record(name, ok, detail=''):
    status = {True: 'passed', False: 'failed', None: 'not run', 'note': 'note'}[ok]
    results.append([name, status, detail])
    # saved at once: if the driver stops, the results obtained so far remain
    if sys.argv[1] == 'full':
        (OUT / f'results-{MODE}.json').write_text(json.dumps(results, indent=1, ensure_ascii=False))
    print(f'[{status}] {name}: {detail}', flush=True)


def case(name, fn):
    try:
        ok, detail = fn()
    except Exception as e:                     # a case that does not start has failed, the others go on
        ok, detail = False, f'error: {e}'
    if ok is False:
        try:
            seen = page()
            seen = {k: seen[k] for k in ('f', 'page', 'y')}
        except Exception as e:
            seen = str(e)
        detail += f' [module: {js("T.fix")}; state: {state()}; page: {seen}]'
    record(name, ok, detail)


def closed_start():
    """Every case starts with the keyboard closed and no active field in the page."""
    hide_keyboard()
    tap(point('blank'), settle=0.8)
    hide_keyboard()


def chrome_cases():
    launch_chrome()
    win = js('T.win', CHROME_CLASS)
    record('Chrome on native Wayland', win['wayland'], f"wm_class {win['cls']}")

    def field():
        closed_start()
        tap(point('a'))
        ok = visible() and page()['f'] == 'a'
        shot('chrome-field')
        return ok, f"keyboard {'open' if visible() else 'closed'}, active element {page()['f']}"

    def typing():
        closed_start()
        tap(point('a'))
        for c in 'hello':
            tap(osk_key(c) if js('T.osk', c) else osk_key(c.upper()), settle=0.5)
        time.sleep(1)
        value = page()['a']
        shot('chrome-text')
        return value.lower() == 'hello', f'in the field: "{value}"'

    def switching():
        closed_start()
        tap(point('a'))
        evaluate('T.visibility.length = 0; 1')
        seen = []
        for element in ('b', 'pwd', 'a'):
            tap(point(element))
            seen.append(page()['f'])
        changes = evaluate('T.visibility')
        ok = visible() and seen == ['b', 'pwd', 'a'] and False not in changes
        return ok, f'active fields {seen}, open {visible()}, visibility changes {changes}'

    def address():
        closed_start()
        tap(address_bar())
        focused = not page()['page']
        shot('chrome-address-bar')
        ok = visible() and focused
        return ok, f"keyboard {'open' if visible() else 'closed'}, focus outside the page {focused}"

    def outside():
        closed_start()
        detail = {}
        for element in ('blank', 'button'):
            tap(point(element))
            detail[element] = visible()
            hide_keyboard()
        tap(point('a'))
        opened = visible()
        tap(point('blank'))
        detail['empty area with the keyboard open'] = visible()
        # with a field still active and the keyboard hidden: a tap outside removes the focus and must not open it
        focus = {}
        ready = True
        for element in ('blank', 'button'):
            closed_start()
            tap(point('a'))
            hide_keyboard()
            ready = ready and page()['f'] == 'a' and not visible()
            tap(point(element))
            detail[f'{element} with an active field'] = visible()
            focus[element] = page()['f']
        ok = opened and ready and not any(detail.values()) and 'a' not in focus.values()
        return ok, (f'open after a tap on {detail}; field active with the keyboard hidden before the tap {ready}, '
                    f'active element afterwards {focus}')

    def hide_and_reopen():
        closed_start()
        tap(point('a'))
        first = visible()
        tap(osk_key('osk-hide'))
        time.sleep(1.5)
        hidden = not visible()
        tap(point('a'))
        shot('chrome-reopened')
        return first and hidden and visible(), f'open {first}, closed after hide {hidden}, open again {visible()}'

    def gestures():
        closed_start()
        detail = {}
        focus = {}                            # without an active field "does not open" would prove nothing

        def check(gesture):
            detail[gesture] = visible()
            focus[gesture] = page()['f']

        tap(point('a'))                       # the field stays active after "hide" too
        hide_keyboard()
        before = page()['y']
        swipe(point('a'), 0, -250)
        check('scroll')
        scrolled = page()['y'] - before
        swipe(point('blank'), 0, 250)         # back to the top
        swipe(point('a'), 120, 0)
        check('horizontal drag')
        tap(point('a'))
        hide_keyboard()
        two_finger_tap(point('a'))
        check('two-finger tap')
        hide_keyboard()
        swipe(point('a'), 0, -150, fingers=2)
        check('two-finger drag')
        hide_keyboard()
        swipe(point('blank'), 0, 600)
        tap(point('a'))
        hide_keyboard()
        tap(point('a'), hold=0.9)
        check('long press')
        js('T.press', 0xff1b)                 # closes the context menu of the long press
        time.sleep(0.5)
        ok = not any(detail.values()) and scrolled > 0 and set(focus.values()) == {'a'}
        return ok, f'open after {detail}; active element {focus}; the page scrolled by {scrolled} px'

    def pointer_and_keyboard():
        closed_start()
        detail = {}
        click(point('a'))
        time.sleep(SETTLE)
        detail['click on the field'] = visible()
        clicked = page()['f']
        js('T.press', 0xff09)                 # Tab
        time.sleep(SETTLE)
        detail['Tab to the next field'] = visible()
        tabbed = page()['f']
        js('T.press', 0x0078)
        time.sleep(SETTLE)
        detail['letter from the physical keyboard'] = visible()
        ok = not any(detail.values()) and clicked == 'a' and tabbed == 'b'
        return ok, f'open after {detail}; active field {clicked} then {tabbed}'

    def touch_after_pointer():
        click(point('blank'))
        time.sleep(1)
        existed = state()['exists']
        tap(point('a'))
        shot('chrome-after-mouse')
        # in touch mode the mouse makes the shell destroy the keyboard; in a11y mode it always stays
        recreated = existed is False if MODE == 'touch' else True
        return recreated and visible(), f'keyboard exists after the mouse {existed}, open after the tap {visible()}'

    def live_toggle():
        closed_start()
        setting('chrome-osk-fix', 'false')
        tap(point('a'))
        off = visible()
        closed_start()
        setting('chrome-osk-fix', 'true')
        tap(point('a'))
        on = visible()
        closed_start()
        setting('chrome-osk-fix', 'false')
        tap(point('a'))
        again = visible()
        setting('chrome-osk-fix', 'true')
        return (not off and on and not again), f'off → {off}, on → {on}, off again → {again} (same shell)'

    def show_mode_never():
        closed_start()
        setting('show-mode', 'never')
        tap(point('a'))
        never = visible()
        setting('show-mode', 'auto')
        closed_start()
        setting('blocked-apps', "['chromium-browser.desktop', 'google-chrome.desktop', 'google-chrome-for-testing.desktop']")
        app = evaluate("imports.gi.Shell.WindowTracker.get_default().focus_app?.get_id() ?? ''")
        if not app.endswith('.desktop') or app.startswith('window:'):
            blocked = None
        else:
            setting('blocked-apps', json.dumps([app]))
            tap(point('a'))
            blocked = visible()
        setting('blocked-apps', '[]')
        detail = f'with "Manual only" open {never}; excluded app ({app or "no .desktop"}): open {blocked}'
        if not never and blocked is None:
            return None, detail
        return (not never and not blocked), detail

    def enable_disable():
        closed_start()
        log = OUT / f'shell-on-{MODE}.log'
        count = lambda: sum(1 for line in log.read_text(errors='replace').splitlines()
                            if any(e in line for e in LOG_ERRORS))
        before = count()
        manager = 'Main.extensionManager'
        for _ in range(10):
            evaluate(f'{manager}.disableExtension("{UUID}"); 1')
            time.sleep(0.4)
            evaluate(f'{manager}.enableExtension("{UUID}"); 1')
            time.sleep(0.4)
        evaluate(f'{manager}.disableExtension("{UUID}"); 1')
        time.sleep(1)
        tap(point('a'))
        disabled = visible()
        hide_keyboard()
        evaluate(f'{manager}.enableExtension("{UUID}"); 1')
        time.sleep(1.5)
        closed_start()
        tap(point('a'))
        enabled = visible()
        new = count() - before
        return (new == 0 and not disabled and enabled), \
            f'new error lines in the log {new}; extension disabled: open {disabled}; enabled again: open {enabled}'

    case('A tap on a field of the page opens the keyboard', field)
    case('A tap on the address bar opens the keyboard', address)
    case('Text typed with the keyboard reaches the field', typing)
    case('The keyboard stays open when moving between fields', switching)
    case('A tap outside the fields closes it or does not open it', outside)
    def false_positives():
        """Not tests: measures what happens in the known cases where the focus stays on a field."""
        closed_start()
        tap(point('none'))
        record('Field with inputmode="none"', 'note',
               f'keyboard {"open" if visible() else "closed"}: Chrome does not report that the field does not want it')
        x, y, w, _h = js('T.win', CHROME_CLASS)['frame']
        for name, where in (('tab strip (empty area)', [x + w - 300, y + 20]),
                            ('toolbar, outside the address bar', [x + 8, y + 63])):
            closed_start()
            tap(point('a'))
            hide_keyboard()
            tap(where)
            record(f'Tap on the {name} with a field still active and the keyboard hidden', 'note',
                   f'keyboard {"open" if visible() else "closed"}, active field "{page()["f"]}"')

    def unfocused_chrome():
        closed_start()
        launch_gtk()
        hide_keyboard()
        before = state()['cls']
        tap(point('a'))
        opened, after = visible(), state()['cls']
        hide_keyboard()
        quit_app('gtk', '^gjs$')
        js('T.activate', CHROME_CLASS, True)
        return before == 'gjs' and opened, f'focused window before {before}, after {after}; open {opened}'

    false_positives()
    case('A tap on a field opens the keyboard even if Chrome was not focused', unfocused_chrome)
    case('After "hide" it stays closed; tapping the same field again reopens it', hide_and_reopen)
    case('Scrolling, long press and multi-finger gestures do not open it', gestures)
    case('Simulated pointer and physical keyboard do not open it', pointer_and_keyboard)
    after_mouse = ' (keyboard recreated by the shell)' if MODE == 'touch' else ''
    case(f'A tap after using the mouse opens it{after_mouse}', touch_after_pointer)
    case('Changing the option takes effect without restarting the shell', live_toggle)
    case('"Manual only" and the excluded apps still apply', show_mode_never)
    case('Repeated enabling and disabling without errors in the logs', enable_disable)

    # protocol trace as evidence of the bug: without the lines that carry the text of the field
    trace = [line for line in (OUT / f'chrome-{MODE}.log').read_text(errors='replace').splitlines()
             if ('text_input' in line and 'surrounding' not in line and 'commit_string' not in line
                 and 'preedit' not in line)]
    (OUT / f'chrome-protocol-{MODE}.txt').write_text('\n'.join(trace) + '\n')
    quit_app('chrome', CHROME_CLASS)


def preferences():
    """Opens the preferences window and turns the option on by tapping its row (position read with AT-SPI)."""
    setting('chrome-osk-fix', 'false')
    subprocess.run(['gsettings', 'set', 'org.gnome.desktop.interface', 'toolkit-accessibility', 'true'], check=True)
    subprocess.run(['gnome-extensions', 'prefs', UUID], check=True)
    pattern = r'(org\.gnome\.Shell\.Extensions|extensions)'
    if not wait_for(lambda: js('T.win', pattern), 30):
        return False, 'the preferences window does not open'
    time.sleep(3)
    js('T.activate', pattern, True)
    time.sleep(2)
    x, y, w, h = js('T.win', pattern)['frame']
    title = 'Fix the on-screen keyboard in Chrome'
    # scroll with a finger until the row is on screen, along the margin: over a numeric field a GTK swipe changes
    # the value instead of scrolling the page
    row = None
    for _ in range(12):
        row = atspi_find(title)
        if row and row['showing'] and 100 < row['y'] + row['h'] / 2 < h - 80:
            break
        swipe([x + 200, y + int(h * 0.75)], 0, -300, settle=2.0)
    shot('preferences')
    if not row:
        return False, 'row not found in the accessibility tree'
    tap([x + row['x'] + row['w'] // 2, y + row['y'] + row['h'] // 2], settle=1.5)
    shot('preferences-on')
    value = subprocess.run(['gsettings', '--schemadir',
                            str(Path.home() / f'.local/share/gnome-shell/extensions/{UUID}/schemas'),
                            'get', SCHEMA, 'chrome-osk-fix'], capture_output=True, text=True).stdout.strip()
    js('T.closeWindows', pattern)
    return value == 'true', f'row "{title}" found; after the tap chrome-osk-fix = {value}'


def atspi_find(name):
    import gi
    gi.require_version('Atspi', '2.0')
    from gi.repository import Atspi

    def walk(node, depth=0):
        if node is None or depth > 45:
            return None
        if node.get_name() == name:
            return node
        for i in range(node.get_child_count()):
            found = walk(node.get_child_at_index(i), depth + 1)
            if found:
                return found
        return None

    desktop = Atspi.get_desktop(0)
    desktop.clear_cache()
    node = walk(desktop)
    if not node:
        return None
    e = node.get_extents(Atspi.CoordType.WINDOW)
    return {'x': e.x, 'y': e.y, 'w': e.width, 'h': e.height,
            'showing': node.get_state_set().contains(Atspi.StateType.SHOWING)}


def full():
    setting('chrome-osk-fix', 'true')
    if CHROME:
        chrome_cases()
    else:
        record('Cases in Chrome', None, 'no Chrome or Chromium browser')
    setting('chrome-osk-fix', 'true')
    on = {'gtk': behaviour_gtk()}
    if FIREFOX:
        on['firefox'] = behaviour_browser('firefox', 'firefox', launch_firefox)
    on['layout'] = layout_dump()
    (OUT / f'matrix-on-{MODE}.json').write_text(json.dumps(on, indent=1, ensure_ascii=False))
    case('The preferences window opens and shows the option', preferences)


# --- report -------------------------------------------------------------------------------------------------

def report():
    def load(name):
        path = OUT / f'{name}-{MODE}.json'
        return json.loads(path.read_text()) if path.is_file() else None

    off, on = load('matrix-off'), load('matrix-on')
    missing = [name for name, data in (('matrix-off', off), ('matrix-on', on)) if not data]
    if missing:        # without these the comparisons below are not made: it must not count as passed
        record('Comparisons between option off and on', False,
               f'not run, missing: {", ".join(missing)}')
    if off and CHROME:
        record('Bug reproduced with the option off: a tap opens the keyboard in GTK but not in Chrome',
               off['gtk']['field'] and not off['chrome']['field A'], f"GTK: {off['gtk']}; Chrome: {off['chrome']}")
    if off and on:
        record('Layout and key widths unchanged (option off and on)',
               off['layout'] == on['layout'],
               f"{len(on['layout'])} levels, {sum(len(v['keys']) for v in on['layout'].values())} keys compared")
        record('With the option on the GTK app behaves as with the option off', off['gtk'] == on['gtk'],
               f"off {off['gtk']}; on {on['gtk']}")
        if FIREFOX:
            record('With the option on Firefox behaves as with the option off',
                   off['firefox'] == on['firefox'], f"off {off['firefox']}; on {on['firefox']}")
        else:
            record('With the option on Firefox behaves as with the option off', None,
                   'Firefox not available')


def main():
    phase = sys.argv[1]
    partial = OUT / f'results-{MODE}.json'
    if phase != 'report':
        evaluate((HERE / 'helpers.js').read_text())
        if MODE == 'touch':
            js('T.simulateTouchMode')
        evaluate('Main.overview.hide(); 1')
        time.sleep(2)
    if phase == 'matrix':
        (OUT / f'matrix-off-{MODE}.json').write_text(
            json.dumps(matrix(), indent=1, ensure_ascii=False))
    elif phase == 'full':
        partial.unlink(missing_ok=True)
        full()
        (OUT / f'complete-{MODE}').write_text('')
    else:
        report()
        all_results = results + (json.loads(partial.read_text()) if partial.is_file() else [])
        if not (OUT / f'complete-{MODE}').is_file():
            all_results.append(['Cases with the option on', 'failed', 'run not completed'])
        versions = (OUT / 'versions.txt').read_text() if (OUT / 'versions.txt').is_file() else ''
        mode = ('simulated touch mode (seat.get_touch_mode), screen-keyboard-enabled = false' if MODE == 'touch'
                else 'screen-keyboard-enabled = true (automatic opening in touch mode is not covered)')
        lines = [f'# Test of chrome-osk-fix: {mode}', '', '```', versions.strip(), '```', '',
                 '| Case | Result | Details |', '|---|---|---|']
        lines += [f'| {n} | {s} | {d.replace("|", "/")} |' for n, s, d in all_results]
        (OUT / f'report-{MODE}.md').write_text('\n'.join(lines) + '\n')
        print('\n'.join(lines))
        sys.exit(1 if any(s == 'failed' for _n, s, _d in all_results) else 0)


if __name__ == '__main__':
    main()
