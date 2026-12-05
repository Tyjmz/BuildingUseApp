# BuildingUse Ionic

An Ionic React recreation of the attached *SpaceUse 2.1 desktop application. The app reuses the supplied Cal Poly Humboldt floorplan SVGs, area polygons, furniture catalog, and example layout.

## Run it

```sh
npm install
cp .env.example .env.local   # then fill in your Supabase project URL and publishable key
npm run dev
```

For a production bundle, run `npm run build`. The Ionic React app can be wrapped in Capacitor when native iOS or Android packaging is needed.

## Shared demo backend (Supabase)

All data is shared by the approved team members and stored in Supabase: buildings, floors and floor-plan files, layouts, surveys, and the furniture catalog and its photos. People sign in with **Google** only. Access is limited to an email allowlist enforced by the database itself (Row Level Security on tables and on Storage), so hiding screens in the UI is never the only protection. Each person's unfinished survey draft is private to them.

- Configuration uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (see `.env.example`). Only the public publishable key is used; never put a service-role key in the app, `.env` files, or CI.
- Database setup, the allowlist, and the manual dashboard steps are in [supabase/README.md](supabase/README.md).
- **Roles:** every approved user has exactly one role: Admin or Surveyor. Surveyors have the regular shared-workspace permissions; Admins also have the current admin-only permissions, including managing users, furniture catalog changes, and building/floor deletion.
- **Local data:** older versions kept data in browser `localStorage`/IndexedDB. Open **Import local data** to back it up (including uploaded files) and copy it into the shared workspace. The import never overwrites shared records and never deletes the local copy. Browser storage is per address, so data saved on `localhost` must be imported while signed in on `localhost`, or via the backup file.

### Deploying to GitHub Pages

`.github/workflows/deploy.yml` builds and deploys on every push to `main`. In the repository settings, set Pages to **GitHub Actions** and add the two `VITE_SUPABASE_*` values as Actions **Variables**. The build sets `VITE_BASE_PATH` to `/<repository-name>/` automatically, and the site address is `https://<OWNER>.github.io/<REPO>/` (use the same address in Supabase Auth URL settings). Set `VITE_BASE_PATH` yourself for any other sub-path; it defaults to `/`.

The source GitHub repository is private, but the published GitHub Pages site is public. A private repository does not make its Pages site private: the frontend bundle and static assets are publicly accessible. Do not put secrets or private data in the client bundle; access to Supabase data is enforced by database and Storage policies.

## Project structure

- `src/App.tsx` composes the screens and keeps navigation and transient UI state together.
- `src/auth/AuthGate.tsx` handles Google sign-in, the allowlist check, and loading the shared data.
- `src/data/` holds the persistence layer: `backend.ts` (interface), `supabaseBackend.ts`, `store.ts` (in-memory snapshot read synchronously by the screens), and `memoryBackend.ts` (a test double that follows the database rules). The original floor, area, furniture, and sample layout JSON also live here.
- `src/legacy/` reads the old browser storage read-only and plans/runs the import into Supabase.
- `src/components/FloorMap.tsx` renders the floorplan with independent SVG layers for areas and furniture markers.
- `src/components/BuildingManager.tsx` manages buildings and uploaded floor plans.
- `src/services/` holds the building, layout, catalog, draft, and survey logic on top of the data layer.
- `supabase/` contains the SQL migrations, the allowlist template, and RLS checks.
- `public/assets/` contains the original floorplans, logo, and furniture assets.

The **Furniture / Items** editor is admin-only, and the database enforces it. The Cal Poly Humboldt Library catalog is seeded with its built-in furniture as native vector map shapes with editable colors, retaining legacy type IDs so existing layouts and surveys need no data rewrite. Catalog edits create new definitions and archive prior versions so existing layouts and surveys retain their original furniture type. New furniture type numbers are assigned by the database so concurrent editors cannot collide. Optional photos (PNG, JPEG, or WebP up to 5 MB) remain separate from map shapes. Unmeasured items use a consistent approximate footprint shown only in that tab. Saved dimensions are intended for future scaled placement and do not indicate accurate scale before floor-plan calibration.

Survey drafts are debounced and saved privately for the signed-in user; they can be resumed or discarded after reopening the app. JSON imports accept surveys previously exported by this Ionic app. Survey exports are available as JSON and CSV.

The survey toolbar provides **Save survey** and **Exit survey**. When there are changes, exiting offers continue or exit without saving, which discards the survey; leaving an unchanged survey keeps its draft available. Draft removal continues after exit, and a warning appears if it fails or has not finished. A new survey must wait until removal finishes. Selecting one furniture item shows its catalog photo in the observation details when available.

The workspace starts with one **Cal Poly Humboldt Library** building and its three original floors. Use the global header to select a building on any page. Switching buildings while a survey is active requires discarding it or continuing the survey; use **Save survey** first to keep it. Save a Layout Builder draft before switching to keep unsaved layout edits. Additional buildings and floors receive stable IDs independent of their display names. Uploaded SVG, PNG, and JPEG floor plans are stored in a private Storage bucket (maximum 10 MB per file). Invalid images and unsupported formats are rejected; PDF uploads are not supported. Uploaded plans can be annotated manually with the existing Layout Builder.

Admins can permanently delete buildings and floors from **Buildings & floors** by typing `delete` in the confirmation prompt. Deleting removes the selected building or floor, its uploaded plan, and its saved layouts; completed surveys and their historical layout snapshots are retained. A building or floor referenced by your own unfinished survey cannot be deleted until that survey is saved or discarded. The final building can be deleted; create another building from the manager to continue.

New surveys include building and floor IDs and names, and keep their layout snapshot.

Layout Builder supports the survey map's press-and-hold box selection (or Shift-drag) to select furniture, then move or delete the selection together. It rotates each selected furniture item independently in 90-degree steps. Rotation is stored as clockwise degrees in the item's optional `rotation` field in layout and survey JSON; older records without it render at 0 degrees. The same orientation appears in survey maps and the furniture heatmap.

Layout Builder's **Place Outlet** tool adds independent outlet markers. Select and drag a marker to move it, set its status, or delete it; save and publish the layout to use it in surveys. **Show outlets** toggles markers in both Layout Builder and surveys without changing outlet data or observations; choosing Place Outlet shows them again. For an older layout without outlet mapping, add outlets or explicitly confirm that there are none. Surveys retain the published outlet snapshot. Older surveys without a snapshot cannot be analyzed for outlet proximity.

Floor plans have no real-world calibration. Outlet proximity uses straight-line relative map distances from furniture positions to usable outlets, not feet or meters, walking routes, or individual seat positions. Its occupancy rates count occupied observed seats over all observed seats; not-observed seats and additional unassigned occupants are excluded. Results are associations, not evidence that outlets cause seating choices.

## Main workflows

1. Sign in with an approved Google account.
2. Start or resume a survey, choose a floor, select an area or furniture marker, and record each seat as not observed, unoccupied, or occupied.
3. Save, review, export, or compare surveys.
4. Open Layout Builder to manage furniture and outlets and save the selected building's floor layout.
5. As an admin, open **Furniture / Items** to create and manage shared item definitions.
6. Open **Buildings & floors** under Tools to create a building or add a named floor and its plan.
7. Open **Import local data** to copy anything saved in this browser by an older version into the shared workspace.
8. As an Admin, use **Manage users** to approve another person's email and assign a role; they can sign in later with Google using that address.

The imported historical layout contains pre-positioned furniture for each of the three included floors. Layout Builder supports placing and removing furniture and editing room areas.
