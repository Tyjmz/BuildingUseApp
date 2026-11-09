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

Completed surveys, in-progress survey drafts, and customized furniture layouts are stored separately in browser `localStorage`. Survey drafts are debounced and can be resumed or discarded after reopening the app. JSON imports accept surveys previously exported by this Ionic app. Survey exports are available as JSON and CSV.

## Main workflows

1. Enter the surveyor name.
2. Start or resume a survey, choose a floor, select an area or furniture marker, and record each seat as not observed, unoccupied, or occupied.
3. Save, review, export, or compare surveys.
4. Open Layout Builder to place or remove furniture and save the floor layout.

The imported historical layout contains pre-positioned furniture for each of the three included floors. Layout Builder supports placing and removing furniture and editing room areas. Adding uploaded floorplans is not included in this recreation.
