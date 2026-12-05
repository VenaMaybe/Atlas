# Live YAML and settings

Implemented December 4, 2026. This replaces the earlier Apply/Cancel form workflow described in the original P02/P03 delivery notes.

Scene outline, atlas styles, galaxy materials and object presentation all follow the same live-document behavior:

- Every YAML window for a target shares its document session. Settings forms patch that same session and its comment-preserving syntax tree.
- Valid settings changes immediately update the project, map and every YAML view. There is no separate form preview, Apply or Cancel. Closing a window or changing selection does not revert edits.
- Valid YAML typing updates the project, map and forms after a 350 ms validation debounce, like the scene outline. YAML remains writable after settings changes.
- Undo/redo restores values and authored source together. Continuous changes to one form control are grouped into an undo batch; YAML typing has a similar short grouping interval.
- Invalid YAML stays visible and shared between windows. The last valid map remains rendered. Settings for that target pause after validation reports an error; correcting the YAML automatically resumes synchronization. **Reload saved** explicitly discards an invalid draft. It is not needed for ordinary edits.
- A valid pending YAML edit is flushed before a settings patch, so a quick switch from typing to a form cannot overwrite pending text. An invalid/conflicting draft blocks the patch and remains intact.
- Built-in styles/materials remain read-only until copied. **Object presentation** has an object selector and also follows map selection. Inherited symbol controls require **Customize**; designation fields and typography are directly editable.
- Recovered valid drafts resume validation/synchronization; recovered invalid drafts immediately report diagnostics and retain their text. Draft recovery and shared asset deletion retain their existing protections.

`scripts/liveDocumentForm.js` is the common form adapter for all three atlas settings editors. It delegates to the existing shared `atlasDocuments` session's `patch`, `changeText`, `flush` and subscription contract, rather than owning a second editable state. Scene YAML retains its existing shared document implementation and outline identity handling. The transient preview API remains for programmatic compatibility/tests; ordinary YAML and settings windows do not create or own previews.

Verification includes two actual Ace windows beside each of the style, material and object forms (`tests/atlasLiveSync.browser.mjs`). It covers YAML → form, form → both writable YAML views, immediate project changes, undo batching, comment preservation and automatic recovery after correcting invalid YAML. Existing document recovery, symbol, typography/key, material rendering and editor-layout browser suites exercise the updated live workflow.


Undo/redo draft guards inspect the prospective history snapshot. An unfinished
style, material, object-presentation or galaxy YAML draft protects changes to its
own typed value and source text; it does not disable unrelated history actions
such as adding/removing a star. Its draft remains intact through those actions.
An overlapping action reports the affected document in the status bar. Covered
by `tests/starHistory.browser.mjs` using actual Add/right-click placement and
separate Control and Z/Y key presses.
