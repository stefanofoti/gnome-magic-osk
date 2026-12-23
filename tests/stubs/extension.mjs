export class InjectionManager {
    _saved = [];

    overrideMethod(prototype, name, factory) {
        const original = prototype[name];
        this._saved.push([prototype, name, original]);
        prototype[name] = factory(original);
    }

    clear() {
        for (const [prototype, name, original] of this._saved.splice(0).reverse())
            prototype[name] = original;
    }
}
export class Extension {}
export class ExtensionPreferences {}
export const gettext = s => s;
