import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  IonApp, IonButton, IonContent, IonHeader, IonInput, IonItem, IonLabel, IonList, IonModal, IonPage,
  IonPopover, IonSelect, IonSelectOption, IonTitle, IonToolbar,
} from '@ionic/react';
import { analyticsOutline, checkmarkCircleOutline, cloudDownloadOutline, cloudUploadOutline, chevronDownOutline, gridOutline, homeOutline, layersOutline, logOutOutline, menuOutline, personAddOutline, saveOutline, searchOutline } from 'ionicons/icons';
import { IonIcon } from '@ionic/react';
import FloorMap from './components/FloorMap';
import BuildingManager from './components/BuildingManager';
import ManageUsers from './components/ManageUsers';
import PageToolbar, { PageToolbarTarget } from './components/PageToolbar';
import { useAuth } from './auth/AuthGate';
import { assetUrl } from './services/assetUrl';
import { refreshSurveys } from './data/store';
import {
  addBuildingFloor,
  createBuilding,
  deleteBuilding as deleteBuildingRecord,
  deleteBuildingFloor,
  DEFAULT_BUILDING_ID,
  getBuildingFloors,
  getBuildings,
  resolveFloorPlan
} from './services/buildingStore';
import { loadPublishedLayout } from './services/layoutStore';
import type { LayoutDocument } from './services/layoutStore';
import { findSmallestContainingRegion, regionContainsFurniture } from './services/mapGeometry';
import {
  applyPublishedLayoutToSurvey, createSurvey, downloadSurvey, FurnitureItem, Floor, getFurnitureTypes, getInitialFurniture,
  getActiveFloorLayout, getRegions, getSavedSurveys, importSurveys, saveSurvey, summarizeSurvey, Survey,
} from './services/spaceUseService';
import {
  adjustSurveyItemOccupancy,
  getSeatObservation,
  isOverCapacity,
  setSeatObservation,
  toggleSeatObservationAt
} from './services/seatObservation';
import type { SeatObservation } from './services/seatObservation';
import { clearSurveyDraft, getSurveyDraft, saveSurveyDraft } from './services/surveyDraftStore';
import type { SurveyDraft, SurveyDraftInput } from './services/surveyDraftStore';
import { listFurnitureCatalogItems, loadFurnitureCatalogImage } from './services/furnitureCatalog';

const LayoutBuilder = lazy(() => import('./components/LayoutBuilder'));
const SurveyAnalytics = lazy(() => import('./components/SurveyAnalytics'));
const FurnitureItems = lazy(() => import('./components/FurnitureItems'));
const LocalDataImport = lazy(() => import('./components/LocalDataImport'));

type Screen = 'home' | 'survey' | 'saved' | 'analysis' | 'layout' | 'catalog' | 'buildings' | 'import' | 'users';
type PendingSurveyExit = { kind: 'screen'; screen: Screen } | { kind: 'building'; buildingId: string };

const floorProgressKey = (floor: Pick<Floor, 'buildingId' | 'stableId'>) =>
  `${floor.buildingId}:${floor.stableId}`;

function surveyBuildingId(survey: Survey): string {
  return survey.buildingId ??
    (typeof survey.floorId === 'number' ? DEFAULT_BUILDING_ID : '');
}

function surveyFloorStableId(survey: Survey): string | undefined {
  return survey.floorStableId ??
    (typeof survey.floorId === 'number' ? `library-floor-${survey.floorId}` : undefined);
}

/** Provides the application shell and coordinates screen-level state without embedding data rules. */
export default function App() {
  const { displayName: surveyor, isAdmin, signOut } = useAuth();
  const [buildings, setBuildings] = useState(getBuildings);
  const [selectedBuildingId, setSelectedBuildingId] = useState(() => {
    const saved = localStorage.getItem('spaceuse.selectedBuilding');
    const activeBuildings = getBuildings();
    return activeBuildings.some(building => building.id === saved)
      ? saved as string
      : activeBuildings[0]?.id ?? '';
  });
  const floors = useMemo(
    () => getBuildingFloors(selectedBuildingId),
    [selectedBuildingId, buildings]
  );
  const [furnitureTypes, setFurnitureTypes] = useState(getFurnitureTypes);
  const [recoveredDraft, setRecoveredDraft] = useState<SurveyDraft | null>(() => getSurveyDraft());
  const [screen, setScreen] = useState<Screen>('home');
  const [navOpen, setNavOpen] = useState(false);
  const [accountEvent, setAccountEvent] = useState<MouseEvent>();
  const [signingOut, setSigningOut] = useState(false);
  const [surveys, setSurveys] = useState(getSavedSurveys());
  const [floorStableId, setFloorStableId] = useState(
    () => getBuildingFloors(selectedBuildingId)[0]?.stableId ?? ''
  );
  const [floorPlanSrc, setFloorPlanSrc] = useState('');
  const [floorPlanError, setFloorPlanError] = useState('');
  const [publishedLayouts, setPublishedLayouts] = useState<Record<string, LayoutDocument>>({});
  const [activeSurvey, setActiveSurvey] = useState<Survey | null>(null);
  const [showOutlets, setShowOutlets] = useState(false);
  const [furniture, setFurniture] = useState<FurnitureItem[]>([]);
  const [selectedFurnitureIds, setSelectedFurnitureIds] = useState<string[]>([]);
  const [selectedRegion, setSelectedRegion] = useState<string>();
  const [surveyProgressByFloor, setSurveyProgressByFloor] = useState<
    Record<string, { survey: Survey; furniture: FurnitureItem[] }>
  >({});
  const [surveyHasUnsavedChanges, setSurveyHasUnsavedChanges] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved' | 'failed'>('saved');
  const [hoveredSurveyFurnitureId, setHoveredSurveyFurnitureId] = useState<string | null>(null);
  const [focusedSurveyFurnitureId, setFocusedSurveyFurnitureId] = useState<string | null>(null);
  const [selectedSaved, setSelectedSaved] = useState<Survey | null>(null);
  const [notice, setNotice] = useState('');
  const [pendingSurveyExit, setPendingSurveyExit] = useState<PendingSurveyExit | null>(null);
  const [discardPending, setDiscardPending] = useState(false);
  const [layoutHasUnsavedChanges, setLayoutHasUnsavedChanges] = useState(false);
  const [toolbarTarget, setToolbarTarget] = useState<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLIonHeaderElement>(null);
  const draftRef = useRef<SurveyDraftInput | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const exitDialogRef = useRef<HTMLDialogElement>(null);
  const continueSurveyRef = useRef<HTMLButtonElement>(null);
  const selectedBuildingRef = useRef(selectedBuildingId);
  selectedBuildingRef.current = selectedBuildingId;
  const isMapScreen = screen === 'survey' || screen === 'layout';

  useEffect(() => {
    if (!isAdmin && screen === 'buildings') setScreen('home');
  }, [isAdmin, screen]);

  useEffect(() => {
    const dialog = exitDialogRef.current;
    if (!dialog) return;
    if (pendingSurveyExit && !dialog.open) {
      dialog.showModal();
      continueSurveyRef.current?.focus();
    } else if (!pendingSurveyExit && dialog.open) {
      dialog.close();
    }
  }, [pendingSurveyExit]);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--app-header-height', `${header.offsetHeight}px`);
    });
    observer.observe(header);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--app-header-height');
    };
  }, []);

  useEffect(() => {
    if (!navOpen) return;

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setNavOpen(false);
    }

    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [navOpen]);

  const floor = floors.find(candidate => candidate.stableId === floorStableId) ?? floors[0];
  useEffect(() => {
    let active = true;
    let resolvedUrl = '';
    setFloorPlanSrc('');
    setFloorPlanError('');
    if (!floor) return;
    resolveFloorPlan(floor).then(url => {
      resolvedUrl = url;
      if (active) setFloorPlanSrc(url);
      else if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    }).catch(error => {
      if (active) setFloorPlanError(error instanceof Error ? error.message : 'Could not load this floor plan.');
    });
    return () => {
      active = false;
      if (resolvedUrl.startsWith('blob:')) URL.revokeObjectURL(resolvedUrl);
    };
  }, [floor?.stableId]);
  const draftToSave = useMemo<SurveyDraftInput | null>(() => {
    if (!activeSurvey) return null;
    return {
      schemaVersion: 1,
      survey: { ...activeSurvey, furniture: structuredClone(furniture) },
      surveyProgressByFloor: Object.fromEntries(
        Object.entries(surveyProgressByFloor).map(([id, progress]) => [
          id,
          { ...progress.survey, furniture: structuredClone(progress.furniture) }
        ])
      )
    };
  }, [activeSurvey, furniture, surveyProgressByFloor]);
  draftRef.current = draftToSave;
  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).toUpperCase();
  const regions = useMemo(() => {
    const snapshot = activeSurvey as (Survey & { regions?: ReturnType<typeof getRegions> }) | null;
    if (!floor) return [];
    const snapshotMatches = snapshot?.floorStableId
      ? snapshot.buildingId === floor.buildingId && snapshot.floorStableId === floor.stableId
      : floor.isBuiltIn && snapshot?.floorName === floor.name;
    if (screen === 'survey' && snapshotMatches && snapshot?.regions) return snapshot.regions;
    const identity = {
      buildingId: floor.buildingId,
      buildingName: floor.buildingName,
      floorStableId: floor.stableId
    };
    const layoutKey = floorProgressKey(floor);
    return publishedLayouts[layoutKey]?.regions
      ?? loadPublishedLayout(floor.name, identity)?.regions
      ?? (floor.isBuiltIn ? getRegions(floor.name) : []);
  }, [floor, screen, activeSurvey, publishedLayouts]);
  const selectedFurnitureItems = furniture.filter((item) => selectedFurnitureIds.includes(item.id));
  const selectedFurniture = selectedFurnitureItems.length === 1 ? selectedFurnitureItems[0] : null;
  const activeSurveySummary = activeSurvey
    ? summarizeSurvey({ ...activeSurvey, furniture })
    : null;
  const selectedSurveyRegion = regions.find(region => region.id === selectedRegion);
  const selectedRegionFurnitureCount = selectedSurveyRegion
    ? furniture.filter(item =>
        regionContainsFurniture(selectedSurveyRegion, item)
      ).length
    : 0;
  const highlightedSurveyFurnitureId = selectedFurnitureIds.length > 1
    ? (hoveredSurveyFurnitureId && selectedFurnitureIds.includes(hoveredSurveyFurnitureId)
        ? hoveredSurveyFurnitureId
        : null)
      ?? (focusedSurveyFurnitureId && selectedFurnitureIds.includes(focusedSurveyFurnitureId)
        ? focusedSurveyFurnitureId
        : null)
    : null;

  useEffect(() => {
    if (!draftToSave) return;
    setSaveStatus('saving');
    let cancelled = false;
    const timer = window.setTimeout(() => {
      draftTimerRef.current = null;
      saveSurveyDraft(draftToSave).then(
        () => { if (!cancelled) setSaveStatus('saved'); },
        () => { if (!cancelled) setSaveStatus('failed'); }
      );
    }, 500);
    draftTimerRef.current = timer;
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (draftTimerRef.current === timer) draftTimerRef.current = null;
    };
  }, [draftToSave]);

  useEffect(() => {
    // Best effort only: a network request may not finish while the page is closing.
    const flushDraft = () => {
      if (!draftRef.current) return;
      saveSurveyDraft(draftRef.current).catch(() => setSaveStatus('failed'));
    };
    window.addEventListener('pagehide', flushDraft);
    return () => window.removeEventListener('pagehide', flushDraft);
  }, []);

  function updateFurnitureSelection(ids: string[]) {
    setSelectedFurnitureIds(ids);
    if (ids.length <= 1) {
      setHoveredSurveyFurnitureId(null);
      setFocusedSurveyFurnitureId(null);
    }
  }

  function createFloorSurvey(targetFloor: Floor): Survey {
    const identity = {
      buildingId: targetFloor.buildingId,
      buildingName: targetFloor.buildingName,
      floorStableId: targetFloor.stableId
    };
    const published = publishedLayouts[floorProgressKey(targetFloor)]
      ?? loadPublishedLayout(targetFloor.name, identity);
    const layout = published
      ? {
          layoutId: published.id,
          layoutVersion: published.version,
          regions: published.regions,
          furniture: published.furniture,
          outlets: published.outlets
        }
      : getActiveFloorLayout(targetFloor);
    return {
      ...createSurvey(surveyor, targetFloor, layout.furniture),
      layoutId: layout.layoutId,
      layoutVersion: layout.layoutVersion,
      regions: structuredClone(layout.regions),
      outlets: structuredClone(layout.outlets)
    };
  }

  /** Creates a new observation using the saved floor layout or the supplied starter layout. */
  function startSurvey() {
    if (activeSurvey) {
      setScreen('survey');
      return;
    }
    if (discardPending) {
      setNotice('The previous draft is still being removed. Starting another survey must wait; the draft may reappear if removal does not finish.');
      return;
    }
    if (recoveredDraft) {
      setNotice('Resume or discard the previous survey before starting a new one');
      return;
    }
    if (!floor) {
      setNotice('Add a floor plan to this building before starting a survey.');
      return;
    }
    const survey = createFloorSurvey(floor);
    setShowOutlets(false);
    setActiveSurvey(survey);
    setFurniture(survey.furniture);
    setSurveyProgressByFloor({});
    setSurveyHasUnsavedChanges(false);
    updateFurnitureSelection([]);
    setSelectedRegion(undefined);
    setScreen('survey');
  }

  /** Saves the active survey to the shared database and refreshes dashboard data. */
  async function persistActiveSurvey(): Promise<boolean> {
    if (!activeSurvey) return false;
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    try {
      const completed = { ...activeSurvey, furniture: structuredClone(furniture) };
      let updated = getSavedSurveys();
      for (const progress of Object.values(surveyProgressByFloor)) {
        updated = await saveSurvey({
          ...progress.survey,
          furniture: structuredClone(progress.furniture)
        });
      }
      updated = await saveSurvey(completed);
      setSurveys(updated);
      draftRef.current = null;
      setActiveSurvey(null);
      setFurniture([]);
      setSurveyProgressByFloor({});
      setSurveyHasUnsavedChanges(false);
      setSaveStatus('saved');
      try {
        await clearSurveyDraft();
      } catch {
        setNotice('Survey saved. The old draft could not be cleared and may be offered again.');
        return true;
      }
      setNotice('Survey saved');
      return true;
    } catch (error) {
      setSaveStatus('failed');
      setNotice(`Survey save failed${error instanceof Error ? `: ${error.message}` : ''}. Your draft is still available.`);
      if (draftRef.current) {
        void saveSurveyDraft(draftRef.current).catch(() => setSaveStatus('failed'));
      }
      return false;
    }
  }

  /** Saves the current floor survey, then returns home. */
  async function finishSurvey() {
    if (!activeSurvey) return;
    if (await persistActiveSurvey()) setScreen('home');
  }

  function resumeDraft() {
    const draft = getSurveyDraft() ?? recoveredDraft;
    if (!draft) {
      setRecoveredDraft(null);
      setNotice('No survey draft is available to resume');
      return;
    }
    const resumed = structuredClone(draft.survey);
    setShowOutlets(false);
    const resumedBuildingId = resumed.buildingId ?? DEFAULT_BUILDING_ID;
    if (buildings.some(item => item.id === resumedBuildingId)) {
      setSelectedBuildingId(resumedBuildingId);
    }
    setFloorStableId(
      resumed.floorStableId ??
      (typeof resumed.floorId === 'number' ? `library-floor-${resumed.floorId}` : resumed.floorId)
    );
    setActiveSurvey(resumed);
    setFurniture(structuredClone(resumed.furniture));
    setSurveyProgressByFloor(Object.fromEntries(
      Object.entries(draft.surveyProgressByFloor).map(([, survey]) => [
        survey.floorStableId || typeof survey.floorId === 'number'
          ? floorProgressKey({
              buildingId: survey.buildingId ?? DEFAULT_BUILDING_ID,
              stableId: survey.floorStableId ?? `library-floor-${survey.floorId}`
            })
          : `legacy:${survey.floorId}`,
        { survey, furniture: structuredClone(survey.furniture) }
      ])
    ));
    setSurveyHasUnsavedChanges(true);
    setSelectedRegion(undefined);
    updateFurnitureSelection([]);
    setSaveStatus('saved');
    setRecoveredDraft(null);
    setScreen('survey');
  }

  async function discardDraft() {
    try {
      await clearSurveyDraft();
      setRecoveredDraft(null);
      setSaveStatus('saved');
      setNotice('Survey draft discarded');
    } catch {
      setSaveStatus('failed');
      setNotice('Could not discard the survey draft');
    }
  }

  function switchFloor(nextFloorStableId: string) {
    const nextFloor = floors.find(item => item.stableId === nextFloorStableId);
    if (!nextFloor) return;
    if (screen === 'survey' && activeSurvey) {
      const currentKey = floor ? floorProgressKey(floor) : `legacy:${activeSurvey.floorId}`;
      setSurveyProgressByFloor(current => ({
        ...current,
        [currentKey]: {
          survey: activeSurvey,
          furniture: structuredClone(furniture)
        }
      }));
      const savedProgress = surveyProgressByFloor[floorProgressKey(nextFloor)];
      if (savedProgress) {
        setActiveSurvey(savedProgress.survey);
        setFurniture(structuredClone(savedProgress.furniture));
      } else {
        const nextSurvey = createFloorSurvey(nextFloor);
        setActiveSurvey(nextSurvey);
        setFurniture(nextSurvey.furniture);
      }
      updateFurnitureSelection([]);
      setSelectedRegion(undefined);
    }
    setFloorStableId(nextFloor.stableId);
  }

  function requestFloorChange(nextFloorStableId: string) {
    if (nextFloorStableId === floorStableId) return;
    switchFloor(nextFloorStableId);
  }

  function applyBuildingSelection(buildingId: string) {
    const availableBuildings = getBuildings();
    if (!availableBuildings.some(item => item.id === buildingId)) return;
    setBuildings(availableBuildings);
    selectedBuildingRef.current = buildingId;
    setSelectedBuildingId(buildingId);
    const nextFloors = getBuildingFloors(buildingId);
    setFloorStableId(nextFloors[0]?.stableId ?? '');
    try {
      localStorage.setItem('spaceuse.selectedBuilding', buildingId);
    } catch {
      setNotice('The selected building could not be saved in this browser.');
    }
  }

  function selectBuilding(buildingId: string) {
    if (buildingId === selectedBuildingId) return;
    if (!getBuildings().some(item => item.id === buildingId)) return;
    if (screen === 'layout' && layoutHasUnsavedChanges && !window.confirm(
      'Switching buildings will discard unsaved layout changes. Save the draft first to keep them. Switch anyway?'
    )) return;
    if (activeSurvey && buildingId !== (activeSurvey.buildingId ?? DEFAULT_BUILDING_ID)) {
      setPendingSurveyExit({ kind: 'building', buildingId });
      return;
    }
    applyBuildingSelection(buildingId);
  }

  function completeSurveyExit(target: PendingSurveyExit) {
    if (target.kind === 'screen') {
      setScreen(target.screen);
    } else {
      applyBuildingSelection(target.buildingId);
      if (screen === 'survey') setScreen('home');
    }
    setPendingSurveyExit(null);
  }

  function discardAndExitSurvey(target: PendingSurveyExit) {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    draftRef.current = null;
    setActiveSurvey(null);
    setFurniture([]);
    setSurveyProgressByFloor({});
    setSurveyHasUnsavedChanges(false);
    setSaveStatus('saved');
    updateFurnitureSelection([]);
    setSelectedRegion(undefined);
    setDiscardPending(true);
    completeSurveyExit(target);
    const pendingNotice = 'Removing the survey draft. If removal does not finish, the draft may reappear.';
    setNotice(pendingNotice);
    void clearSurveyDraft().then(() => {
      setDiscardPending(false);
      setNotice(current => current === pendingNotice ? 'Survey discarded' : current);
    }, () => {
      setDiscardPending(false);
      setNotice('Could not remove the survey draft from the server. It may reappear when you sign in again.');
    });
  }

  function unfinishedSurveyReferences(buildingId: string, floorStableId?: string): boolean {
    const records = [
      activeSurvey,
      ...Object.values(surveyProgressByFloor).map(progress => progress.survey),
      recoveredDraft?.survey,
      ...Object.values(recoveredDraft?.surveyProgressByFloor ?? {})
    ].filter((survey): survey is Survey => Boolean(survey));
    return records.some(survey =>
      surveyBuildingId(survey) === buildingId &&
      (!floorStableId || surveyFloorStableId(survey) === floorStableId)
    );
  }

  async function handleDeleteBuilding(buildingId: string): Promise<void> {
    if (unfinishedSurveyReferences(buildingId)) {
      throw new Error('Save or discard the unfinished survey before deleting this building.');
    }
    const name = buildings.find(item => item.id === buildingId)?.name ?? 'Building';
    await deleteBuildingRecord(buildingId);
    const active = getBuildings();
    setBuildings(active);
    if (selectedBuildingRef.current === buildingId) {
      const nextBuilding = active[0];
      const nextBuildingId = nextBuilding?.id ?? '';
      selectedBuildingRef.current = nextBuildingId;
      setSelectedBuildingId(nextBuildingId);
      setFloorStableId(nextBuildingId ? getBuildingFloors(nextBuildingId)[0]?.stableId ?? '' : '');
      try {
        if (nextBuildingId) localStorage.setItem('spaceuse.selectedBuilding', nextBuildingId);
        else localStorage.removeItem('spaceuse.selectedBuilding');
      } catch {
        setNotice(`${name} was deleted, but the selected building preference could not be updated.`);
        return;
      }
    }
    setNotice(`${name} deleted. Saved survey records and snapshots are retained.`);
  }

  async function handleDeleteFloor(deletedFloorStableId: string): Promise<void> {
    if (unfinishedSurveyReferences(selectedBuildingId, deletedFloorStableId)) {
      throw new Error('Save or discard the unfinished survey for this floor before deleting it.');
    }
    const name = floors.find(item => item.stableId === deletedFloorStableId)?.name ?? 'Floor';
    await deleteBuildingFloor(selectedBuildingId, deletedFloorStableId);
    setBuildings(getBuildings());
    const remainingFloors = getBuildingFloors(selectedBuildingId);
    if (selectedBuildingRef.current === selectedBuildingId) {
      setFloorStableId(current => current === deletedFloorStableId
        ? remainingFloors[0]?.stableId ?? ''
        : current);
    }
    setNotice(`${name} deleted. Saved survey records and snapshots are retained.`);
  }

  function requestScreenChange(nextScreen: Screen) {
    if (
      screen === 'survey' &&
      nextScreen !== 'survey' &&
      surveyHasUnsavedChanges
    ) {
      setPendingSurveyExit({ kind: 'screen', screen: nextScreen });
      return;
    }
    setScreen(nextScreen);
  }

  /** Applies an edit to one furniture item without mutating the state held by the map. */
  function updateFurniture(itemId: string, updater: (current: FurnitureItem) => FurnitureItem) {
    setFurniture((current) => current.map((item) => item.id === itemId ? updater(item) : item));
    setSurveyHasUnsavedChanges(true);
  }

  function applyToSelectedFurniture(updater: (item: FurnitureItem) => FurnitureItem) {
    setFurniture((current) => current.map((item) => selectedFurnitureIds.includes(item.id) ? updater(item) : item));
    setSurveyHasUnsavedChanges(true);
  }

  function clearExtraOccupants(itemIds: string[]) {
    setActiveSurvey(current => {
      if (!current?.extraOccupantsByFurniture) return current;
      const extraOccupantsByFurniture = {
        ...current.extraOccupantsByFurniture
      };
      const previousCount = Object.keys(extraOccupantsByFurniture).length;
      itemIds.forEach(itemId => delete extraOccupantsByFurniture[itemId]);
      if (Object.keys(extraOccupantsByFurniture).length === previousCount) return current;
      return {
        ...current,
        extraOccupantsByFurniture:
          Object.keys(extraOccupantsByFurniture).length > 0
            ? extraOccupantsByFurniture
            : undefined
      };
    });
  }

  function setSelectedObservation(observation: SeatObservation) {
    applyToSelectedFurniture((item) => ({
      ...item,
      seats: item.seats.map((seat) => setSeatObservation(seat, observation)),
    }));
    if (observation !== 'occupied') clearExtraOccupants(selectedFurnitureIds);
  }

  function setFurnitureObservation(itemId: string, observation: SeatObservation) {
    updateFurniture(itemId, item => ({
      ...item,
      seats: item.seats.map(seat => setSeatObservation(seat, observation))
    }));
    if (observation !== 'occupied') clearExtraOccupants([itemId]);
  }

  function adjustFurnitureOccupancy(itemId: string, direction: -1 | 1) {
    const item = furniture.find(candidate => candidate.id === itemId);
    if (!item || !activeSurvey) return;

    const catalogCapacity =
      furnitureTypes.find(type => type.ftype === item.typeId)?.seats ?? item.seats.length;
    const result = adjustSurveyItemOccupancy(
      item.seats,
      activeSurvey.extraOccupantsByFurniture?.[itemId] ?? 0,
      direction,
      catalogCapacity,
      item.seats.length > 0
        ? () => ({ occupied: false, observation: 'not-observed' as const, activity: [] })
        : undefined
    );
    if (result.seats !== item.seats) {
      updateFurniture(itemId, current => ({ ...current, seats: result.seats }));
    } else {
      setSurveyHasUnsavedChanges(true);
    }

    setActiveSurvey(current => {
      if (!current) return current;
      const extraOccupantsByFurniture = {
        ...current.extraOccupantsByFurniture
      };
      if (result.extraOccupants > 0) {
        extraOccupantsByFurniture[itemId] = result.extraOccupants;
      } else {
        delete extraOccupantsByFurniture[itemId];
      }
      return {
        ...current,
        extraOccupantsByFurniture:
          Object.keys(extraOccupantsByFurniture).length > 0
            ? extraOccupantsByFurniture
            : undefined
      };
    });
  }

  /** Selects a saved survey for the read-only report. */
  function viewSurvey(survey: Survey) {
    setSelectedSaved(survey);
  }

  /** Reads a survey JSON export from disk and delegates validation and persistence to the service. */
  async function importSurveyFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const imported = await importSurveys(await file.text());
      setSurveys(imported);
      setNotice('Survey file imported');
    } catch {
      setNotice('Could not import that survey file');
    }
    input.value = '';
  }

  async function reloadSurveys() {
    try {
      await refreshSurveys();
    } catch {
      setNotice('Could not refresh surveys from the server.');
    }
    setSurveys(getSavedSurveys());
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setNavOpen(false);
    try {
      // Flush the private draft first so signing out does not lose the latest observations.
      if (draftRef.current) {
        try {
          await saveSurveyDraft(draftRef.current);
        } catch {
          if (!window.confirm('Your latest survey changes could not be saved. Sign out anyway?')) return;
        }
      }
      await signOut();
    } catch (error) {
      setNotice(`Could not sign out${error instanceof Error ? `: ${error.message}` : '.'}`);
    } finally {
      setSigningOut(false);
    }
  }

  return <IonApp>
    <PageToolbarTarget.Provider value={toolbarTarget}>
    <IonPage>
    <IonHeader className="app-header" ref={headerRef}>
          <IonToolbar>
            <div className="app-header-content">
              <button
                type="button"
                className="nav-menu-toggle"
                aria-label={navOpen ? 'Close workspace navigation' : 'Open workspace navigation'}
                aria-controls="workspace-navigation"
                aria-expanded={navOpen}
                onClick={() => setNavOpen(open => !open)}
              >
                <IonIcon icon={menuOutline} />
              </button>
            <div className="brand">
              <img src={assetUrl('assets/logo.svg')} alt="Cal Poly Humboldt" />
              <span>
                Building<span>UseAnalyizer</span>
              </span>
            </div>
              <IonSelect
                className="header-building-select"
                value={selectedBuildingId}
                aria-label="Select workspace building"
                interface="popover"
                placeholder="No active buildings"
                disabled={!buildings.length}
                onIonChange={event => {
                  const nextBuildingId = event.detail.value;
                  event.target.value = selectedBuildingId;
                  if (typeof nextBuildingId === 'string') selectBuilding(nextBuildingId);
                }}
              >
                {buildings.map(building => (
                  <IonSelectOption key={building.id} value={building.id}>{building.name}</IonSelectOption>
                ))}
              </IonSelect>
              <div className="header-user">
                <IonButton
                  className="header-account-trigger"
                  fill="clear"
                  aria-label={`Account options for ${surveyor}`}
                  aria-expanded={Boolean(accountEvent)}
                  title="Account options"
                  onClick={event => {
                    if (!accountEvent) setAccountEvent(event.nativeEvent);
                  }}
                >
                  <span className="avatar" aria-hidden="true">
                    {surveyor
                      .split(' ')
                      .map(name => name[0])
                      .join('')
                      .slice(0, 2)}
                  </span>
                  <IonIcon icon={chevronDownOutline} aria-hidden="true" />
                </IonButton>
                {/* Mount after the signed-in IonApp exists so Ionic portals into the current shell. */}
                {accountEvent && <IonPopover
                  isOpen
                  event={accountEvent}
                  onDidDismiss={() => setAccountEvent(undefined)}
                  side="bottom"
                  alignment="end"
                  showBackdrop={false}
                  dismissOnSelect
                  className="header-account-popover"
                >
                  <IonContent>
                    <IonList lines="none">
                      <IonItem button detail={false} disabled={signingOut} onClick={() => void handleSignOut()}>
                        <IonIcon slot="start" icon={logOutOutline} />
                        <IonLabel>Sign out</IonLabel>
                      </IonItem>
                    </IonList>
                  </IonContent>
                </IonPopover>}
              </div>
            </div>
          </IonToolbar>
          <div ref={setToolbarTarget} />
        </IonHeader>
        <IonContent fullscreen>
          <div className={`app-layout${isMapScreen ? ' app-layout-map' : ''}`}>
              <aside
                id="workspace-navigation"
                className={`side-nav${navOpen ? ' is-open' : ''}`}
                aria-label="Workspace navigation"
              >
                <div className="nav-caption">WORKSPACE</div>
                <button
                  className={screen === 'home' ? 'nav-active' : ''}
                  onClick={() => {
                    setNavOpen(false);
                    requestScreenChange('home');
                  }}
                >
                  <IonIcon icon={homeOutline} /> Overview
                </button>
                <button
                  className={screen === 'survey' ? 'nav-active' : ''}
                  onClick={() => {
                    setNavOpen(false);
                    activeSurvey ? setScreen('survey') : startSurvey();
                  }}
                >
                  <IonIcon icon={layersOutline} /> Active survey
                </button>
                <div className="nav-caption nav-caption-spaced">DATA</div>
                <button
                  className={screen === 'saved' ? 'nav-active' : ''}
                  onClick={() => {
                    setNavOpen(false);
                    void reloadSurveys();
                    requestScreenChange('saved');
                  }}
                >
                  <IonIcon icon={searchOutline} /> Saved surveys
                </button>
                <button
                  className={screen === 'analysis' ? 'nav-active' : ''}
                  onClick={() => {
                    setNavOpen(false);
                    requestScreenChange('analysis');
                  }}
                >
                  <IonIcon icon={analyticsOutline} /> Survey analysis
                </button>
                <div className="nav-caption nav-caption-spaced">TOOLS</div>
                <button
                  className={screen === 'layout' ? 'nav-active' : ''}
                  onClick={() => {
                    setNavOpen(false);
                    setFurnitureTypes(getFurnitureTypes());
                    requestScreenChange('layout');
                  }}
                >
                  <IonIcon icon={gridOutline} /> Layout builder
                </button>
                {isAdmin && (
                  <button
                    className={screen === 'catalog' ? 'nav-active' : ''}
                    onClick={() => {
                      setNavOpen(false);
                      requestScreenChange('catalog');
                    }}
                  >
                    <IonIcon icon={gridOutline} /> Furniture / Items
                  </button>
                )}
                {isAdmin && (
                  <button
                    className={screen === 'users' ? 'nav-active' : ''}
                    onClick={() => {
                      setNavOpen(false);
                      requestScreenChange('users');
                    }}
                  >
                    <IonIcon icon={personAddOutline} /> Manage users
                  </button>
                )}
                {isAdmin && (
                  <button
                    className={screen === 'buildings' ? 'nav-active' : ''}
                    onClick={() => {
                      setNavOpen(false);
                      requestScreenChange('buildings');
                    }}
                  >
                    <IonIcon icon={layersOutline} /> Buildings &amp; floors
                  </button>
                )}
                <button
                  className={screen === 'import' ? 'nav-active' : ''}
                  onClick={() => {
                    setNavOpen(false);
                    requestScreenChange('import');
                  }}
                >
                  <IonIcon icon={cloudUploadOutline} /> Import local data
                </button>
              </aside>
            {navOpen && (
              <button
                type="button"
                className="nav-backdrop"
                aria-label="Close workspace navigation"
                onClick={() => setNavOpen(false)}
              />
            )}
            <main
              className={`main-content${isMapScreen ? ' main-map-screen' : ''}`}
            >
              {notice && (
                <button className="notice" onClick={() => setNotice('')}>
                  <IonIcon icon={checkmarkCircleOutline} />
                  {notice}
                  <span>×</span>
                </button>
              )}

{screen === 'home' && (
  <>
    {recoveredDraft && (
      <section className="draft-recovery" aria-label="Previous survey draft">
        <div>
          <strong>Unfinished survey available</strong>
          <span>{recoveredDraft.survey.buildingName ? `${recoveredDraft.survey.buildingName} · ` : ''}{recoveredDraft.survey.floorName} · {recoveredDraft.survey.surveyor} · Saved {new Date(recoveredDraft.updatedAt).toLocaleString()}</span>
        </div>
        <button type="button" onClick={resumeDraft}>Resume previous survey</button>
        <button type="button" className="draft-discard" onClick={discardDraft}>Discard draft</button>
      </section>
    )}
    <div className="page-heading">
      <div>
        <div className="eyebrow">{today}</div>
        <h1>
          Good afternoon, {surveyor.split(' ')[0]} <span className="wave">✳</span>
        </h1>
        <p>Ready to see how your spaces are being used?</p>
      </div>
    </div>

    <section className="welcome-card">
      <div>
        <div className="eyebrow light">YOUR NEXT OBSERVATION</div>
        <h2>Start a new survey</h2>
        <p>Capture a snapshot of activity across a floor and see your findings come together.</p>
        <IonButton onClick={startSurvey}>
          Start a survey <span className="button-arrow">→</span>
        </IonButton>
      </div>
      <div className="welcome-art">
        <div className="art-ring ring-one" />
        <div className="art-ring ring-two" />
        <div className="art-block block-a" />
        <div className="art-block block-b" />
        <div className="art-block block-c" />
        <div className="art-person">●</div>
      </div>
    </section>

    <div className="section-title">
      <div>
        <h2>Your workspace</h2>
        <p>Tools to support your space study.</p>
      </div>
    </div>

    <div className="tool-grid">
      <button className="tool-card" onClick={startSurvey}>
        <span className="tool-icon teal">
          <IonIcon icon={layersOutline} />
        </span>
        <strong>New survey</strong>
        <span>Record a new observation</span>
        <b>
          Start now <i>→</i>
        </b>
      </button>

      <button
        className="tool-card"
        onClick={() => {
          void reloadSurveys();
          setScreen('saved');
        }}
      >
        <span className="tool-icon blue">
          <IonIcon icon={searchOutline} />
        </span>
        <strong>Saved surveys</strong>
        <span>Review and export your data</span>
        <b>
          {surveys.length} saved <i>→</i>
        </b>
      </button>

      <button className="tool-card" onClick={() => setScreen('analysis')}>
        <span className="tool-icon orange">
          <IonIcon icon={analyticsOutline} />
        </span>
        <strong>Survey analysis</strong>
        <span>Compare observations</span>
        <b>
          Explore data <i>→</i>
        </b>
      </button>

      <button
        className="tool-card"
        onClick={() => setScreen('layout')}
      >
        <span className="tool-icon purple">
          <IonIcon icon={gridOutline} />
        </span>
        <strong>Layout builder</strong>
        <span>Arrange furniture and areas</span>
        <b>
          Edit layout <i>→</i>
        </b>
      </button>

      {isAdmin && (
        <button className="tool-card" onClick={() => setScreen('buildings')}>
          <span className="tool-icon teal">
            <IonIcon icon={layersOutline} />
          </span>
          <strong>Buildings &amp; floors</strong>
          <span>Create buildings and upload floor plans</span>
          <b>
            Manage workspace <i>→</i>
          </b>
        </button>
      )}
    </div>

    <div className="recent-heading">
      <div>
        <h2>Recent surveys</h2>
        <p>Your latest observations at a glance.</p>
      </div>
      <button onClick={() => setScreen('saved')}>
        View all <span>→</span>
      </button>
    </div>

    {surveys.length ? (
      <div className="survey-table">
        <div className="table-head">
          <span>Survey</span>
          <span>Surveyor</span>
          <span>Occupancy</span>
          <span>Date</span>
          <span></span>
        </div>
        {surveys.slice(0, 3).map((survey) => (
          <SurveyRow key={survey.id} survey={survey} onView={viewSurvey} />
        ))}
      </div>
    ) : (
      <div className="empty-inline">
        Your saved surveys will show here once you finish an observation.
      </div>
    )}
  </>
)}

{screen === 'buildings' && isAdmin && (
  <BuildingManager
    buildings={buildings}
    floors={floors}
    selectedBuildingId={selectedBuildingId}
    onSelectBuilding={selectBuilding}
    onCreateBuilding={async name => {
      const building = await createBuilding(name);
      setBuildings(getBuildings());
      setNotice(`Created ${building.name}`);
      return building;
    }}
    canDelete={isAdmin}
    onAddFloor={async (name, file) => {
      const added = await addBuildingFloor(selectedBuildingId, name, file);
      setBuildings(getBuildings());
      if (selectedBuildingRef.current === added.buildingId) setFloorStableId(added.stableId);
      setNotice(`Added ${added.name} to ${added.buildingName}`);
    }}
    onDeleteBuilding={handleDeleteBuilding}
    onDeleteFloor={handleDeleteFloor}
    onBack={() => setScreen('home')}
  />
)}

{screen === 'survey' && (
                <PageToolbar
                  title="New survey"
                  selector={floor &&
                      <IonSelect
                        className="floor-select floor-select-title"
                        value={floorStableId}
                        aria-label="Choose floor"
                        interface="popover"
                        onIonChange={event => requestFloorChange(String(event.detail.value))}
                      >
                        {floors.map(option => (
                          <IonSelectOption key={option.stableId} value={option.stableId}>
                            {option.name}
                          </IonSelectOption>
                        ))}
                      </IonSelect>
                  }
                  actions={<>
                    <IonButton fill="outline" onClick={finishSurvey} disabled={!activeSurvey}>
                      <IonIcon slot="start" icon={saveOutline}/> Save survey
                    </IonButton>
                    <IonButton fill="outline" onClick={() => requestScreenChange('home')}>
                      Exit survey
                    </IonButton>
                  </>}
                />
)}
{screen === 'survey' && floor && (
              <>
                <div className="survey-workspace">
                  <section className="map-panel">
                    <div className="map-toolbar">
                      <div><strong>Floor plan</strong><span className="live-tag"><i/> Live survey</span></div>
                    </div>
                    <label className="survey-outlet-toggle">
                      <input type="checkbox" checked={showOutlets} onChange={event => setShowOutlets(event.target.checked)} />
                      {' '}Show outlets
                    </label>
                    <FloorMap
                      floorName={floor.name}
                      floorKey={floorProgressKey(floor)}
                      floorPlanSrc={floorPlanSrc}
                      regions={regions}
                      furniture={furniture}
                      outlets={showOutlets ? activeSurvey?.outlets : undefined}
                      types={furnitureTypes}
                      extraOccupantsByFurniture={activeSurvey?.extraOccupantsByFurniture}
                      selectedRegion={selectedRegion}
                      selectedFurnitureIds={selectedFurnitureIds}
                      activeFurnitureId={highlightedSurveyFurnitureId}
                      editMode={false}
                      addMode={false}
                      onRegionSelect={region => {
                        setSelectedRegion(region.id);
                        updateFurnitureSelection([]);
                      }}
                      onSelectionChange={ids => {
                        updateFurnitureSelection(ids);
                        setSelectedRegion(undefined);
                      }}
                    />
                    {floorPlanError && <p className="building-manager-error" role="alert">{floorPlanError}</p>}
                    {showOutlets && !activeSurvey?.outlets && (
                      <p role="status">Outlet data is unavailable for this survey.</p>
                    )}
                    {showOutlets && activeSurvey?.outlets && (
                      <p className="survey-outlet-legend">Outlets: green = usable, crossed red = not working, ? = unknown.</p>
                    )}
                    <div className="map-foot">
                      <span><i className="legend-region"/> Space areas <b>{regions.length}</b></span>
                      <span><i className="legend-furniture"/> Furniture <b>{furniture.length}</b></span>
                      <span><i className="legend-occupancy"/> Occupied <b>{activeSurveySummary?.occupied ?? 0}</b></span>
                      <span>Observed <b>{activeSurveySummary?.observed ?? 0} / {activeSurveySummary?.seats ?? 0}</b></span>
                    </div>
                  </section>
                  <aside className="detail-panel">
                    <details className="survey-help">
                      <summary>Need help?</summary>
                      <ul>
                        <li><strong>Record occupancy:</strong> Click a marker, then click a blank seat to fill seats through that position. Clicking an occupied seat clears only that seat. Use Seat occupants +/− to adjust the count; extra seats are added or removed automatically. In use marks all seats occupied, Open marks them unoccupied, and Clear marks them not observed.</li>
                        <li><strong>Select multiple:</strong> Press and hold anywhere on the map until the ring completes, then drag across markers. Use +/− on each item to adjust occupants; extra seats are added or removed automatically, and overcrowded items are flagged. Tap blank map space to clear the selection.</li>
                        <li><strong>Select an area:</strong> Click a shaded area to see its name and furniture count.</li>
                        <li><strong>Change floors:</strong> Use the floor selector above the map. Your work stays with its floor while switching.</li>
                        <li><strong>Navigate:</strong> Use the mouse wheel or + / − to zoom. Select Fit, or click blank map space while zoomed in, to show the whole floor.</li>
                        <li><strong>Save:</strong> Changes autosave as a draft. Choose Save survey when you are ready to finish and include it in analytics.</li>
                      </ul>
                    </details>
                    <div className="panel-head">
                      <div className="eyebrow">OBSERVATION DETAILS</div>
                      {(selectedFurnitureIds.length > 0 || selectedRegion) && (
                        <h2>{selectedFurnitureIds.length > 1
                        ? `${selectedFurnitureIds.length} furniture pieces selected`
                        : selectedFurniture
                          ? furnitureTypes.find(type => type.ftype === selectedFurniture.typeId)?.name
                          : selectedRegion
                            ? regions.find(region => region.id === selectedRegion)?.name
                            : null}</h2>
                      )}
                      {selectedFurnitureIds.length > 1 && <p>Use +/− on each item; counts above its Furniture &amp; Items capacity are marked Overcrowded.</p>}
                      {selectedRegion && <p>{selectedSurveyRegion?.room ?? ''} · Select furniture to record occupancy.</p>}
                    </div>
                    {selectedRegion && !selectedFurniture && (
                      <div className="region-card"><span className="region-dot"/>
                        <div><strong>{selectedSurveyRegion?.name}</strong>
                          <small>{selectedSurveyRegion?.room}</small>
                          <small>{selectedRegionFurnitureCount} furniture {selectedRegionFurnitureCount === 1 ? 'item' : 'items'} in this area</small>
                        </div>
                      </div>
                    )}
                    {selectedFurnitureIds.length > 1 && (
                      <div className="batch-editor">
                        <section className="survey-selected-furniture">
                          <strong>Selected furniture</strong>
                          <div className="survey-selection-list" aria-label="Selected furniture">
                            {selectedFurnitureItems.map(item => {
                              const type = furnitureTypes.find(entry => entry.ftype === item.typeId);
                              const itemName = type?.name ?? 'Furniture';
                              const catalogCapacity = type?.seats ?? item.seats.length;
                              const occupiedSeats = item.seats.filter(
                                seat => getSeatObservation(seat) === 'occupied'
                              ).length;
                              const extraOccupants =
                                activeSurvey?.extraOccupantsByFurniture?.[item.id] ?? 0;
                              const occupiedTotal = occupiedSeats + extraOccupants;
                              const overCapacity = isOverCapacity(occupiedTotal, catalogCapacity);
                              return (
                                <div
                                  className={`survey-selection-row${overCapacity ? ' is-over-capacity' : ''}`}
                                  key={item.id}
                                  onPointerEnter={() => setHoveredSurveyFurnitureId(item.id)}
                                  onPointerLeave={() => setHoveredSurveyFurnitureId(null)}
                                  onClick={() => setFocusedSurveyFurnitureId(item.id)}
                                >
                                  <button
                                    type="button"
                                    className="survey-selection-name"
                                    title={itemName}
                                    onFocus={() => setFocusedSurveyFurnitureId(item.id)}
                                    onBlur={() => setFocusedSurveyFurnitureId(null)}
                                  >
                                    {itemName}
                                  </button>
                                  <div
                                    className={`survey-selection-seats${overCapacity ? ' is-over-capacity' : ''}`}
                                    role="group"
                                    aria-label={`${itemName}: ${occupiedTotal} occupants, catalog capacity ${catalogCapacity}${overCapacity ? ', overcrowded' : ''}`}
                                  >
                                    {overCapacity && (
                                      <span className="survey-over-capacity">Overcrowded</span>
                                    )}
                                    <button
                                      type="button"
                                      aria-label={`Decrease seat occupants for ${itemName}`}
                                      disabled={occupiedTotal === 0}
                                      onClick={() => adjustFurnitureOccupancy(item.id, -1)}
                                    >
                                      −
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Increase seat occupants for ${itemName}`}
                                      onClick={() => adjustFurnitureOccupancy(item.id, 1)}
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                        <div className="batch-group">
                          <strong>Seat observations</strong>
                          <div className="batch-buttons">
                            <button onClick={() => setSelectedObservation('occupied')}>In use</button>
                            <button onClick={() => setSelectedObservation('unoccupied')}>Open</button>
                            <button onClick={() => setSelectedObservation('not-observed')}>Clear</button>
                          </div>
                        </div>
                      </div>
                    )}
                    {selectedFurniture && (
                      <>
                        <FurnitureEditor
                          item={selectedFurniture}
                          types={furnitureTypes}
                          extraOccupants={
                            activeSurvey?.extraOccupantsByFurniture?.[selectedFurniture.id] ?? 0
                          }
                          onUpdate={updater => updateFurniture(selectedFurniture.id, updater)}
                          onAdjustOccupancy={direction => adjustFurnitureOccupancy(selectedFurniture.id, direction)}
                          onSetObservation={observation => setFurnitureObservation(selectedFurniture.id, observation)}
                        />
                        <SurveyFurniturePhoto typeId={selectedFurniture.typeId} types={furnitureTypes} />
                      </>
                    )}
                    {!selectedFurniture && selectedFurnitureIds.length === 0 && !selectedRegion && (
                      <div className="instruction-card">
                        <div>↖</div><strong>Choose furniture</strong>
                        <p>Click furniture markers on the floor map to record seat observations.</p>
                      </div>
                    )}
                    <div className="panel-footer">
                      <span className={`save-status save-status-${saveStatus}`} role="status">
                        <i className="privacy-dot"/>
                        {saveStatus === 'saving' ? 'Saving' : saveStatus === 'saved' ? 'Saved' : 'Save failed'}
                        {selectedFurnitureIds.length <= 1 && (
                          <> · {activeSurveySummary?.observed ?? 0} of {activeSurveySummary?.seats ?? 0} seats observed</>
                        )}
                      </span>
                    </div>
                  </aside>
                </div>
              </>
            )}

            {screen === 'survey' && !floor && (
              <section className="empty-state">
                <h2>This building has no floors yet</h2>
                <p>{isAdmin
                  ? 'Add a floor plan in Buildings &amp; floors before starting a survey.'
                  : 'Ask an admin to add a floor plan before starting a survey.'}</p>
                {isAdmin && (
                  <IonButton onClick={() => setScreen('buildings')}>Manage buildings &amp; floors</IonButton>
                )}
              </section>
            )}

            {screen === 'layout' && floor && (
              <>
                <Suspense fallback={<div className="screen-loading" role="status">Loading layout builder…</div>}>
                  <LayoutBuilder
                    key={floorProgressKey(floor)}
                    buildingId={floor.buildingId}
                    buildingName={floor.buildingName}
                    floorStableId={floor.stableId}
                    floorName={floor.name}
                    floorPlanSrc={floorPlanSrc}
                    onDirtyChange={setLayoutHasUnsavedChanges}
                    onBack={() => requestScreenChange('home')}
                    initialRegions={floor.isBuiltIn ? getRegions(floor.name) : []}
                    initialFurniture={floor.isBuiltIn ? getInitialFurniture(floor.name) : []}
                    furnitureTypes={furnitureTypes}
                    floorSelector={
                      <IonSelect
                        className="floor-select floor-select-title"
                        aria-label="Choose layout floor"
                        value={floorStableId}
                        interface="popover"
                        onIonChange={(event) => setFloorStableId(String(event.detail.value))}
                      >
                        {floors.map((option) => (
                          <IonSelectOption key={option.stableId} value={option.stableId}>
                            {option.name}
                          </IonSelectOption>
                        ))}
                      </IonSelect>
                    }
                    onPublished={(layout) => {
                      const layoutKey = layout.buildingId && layout.floorStableId
                        ? `${layout.buildingId}:${layout.floorStableId}`
                        : layout.floorName;
                      setPublishedLayouts(current => ({
                        ...current,
                        [layoutKey]: structuredClone(layout)
                      }));
                      const targetFloor = floors.find(item =>
                        item.buildingId === layout.buildingId &&
                        item.stableId === layout.floorStableId
                      );
                      const activeSurveyMatches = Boolean(activeSurvey && (
                        (activeSurvey.buildingId === layout.buildingId &&
                          activeSurvey.floorStableId === layout.floorStableId) ||
                        (targetFloor?.isBuiltIn &&
                          !activeSurvey.buildingId &&
                          activeSurvey.floorName === layout.floorName)
                      ));
                      const progressMatches = targetFloor
                        ? Boolean(surveyProgressByFloor[floorProgressKey(targetFloor)])
                        : false;

                      if (activeSurveyMatches && activeSurvey) {
                        const updatedSurvey = applyPublishedLayoutToSurvey(
                          { ...activeSurvey, furniture },
                          layout
                        );
                        setActiveSurvey(updatedSurvey);
                        setFurniture(updatedSurvey.furniture);
                        setSelectedFurnitureIds(current =>
                          current.filter(id => updatedSurvey.furniture.some(item => item.id === id))
                        );
                        setSelectedRegion(current =>
                          current && updatedSurvey.regions?.some(region => region.id === current)
                            ? current
                            : undefined
                        );
                      }

                      if (targetFloor) {
                        setSurveyProgressByFloor(current => {
                          const key = floorProgressKey(targetFloor);
                          const progress = current[key];
                          if (!progress) {
                            return current;
                          }
                          const updatedSurvey = applyPublishedLayoutToSurvey(
                            { ...progress.survey, furniture: progress.furniture },
                            layout
                          );
                          return {
                            ...current,
                            [key]: {
                              survey: updatedSurvey,
                              furniture: updatedSurvey.furniture
                            }
                          };
                        });
                      }

                      if (activeSurveyMatches || progressMatches) {
                        setSurveyHasUnsavedChanges(true);
                      }
                      setNotice(
                        activeSurveyMatches
                          ? 'Layout published and applied to the active survey'
                          : progressMatches
                            ? 'Layout published and applied to saved floor progress'
                            : 'Layout published for future surveys'
                      );
                    }}
                  />
                </Suspense>
                {floorPlanError && <p className="building-manager-error" role="alert">{floorPlanError}</p>}
              </>
            )}

            {screen === 'layout' && !floor && (
              <section className="empty-state">
                <h2>This building has no floors yet</h2>
                <p>{isAdmin
                  ? 'Add a floor plan in Buildings &amp; floors to start defining its layout.'
                  : 'Ask an admin to add a floor plan to start defining this layout.'}</p>
                {isAdmin && (
                  <IonButton onClick={() => setScreen('buildings')}>Manage buildings &amp; floors</IonButton>
                )}
              </section>
            )}

            {screen === 'catalog' && isAdmin && (
              <Suspense fallback={<div className="screen-loading" role="status">Loading furniture catalog…</div>}>
                <FurnitureItems onCatalogChanged={() => setFurnitureTypes(getFurnitureTypes())} />
              </Suspense>
            )}

            {screen === 'users' && isAdmin && <ManageUsers />}

            {screen === 'import' && (
              <Suspense fallback={<div className="screen-loading" role="status">Loading import tool…</div>}>
                <LocalDataImport
                  isAdmin={isAdmin}
                  onBack={() => setScreen('home')}
                  onImported={() => {
                    setBuildings(getBuildings());
                    setFurnitureTypes(getFurnitureTypes());
                    setSurveys(getSavedSurveys());
                  }}
                />
              </Suspense>
            )}

            {screen === 'saved' && <><PageToolbar title="Saved surveys" actions={<><label className="import-button"><IonIcon icon={cloudDownloadOutline}/> Import JSON<input type="file" accept="application/json,.json" onChange={importSurveyFile}/></label><IonButton fill="outline" onClick={reloadSurveys}><IonIcon slot="start" icon={searchOutline}/> Refresh list</IonButton></>} />
              {surveys.length ? <div className="survey-table full-table"><div className="table-head"><span>Survey</span><span>Surveyor</span><span>Occupancy</span><span>Date</span><span>Actions</span></div>{surveys.map((survey) => <SurveyRow key={survey.id} survey={survey} onView={viewSurvey} onExport={(format) => downloadSurvey(survey, format)}/>)}</div> : <div className="empty-state"><div>◷</div><h2>No saved surveys yet</h2><p>When you complete a survey, it will be saved here.</p><IonButton onClick={startSurvey}>Start a survey</IonButton></div>}
            </>}

            {screen === 'analysis' && (
              <Suspense fallback={<div className="screen-loading" role="status">Loading analytics…</div>}>
                <SurveyAnalytics surveys={surveys} onStartSurvey={startSurvey} />
              </Suspense>
            )}
          </main>
        </div>
        </IonContent>
        <dialog
          ref={exitDialogRef}
          className="survey-exit-dialog"
          aria-labelledby="survey-exit-title"
          aria-describedby="survey-exit-message"
          onCancel={event => {
            event.preventDefault();
            setPendingSurveyExit(null);
          }}
        >
          <h2 id="survey-exit-title">Leave the active survey?</h2>
          <p id="survey-exit-message">
            Exiting without saving will discard this survey.
            {pendingSurveyExit?.kind === 'building' && ' The building will be switched.'}
          </p>
          <div className="survey-exit-actions">
            <button ref={continueSurveyRef} type="button" onClick={() => setPendingSurveyExit(null)}>
              Continue survey
            </button>
            <button type="button" className="survey-exit-discard" onClick={() => {
              if (pendingSurveyExit) discardAndExitSurvey(pendingSurveyExit);
            }}>
              Exit without saving
            </button>
          </div>
        </dialog>
<SurveyModal
  survey={selectedSaved}
  onClose={() => setSelectedSaved(null)}
  types={furnitureTypes}
/>
</IonPage>
    </PageToolbarTarget.Provider>
</IonApp>;
}

function SurveyFurniturePhoto({ typeId, types }: {
  typeId: number;
  types: ReturnType<typeof getFurnitureTypes>;
}) {
  const catalogTypeId = types.find(type => type.ftype === typeId)?.catalogTypeId ?? typeId;
  const item = listFurnitureCatalogItems().find(entry => entry.ftype === catalogTypeId);
  const [photo, setPhoto] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let url = '';
    setPhoto('');
    setError('');
    if (item?.imageKey) {
      loadFurnitureCatalogImage(item.imageKey).then(result => {
        if (!result) return;
        if (active) {
          url = result;
          setPhoto(result);
        }
        else URL.revokeObjectURL(result);
      }).catch(reason => {
        if (active) setError(reason instanceof Error ? reason.message : 'Could not load catalog photo.');
      });
    }
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [item?.imageKey]);

  if (error) return <p className="survey-photo-error" role="alert">{error}</p>;
  return photo ? <div className="survey-photo"><img src={photo} alt={`${item?.name ?? 'Furniture'} catalog photo`} /></div> : null;
}

// Icon constant
const chairIcon = gridOutline;

/** Renders the editable occupancy fields for one selected furniture item. */
function FurnitureEditor({
  item,
  types,
  extraOccupants,
  onUpdate,
  onAdjustOccupancy,
  onSetObservation,
}: {
  item: FurnitureItem;
  types: ReturnType<typeof getFurnitureTypes>;
  extraOccupants: number;
  onUpdate: (updater: (item: FurnitureItem) => FurnitureItem) => void;
  onAdjustOccupancy: (direction: -1 | 1) => void;
  onSetObservation: (observation: SeatObservation) => void;
}) {
  const type = types.find((entry) => entry.ftype === item.typeId);
  const { occupied: occupiedSeatCount, observed: observedCount } = item.seats.reduce(
    (counts, seat) => {
      const observation = getSeatObservation(seat);
      if (observation !== 'not-observed') counts.observed += 1;
      if (observation === 'occupied') counts.occupied += 1;
      return counts;
    },
    { occupied: 0, observed: 0 }
  );
  const occupiedCount = occupiedSeatCount + extraOccupants;
  const catalogCapacity = type?.seats ?? item.seats.length;
  const overCapacity = isOverCapacity(occupiedCount, catalogCapacity);

  return (
    <div className="editor-content">
      {item.seats.length === 0 ? (
        <label className="occupants-field">
          People in this room
          <IonInput
            type="number"
            min="0"
            value={item.roomOccupants ?? 0}
            onIonInput={(event) =>
              onUpdate((current) => ({
                ...current,
                roomOccupants: Math.max(0, Number(event.detail.value ?? 0)),
              }))
            }
          />
        </label>
      ) : (
        <>
          <div className={`occupancy-summary${overCapacity ? ' is-over-capacity' : ''}`}>
            <div><strong>{occupiedCount} occupied</strong> · {observedCount} of {item.seats.length} seats observed</div>
            {overCapacity && (
              <small className="survey-over-capacity-note" role="status">
                <strong>Overcrowded</strong> · {occupiedCount - catalogCapacity} over catalog capacity
              </small>
            )}
          </div>
          <div className="occupant-adjuster" role="group" aria-label={`${type?.name ?? 'Furniture'} occupant count`}>
            <strong>Seat occupants</strong>
            <div>
              <button
                type="button"
                aria-label={`Decrease occupant count for ${type?.name ?? 'furniture'}`}
                disabled={occupiedCount === 0}
                onClick={() => onAdjustOccupancy(-1)}
              >
                −
              </button>
              <output aria-live="polite" aria-atomic="true">{occupiedCount}</output>
              <button
                type="button"
                aria-label={`Increase occupant count for ${type?.name ?? 'furniture'}`}
                onClick={() => onAdjustOccupancy(1)}
              >
                +
              </button>
            </div>
          </div>
          <div className="seat-heading">
            <strong>Seats</strong>
          </div>
          <div className="seat-quick-actions">
            <button type="button" onClick={() => onSetObservation('occupied')}>In use</button>
            <button type="button" onClick={() => onSetObservation('unoccupied')}>Open</button>
            <button type="button" onClick={() => onSetObservation('not-observed')}>Clear</button>
          </div>
          <div className="seat-visual-grid" aria-label="Seats at selected furniture">
                {item.seats.map((seat, index) => {
                  const observation = getSeatObservation(seat);
                  return (
                    <div
                  key={`${item.id}-${index}`}
                      className={`seat-tile is-${observation}`}
                    >
                      <button
                        type="button"
                        className="seat-tile-toggle"
                        aria-label={`Seat ${index + 1}, ${observation}. Toggle occupancy for this seat.`}
                        onClick={() => onUpdate(current => ({
                          ...current,
                          seats: toggleSeatObservationAt(current.seats, index)
                        }))}
                      >
                        <span className="seat-tile-icon" aria-hidden="true">▣</span>
                        <span>Seat {index + 1}</span>
                      </button>
                    </div>
                  );
                })}
          </div>
        </>
      )}
      <label className="survey-outlet-access">
        <input
          type="checkbox"
          checked={item.hasOutletAccess === true}
          onChange={event => {
            const hasOutletAccess = event.target.checked;
            onUpdate(current => ({ ...current, hasOutletAccess }));
          }}
        />
        Has access to an outlet
      </label>
      <div className="editor-meta">
        <IonIcon icon={chairIcon} />
        <span>
          {type?.name ?? 'Furniture'}
        </span>
      </div>
    </div>
  );
}

/** Displays a saved survey as a view-only detail sheet without changing its stored copy. */
function SurveyModal({
  survey,
  onClose,
  types,
}: {
  survey: Survey | null;
  onClose: () => void;
  types: ReturnType<typeof getFurnitureTypes>;
}) {
  const modalRef = useRef<HTMLIonModalElement>(null);
  const modalPresentedRef = useRef(false);
  const createdAt = survey ? new Date(survey.createdAt) : null;
  const dateTime = createdAt && Number.isFinite(createdAt.getTime())
    ? createdAt.toLocaleString()
    : 'Not recorded';
  const reportGroups = new Map<string, {
    name: string;
    room: string;
    items: FurnitureItem[];
  }>();
  for (const item of survey?.furniture ?? []) {
    const area = findSmallestContainingRegion(item, survey?.regions ?? []);
    const key = area?.id ?? 'unassigned';
    const group = reportGroups.get(key) ?? {
      name: area?.name ?? 'Unassigned area',
      room: area?.room ?? '',
      items: []
    };
    group.items.push(item);
    reportGroups.set(key, group);
  }
  const seatTotals = (survey?.furniture ?? []).reduce((total, item) => {
    total.total += item.seats.length;
    for (const seat of item.seats) {
      const observation = getSeatObservation(seat);
      if (observation !== 'not-observed') total.observed += 1;
      if (observation === 'occupied') total.occupied += 1;
    }
    return total;
  }, { occupied: 0, observed: 0, total: 0 });
  const occupancyRate = seatTotals.observed
    ? Math.round(100 * seatTotals.occupied / seatTotals.observed)
    : null;
  const coverageRate = seatTotals.total
    ? Math.round(100 * seatTotals.observed / seatTotals.total)
    : null;
  const roomOccupants = (survey?.furniture ?? []).reduce(
    (total, item) => total + Number(item.roomOccupants ?? 0),
    0
  );
  const extraOccupants = (survey?.furniture ?? []).reduce(
    (total, item) => total + Number(survey?.extraOccupantsByFurniture?.[item.id] ?? 0),
    0
  );

  useEffect(() => {
    const modal = modalRef.current;
    if (!modal) return;
    if (survey && !modalPresentedRef.current) {
      modalPresentedRef.current = true;
      void modal.present();
    } else if (!survey && modalPresentedRef.current) {
      modalPresentedRef.current = false;
      void modal.dismiss();
    }
  }, [survey]);

  return (
    <IonModal
      ref={modalRef}
      onDidDismiss={() => {
        modalPresentedRef.current = false;
        onClose();
      }}
      className="details-modal"
    >
      <IonHeader>
        <IonToolbar>
          <IonTitle>Survey report</IonTitle>
          <IonButton
            type="button"
            slot="end"
            fill="clear"
            onClick={onClose}
          >
            Done
          </IonButton>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        {survey && (
          <div className="modal-body">
            <h2>{survey.title}</h2>
            <dl className="survey-report-meta">
              <div><dt>Surveyor</dt><dd>{survey.surveyor || 'Not recorded'}</dd></div>
              <div><dt>Date and time</dt><dd>{dateTime}</dd></div>
              <div><dt>Building</dt><dd>{survey.buildingName || 'Not recorded'}</dd></div>
              <div><dt>Floor</dt><dd>{survey.floorName || 'Not recorded'}</dd></div>
            </dl>
            <section className="survey-report-summary" aria-label="Survey totals">
              <div>
                <strong>{occupancyRate === null ? 'Not available' : `${occupancyRate}%`}</strong>
                <span>Observed-seat occupancy</span>
              </div>
              <div><strong>{seatTotals.occupied}</strong><span>Occupied seats</span></div>
              <div><strong>{seatTotals.observed}</strong><span>Observed seats</span></div>
              <div><strong>{seatTotals.total}</strong><span>Total seats</span></div>
              <div><strong>{coverageRate === null ? 'Not available' : `${coverageRate}%`}</strong><span>Observation coverage</span></div>
            </section>
            <p className="survey-report-map-note">
              Furniture is grouped using this survey’s saved area snapshot. Items without a safe area match are listed as unassigned; room and additional occupants are separate from seat occupancy.
            </p>
            <p className="survey-report-map-note">
              Room occupants: {roomOccupants} · Additional occupants: {extraOccupants}
            </p>
            {reportGroups.size ? (
              [...reportGroups.entries()].map(([key, group]) => {
                const areaTotals = group.items.reduce((totals, item) => {
                  for (const seat of item.seats) {
                    const observation = getSeatObservation(seat);
                    if (observation !== 'not-observed') totals.observed += 1;
                    if (observation === 'occupied') totals.occupied += 1;
                  }
                  return totals;
                }, { occupied: 0, observed: 0 });
                const areaOccupancy = areaTotals.observed
                  ? Math.round(100 * areaTotals.occupied / areaTotals.observed)
                  : null;

                return (
                  <details className="survey-report-area" key={key}>
                    <summary className="survey-report-area-heading">
                      <span className="survey-report-area-name">{group.name}</span>
                      {group.room && <span className="survey-report-area-room">{group.room}</span>}
                      <span
                        className="survey-report-area-rate"
                        aria-label={areaOccupancy === null
                          ? 'No observed seats'
                          : `Observed-seat occupancy: ${areaOccupancy}%`}
                      >
                        {areaOccupancy === null ? 'No observations' : `${areaOccupancy}% occupancy`}
                      </span>
                    </summary>
                    <div className="survey-report-area-content">
                      {group.items.map(item => {
                        const itemOccupied = item.seats.filter(
                          seat => getSeatObservation(seat) === 'occupied'
                        ).length;
                        const itemObserved = item.seats.filter(
                          seat => getSeatObservation(seat) !== 'not-observed'
                        ).length;
                        const itemRate = itemObserved
                          ? Math.round(100 * itemOccupied / itemObserved)
                          : null;
                        const itemCoverage = item.seats.length
                          ? Math.round(100 * itemObserved / item.seats.length)
                          : null;
                        const itemRoomOccupants = Number(item.roomOccupants ?? 0);
                        const itemExtraOccupants = Number(
                          survey.extraOccupantsByFurniture?.[item.id] ?? 0
                        );
                        return (
                          <div className="modal-furniture" key={item.id}>
                            <strong>
                              {types.find(type => type.ftype === item.typeId)?.name ?? `Furniture type ${item.typeId}`}
                            </strong>
                            <span>
                              {itemOccupied} occupied · {itemObserved} observed · {item.seats.length} total seats
                            </span>
                            <span>
                              Observed-seat occupancy: {itemRate === null ? 'Not available' : `${itemRate}%`}
                              {' · '}Observation coverage: {itemCoverage === null ? 'Not available' : `${itemCoverage}%`}
                            </span>
                            {(itemRoomOccupants || itemExtraOccupants) > 0 && (
                              <small>
                                Room occupants: {itemRoomOccupants} · Additional occupants: {itemExtraOccupants}
                              </small>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </details>
                );
              })
            ) : <p>No furniture was recorded in this survey.</p>}
            <div className="export-actions">
              <IonButton
                expand="block"
                fill="outline"
                onClick={() => downloadSurvey(survey, 'json')}
              >
                <IonIcon slot="start" icon={cloudDownloadOutline} /> Export JSON
              </IonButton>
              <IonButton
                expand="block"
                onClick={() => downloadSurvey(survey, 'csv')}
              >
                <IonIcon slot="start" icon={cloudDownloadOutline} /> Export CSV
              </IonButton>
            </div>
          </div>
        )}
      </IonContent>
    </IonModal>
  );
}

/** Displays one survey row with summary metrics and optional viewing/export actions. */
function SurveyRow({
  survey,
  onView,
  onExport,
}: {
  survey: Survey;
  onView: (survey: Survey) => void;
  onExport?: (format: 'json' | 'csv') => void;
}) {
  const summary = summarizeSurvey(survey);
  const createdAt = new Date(survey.createdAt);
  const handleView = () => onView(survey);

  return (
    <div className="survey-row">
      <button type="button" className="survey-title" onClick={handleView}>
        <span className="survey-symbol">
          <IonIcon icon={layersOutline} />
        </span>
        <span>
          <strong>{survey.title}</strong>
          <small>
            {survey.buildingName ? `${survey.buildingName} · ` : ''}{survey.floorName} · {summary.furnitureCount} furniture items
          </small>
        </span>
      </button>
      <span>{survey.surveyor}</span>
      <span>
        <b className="occupancy-number">{summary.occupancy === null ? 'No data yet' : `${summary.occupancy}%`}</b>
        <small className="occupancy-track">
          <i style={{ width: `${Math.min(summary.occupancy ?? 0, 100)}%` }} />
        </small>
        <small>{summary.observed} / {summary.seats} seats observed</small>
      </span>
      <span>
        <time dateTime={survey.createdAt}>{createdAt.toLocaleDateString()}</time>
        <small>{createdAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small>
      </span>
      <span className="row-actions">
        <button type="button" onClick={handleView}>View</button>
        {onExport && (
          <>
            <button type="button" onClick={() => onExport('json')}>JSON</button>
            <button type="button" onClick={() => onExport('csv')}>CSV</button>
          </>
        )}
      </span>
    </div>
  );
 }
