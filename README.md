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
- `src/services/spaceUseService.ts` owns the floor data conversion, survey summaries, local persistence, and exports.
- `src/data/` contains the original floor, area, furniture, and sample layout data.
- `public/assets/` contains the original floorplans, logo, and furniture assets.

Completed surveys, in-progress survey drafts, customized furniture layouts, and the prototype furniture catalog are stored locally in the browser; this data is not shared with other users or devices. Catalog definitions use browser `localStorage`, while optional catalog photos use IndexedDB. Existing built-in furniture and saved survey/layout records remain supported.

The **Furniture / Items** editor is shown only in Vite development mode. It is a local-development UI gate, not authentication or role enforcement; entering a name does not authorize catalog administration. The configured Cal Poly Humboldt Library workspace gets a one-time migration of its built-in furniture into native vector map shapes with editable colors, retaining legacy type IDs so existing layouts and surveys need no data rewrite. New workspace IDs start empty and are not seeded automatically. Catalog edits create new definitions and archive prior versions so existing layouts and surveys retain their original furniture type. Optional photos remain separate from map shapes. Unmeasured items use a consistent approximate footprint shown only in that tab. Saved dimensions are intended for future scaled placement and do not indicate accurate scale before floor-plan calibration.

Survey drafts are debounced and can be resumed or discarded after reopening the app. JSON imports accept surveys previously exported by this Ionic app. Survey exports are available as JSON and CSV.

## Main workflows

1. Enter the surveyor name.
2. Start or resume a survey, choose a floor, select an area or furniture marker, and record each seat as not observed, unoccupied, or occupied.
3. Save, review, export, or compare surveys.
4. Open Layout Builder to place or remove furniture and save the floor layout.
5. In development mode, open **Furniture / Items** to create and manage locally saved item definitions.

The imported historical layout contains pre-positioned furniture for each of the three included floors. Layout Builder supports placing and removing furniture and editing room areas. Adding uploaded floorplans is not included in this recreation.
