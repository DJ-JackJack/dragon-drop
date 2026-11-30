/**
 * The keyboard and mouse sheet (press ? or use the ? button in the top bar). The tool keys come from the same lists the toolbar and the key
 * handler use, so they can't drift; the rest is what the views and App's key handler really do.
 */
import { BATTLE_TOOL_GROUPS } from "./Battle.tsx";
import { CITY_TOOL_GROUPS } from "./cityUi.ts";
import { TOOL_GROUPS } from "./toolDefs.ts";
import { forAssistant } from "./assistantName.ts";

const Key = ({ children }: { children: string }) => <kbd>{children}</kbd>;

function Row({ keys, what }: { keys: string[]; what: string }) {
  return (
    <div className="keyrow">
      <span className="keys">{keys.map((k, i) => <span key={k}>{i > 0 && <span className="or"> or </span>}<Key>{k}</Key></span>)}</span>
      <span>{what}</span>
    </div>
  );
}

export function ShortcutHelp({ battle, city = false, onClose }: { battle: boolean; city?: boolean; onClose: () => void }) {
  const tools: { id: string; label: string; key: string }[] = (city ? CITY_TOOL_GROUPS : battle ? BATTLE_TOOL_GROUPS : TOOL_GROUPS).flatMap((g) => g.tools as { id: string; label: string; key: string }[]);
  return (
    <div className="modal-back" onMouseDown={onClose} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <div className="modal wide shortcuts" role="dialog" aria-modal="true" data-testid="shortcuts" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Keyboard and mouse</h2>

        <fieldset>
          <legend>Moving around</legend>
          <Row keys={["Wheel"]} what="Zoom in and out, toward the pointer" />
          <Row keys={["+", "-"]} what="Zoom in / out" />
          <Row keys={["0", "Ctrl+0"]} what="Fit the whole map in the window" />
          <Row keys={["Arrow keys"]} what="Move the view; with something selected they nudge it instead (hold Shift for bigger steps)" />
          <Row keys={["Space + drag", "Middle-drag", "Right-drag"]} what="Move the view with any tool" />
          <Row keys={["H"]} what="The Pan tool: drag to move the view" />
        </fieldset>

        <fieldset>
          <legend>Editing</legend>
          <Row keys={["Ctrl+Z"]} what={forAssistant("Undo (Claude's edits too)")} />
          <Row keys={["Ctrl+Shift+Z", "Ctrl+Y"]} what="Redo" />
          <Row keys={["Shift + click"]} what="Select several: add something to the selection, or take it out" />
          <Row keys={battle || city ? ["Drag a box"] : ["Shift + drag a box"]} what={battle || city ? "With the Select tool, on bare ground: select everything inside the box (Shift adds to what is selected)" : "With the Select tool, on bare ground: select the places and labels inside the box"} />
          <Row keys={["Drag"]} what="Move everything that is selected together" />
          <Row keys={["Ctrl+C", "Ctrl+V"]} what={city ? "Copy and paste the selected buildings, streets, walls, trees and names (it lands under the pointer; a copied building, street or wall has no name)" : battle ? "Copy and paste the selected objects, lights, walls and light zones (it lands under the pointer)" : "Copy and paste the selected place or label (it lands under the pointer; a place is named \"... (copy)\")"} />
          <Row keys={["Ctrl+V"]} what="With a picture copied (after any map things): add it to References. Dropping a picture anywhere in the window does the same" />
          <Row keys={["U"]} what="Show or hide the trace picture (a reference picture laid over the map: Trace over map in References)" />
          <Row keys={["Ctrl+D"]} what={city ? "Duplicate the selection, 5 m along and down" : "Duplicate the selection, a little along and down"} />
          {city && <Row keys={["Q", "E"]} what="Turn the selected buildings (or the one you are about to place) 15° left / right. Arrow keys nudge the selection half a metre (Shift: 5 m)" />}
          <Row keys={["Ctrl+S"]} what="Save now (the map also saves itself a moment after every change)" />
          <Row keys={["Ctrl+K"]} what="Find anything: a tool, a setting, a part of the Map panel, a place, street or building, another map" />
          <Row keys={["[", "]"]} what="Smaller / larger brush" />
          {!city && <Row keys={["G"]} what="Show or hide the grid" />}
          <Row keys={["Esc"]} what="Cancel what you are drawing, or clear the selection" />
          <Row keys={["Enter", "Double-click"]} what="Finish a wall, line or outline" />
          <Row keys={["Backspace"]} what="Remove the last point while drawing; with something selected, delete it" />
          <Row keys={["Delete"]} what="Delete what is selected" />
          {battle && !city && <Row keys={["Q", "E"]} what="Turn the selected object (or the one you are about to place) 15° left / right; a prefab about to be placed turns a quarter" />}
          {battle && <Row keys={["X"]} what="Flip the selected object (or the object or prefab you are about to place)" />}
          {battle && <Row keys={["Page Up", "Page Down"]} what="Switch to the level above / below (a battlemap can have several levels: use the Levels panel in the corner of the map)" />}
          {battle && <Row keys={["Shift", "Alt"]} what="Hold either while placing or moving things (for Shift, once the drag has started) to put them anywhere instead of snapping to the grid" />}
        </fieldset>

        <fieldset>
          <legend>Tools</legend>
          <div className="toolkeys">
            {tools.filter((t) => t.key).map((t) => (
              <span key={t.id} className="toolkey"><Key>{t.key}</Key> {t.label}</span>
            ))}
          </div>
        </fieldset>

        <div className="row end">
          <button className="primary" onClick={onClose} autoFocus>Close</button>
        </div>
      </div>
    </div>
  );
}
