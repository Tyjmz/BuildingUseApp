# BuildingUse Ionic

An Ionic React recreation of the attached *SpaceUse 2.1 desktop application. The app reuses the supplied Cal Poly Humboldt floorplan SVGs, area polygons, furniture catalog, and example layout.

## Run it

```sh
npm install
npm run dev
```

For a production bundle, run `npm run build`. The Ionic React app can be wrapped in Capacitor when native iOS or Android packaging is needed.

## Project structure

- `src/App.tsx` composes the screens and keeps navigation and transient UI state together.
- `src/components/FloorMap.tsx` renders the floorplan with independent SVG layers for areas and furniture markers.
- `src/components/BuildingManager.tsx` manages browser-local buildings and uploaded floor plans.
- `src/services/buildingStore.ts` stores building/floor metadata locally and floor plan files in IndexedDB.
- `src/services/spaceUseService.ts` owns the floor data conversion, survey summaries, local persistence, and exports.
- `src/data/` contains the original floor, area, furniture, and sample layout data.
- `public/assets/` contains the original floorplans, logo, and furniture assets.

Completed surveys, in-progress survey drafts, customized furniture layouts, and the prototype furniture catalog are stored locally in the browser; this data is not shared with other users or devices. Catalog definitions use browser `localStorage`, while optional catalog photos use IndexedDB. Existing built-in furniture and saved survey/layout records remain supported.

The **Furniture / Items** editor is shown only in Vite development mode. It is a local-development UI gate, not authentication or role enforcement; entering a name does not authorize catalog administration. The configured Cal Poly Humboldt Library workspace gets a one-time migration of its built-in furniture into native vector map shapes with editable colors, retaining legacy type IDs so existing layouts and surveys need no data rewrite. New workspace IDs start empty and are not seeded automatically. Catalog edits create new definitions and archive prior versions so existing layouts and surveys retain their original furniture type. Optional photos remain separate from map shapes. Unmeasured items use a consistent approximate footprint shown only in that tab. Saved dimensions are intended for future scaled placement and do not indicate accurate scale before floor-plan calibration.

Survey drafts are debounced and can be resumed or discarded after reopening the app. JSON imports accept surveys previously exported by this Ionic app. Survey exports are available as JSON and CSV.

The workspace starts with one **Cal Poly Humboldt Library** building and its three original floors. Additional buildings and floors receive stable IDs independent of their display names. Building and floor metadata is stored in browser localStorage; uploaded SVG, PNG, and JPEG floor plans are stored as files in IndexedDB (maximum 10 MB per file). Invalid images and unsupported formats are rejected; PDF uploads are not supported. Uploaded plans can be annotated manually with the existing Layout Builder.

Buildings and floors can be permanently deleted from **Buildings & floors** by typing `delete` in the confirmation prompt. Deleting removes the selected building or floor, its uploaded plan, and its saved layouts; completed surveys and their historical layout snapshots are retained. A building or floor referenced by an unfinished survey cannot be deleted until that survey is saved or discarded. The final building can be deleted; create another building from the manager to continue.

Legacy survey records, drafts, built-in furniture, and Library layouts are retained. The original Library layouts continue to load by their old floor-name keys; when edited or published, scoped copies are saved under the Library building/floor IDs without deleting the old keys. Existing surveys are not rewritten; new surveys include building and floor IDs and names, and keep their layout snapshot. Older drafts without IDs are resumed against the original Library floors.

Buildings, uploaded plans, layouts, and surveys remain local to this browser profile. This does not add shared storage, accounts, authentication, or secure roles.

## Main workflows

1. Enter the surveyor name.
2. Start or resume a survey, choose a floor, select an area or furniture marker, and record each seat as not observed, unoccupied, or occupied.
3. Save, review, export, or compare surveys.
4. Open Layout Builder to place or remove furniture and save the selected building's floor layout.
5. In development mode, open **Furniture / Items** to create and manage locally saved item definitions.
6. Open **Buildings & floors** under Tools to create a building or add a named floor and its plan.

The imported historical layout contains pre-positioned furniture for each of the three included floors. Layout Builder supports placing and removing furniture and editing room areas.
