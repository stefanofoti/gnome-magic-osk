# CLAUDE.md

Instructions for Claude Code in this repository: a GNOME Shell 50 and 51 extension that changes the built-in on-screen keyboard.

Read first:

- `CONTRIBUTING.md`: the rules of the code. They are mandatory.
- `docs/architecture.md`: how the code works and the GNOME Shell constraints behind it. Read it before touching `hooks.js` or `features/`.
- `docs/development.md`: build, tests, debugging, release.
- `docs/layouts.md` and `docs/settings.md`: reference for layouts and settings.

## Easy to get wrong

- The UUID, schema id, file names, CSS classes and journal prefix all use `gnome-magic-osk`. Changing them again loses the settings and personal layouts of users.
- The layouts in `layouts/` must keep the same geometry and special keys. Do not change them unless asked.
- `vfunc_*` methods cannot be replaced on a prototype, and handlers bound in a constructor keep the original method.
- Wraps of the same method depend on the activation order in `extension.js`.
- `keyboard.js` of GNOME Shell is not in the repository. Get it with `tools/check-compat.sh fedora:45`, which writes it to `compat/reference/`; do not rely on memory.
- `dist/` and `compat/` are generated: do not edit or commit them.

## Testing

- After every change run the checks without GNOME, then the shell tests on both GNOME versions.
- With no GNOME on the host, use `tools/container-test.sh` (Podman or Docker) or `tools/chroot-test.sh` (root, needs only the Ubuntu archive). Ubuntu and Fedora ship different point releases, so read different results with care.
- If neither can run, say so. Never claim a test that did not run.
- Real touch, IBus and apps cannot be tested automatically. Say what was not tested and leave it to the user, with the zip and the exact commands. Do not install anything on the user's device.

## Working

- Small commits with a clear message. Push only to the configured remote.
- Update the documents affected by a change in the same commit.
