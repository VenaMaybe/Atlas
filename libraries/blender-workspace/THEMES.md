# Workspace themes

The demo starts in **Visual Studio**. The toolbar's Theme selector switches back to
the original Blender presentation. Theme choice is remembered separately from layout data.

For an embedding application, load `workspace.css`, then `themes/visual-studio.css` and use:

```js
const workspace = createWorkspace(element, {
    layout,
    editors,
    theme: 'visual-studio'
});

workspace.setTheme('blender');
workspace.setTheme('visual-studio');
```

Switching changes presentation, keeps the mounted editors and their contents, and does not
add an undo entry. Editor definitions can supply a Material Symbols name in `symbol`;
their existing `icon` remains the Blender-theme glyph. Custom themes can use another theme
name and style the root and menu's `data-workspace-theme` attribute.

## CSS inspected

The reference was the actual CSS and live computed styles of
<https://dockview.dev/demo/?variant=desktop&theme=visualStudio>, inspected November 30, 2026.
The relevant source is Dockview's
[`theme.scss`](https://github.com/dockview/dockview/blob/master/packages/dockview-core/src/theme.scss),
especially `.dockview-theme-vs` and its inherited dark/core mixins. The deployed stylesheet
was `https://dockview.dev/assets/css/styles.6b7767fa.css`.

| Reference CSS | Workspace translation |
| --- | --- |
| Tab height `20px`, font size `11px` | 20px editor-type tab inside a 22px header, including its bottom border |
| Live page font `Inter`, line height `1.7` | Locally hosted Inter, 11px/1.7 UI text |
| Header background `#2d2d30` | Header and compact demo toolbar |
| Active tab `#007acc`, text `#fff` | Focused editor-type tab and 2px header underline |
| Inactive visible tab `#3f3f46`, text `#fff` | Other editor-type tabs and their underlines |
| Group content `#1e1e1e` | Editor surfaces; the demo 3D scene keeps its own scene background |
| Separator border `#444` | 1px seams between areas |
| Radius `0px`, spacing padding `0px` | Square, tightly joined areas |
| Icon hover `rgba(90, 93, 94, .31)` | Header/toolbar action hover |
| Drop overlay `rgba(83, 89, 93, .5)`, no border | Dock/swap preview |
| Context-menu item height `25px`, padding `0 12px` | Area menu |

This is a theme for our area model, not a Dockview integration. Our editor-type selector
takes the place of its tab: it does not introduce tabs or different docking semantics.
Resize handles keep the existing 7px hit area, while their visible seam is one pixel.
The neutral hover line remains available as a usability aid; Dockview's VS sash is transparent.
Visual Studio activates the blue tab by clicking/focusing an area; hovering still chooses
which area receives spatial shortcuts. The original Blender theme retains its hover outline.

## Fonts and icons

The live demo uses **Google Material Symbols Outlined** for its action icons (for example
`expand_content`, `collapse_content` and `open_in_new`). Its built-in close/chevron controls
also use inline SVG; they are not evidence of a separate icon-library dependency.
Our existing header and toolbar actions use a local Material Symbols font with optical
size 20, weight 400, fill 0 and grade 0. The files require no network requests at runtime.

- `assets/inter-latin.woff2`: official Google Fonts Inter, weights 400–600, Latin subset.
  License: `assets/Inter-OFL.txt` (SIL Open Font License).
- `assets/material-symbols-outlined.woff2`: official Google Fonts Material Symbols Outlined,
  complete static font at optical size 20, weight 400, fill 0 and grade 0.
  Editor types and workspace actions, including Add, use this same collection.
  Refresh from the [Google Fonts CSS API](https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20,400,0,0&display=block)
  using a modern browser user agent and download its referenced WOFF2 file. Keeping the
  full collection avoids missing ligatures when introducing an editor or action.
  License: `assets/Material-Symbols-LICENSE.txt` (Apache License 2.0).
- Icon source: <https://github.com/google/material-design-icons>.

The font declarations and theme overrides live in one stylesheet. Its `--workspace-*`
tokens can be overridden per workspace without changing the layout engine.

## Dropdowns and application bars

Visual Studio dropdowns use `dropdown.js` for a themed popup rather than the operating
system's select menu. Arrow keys, Home/End, typing, Enter, Escape, Tab and outside clicks
are supported. The original select remains the value/change-event API, and the Blender
theme uses that native control directly.

For an application's own select:

```js
import { createDropdown } from './dropdown.js';

const dropdown = createDropdown(select);
// Standard select change listeners keep working.
// After assigning select.value in code, call dropdown.refresh().
// Call dropdown.dispose() when removing the control.
```

The theme comes from the nearest `data-workspace-theme` ancestor. Popup colours use the
existing dark palette and the dropdown background/border/selection roles described in
[Microsoft's dropdown theme reference](https://code.visualstudio.com/api/references/theme-color#dropdown-control).

The library also provides optional outer-bar styles. **The application owns the contents
and actions**; the workspace does not insert a project title, save button or footer message.

```html
<div class="workspace-shell" data-workspace-theme="visual-studio">
    <header class="workspace-toolbar">
        <span>My universe</span>
        <div class="workspace-toolbar-actions">
            <button type="button">Save project</button>
        </div>
    </header>
    <main id="my-workspace"></main>
    <footer class="workspace-statusbar">
        <span id="my-status">Ready</span>
        <span>Light years</span>
    </footer>
</div>
```

The application chooses the shell's page layout and dimensions, connects its Save button
to its project store, and can route the workspace's `onStatus` callback into `my-status`.
Neither bar is required. These reusable styles do not depend on the demo's `lab-*` classes.
