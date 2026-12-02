// @ts-check
/** @typedef {'dark' | 'light'} MapTheme */
/** @typedef {'ui' | 'atlas'} ThemeScope */

/** The light palette borrows the atlas lab's paper and muted teal grid colors. */
export const mapThemeColors = {
    dark: {
        background: '#181a1b', grid: '#939393', axis: '#eeeeee', ruler: '#b7bdbb', rulerText: '#c5ceca',
        nameBackground: '#101b29cc', nameText: '#cfdfed', label: '#d5dfdb'
    },
    light: {
        background: '#faf9f5', grid: '#9caeaf', axis: '#607e80', ruler: '#607e80', rulerText: '#384c4d',
        nameBackground: '#faf9f5e6', nameText: '#344c50', label: '#384c4d'
    }
};

/** Independent UI and atlas preferences, separate from project history and window layout. */
export function createMapTheme() {
    const key = 'starmap.themes.v2';
    /** @type {{ui: MapTheme, atlas: MapTheme}} */
    const themes = { ui: 'dark', atlas: 'dark' };
    try {
        // Carry the previous single preference into both controls on first use.
        if (localStorage.getItem('starmap.theme.v1') === 'light') themes.ui = themes.atlas = 'light';
        const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (saved && typeof saved === 'object') {
            for (const scope of /** @type {const} */ (['ui','atlas'])) {
                if (saved[scope] === 'light' || saved[scope] === 'dark') themes[scope] = saved[scope];
            }
        }
    } catch { /* Storage is optional. */ }
    const apply = () => {
        document.documentElement.dataset.mapTheme = themes.ui;
        document.documentElement.dataset.atlasTheme = themes.atlas;
    };
    apply();
    /** @type {Set<(scope: ThemeScope) => void>} */
    const listeners = new Set();
    return {
        /** @param {ThemeScope} scope */
        get: scope => themes[scope],
        /** @param {ThemeScope} scope @param {MapTheme} next */
        set(scope,next) {
            if (themes[scope] === next) return;
            themes[scope] = next; apply();
            try { localStorage.setItem(key, JSON.stringify(themes)); } catch { /* Storage is optional. */ }
            for (const listener of listeners) listener(scope);
        },
        /** @param {(scope: ThemeScope) => void} listener */
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
    };
}
