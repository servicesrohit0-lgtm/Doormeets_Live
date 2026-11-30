/**
 * Default room/area catalog for the "Add Areas" step. Used as a fallback when the admin hasn't
 * (or hasn't yet) published a PropertyTemplate — see PropertyLayoutsPage.jsx, which is the real,
 * admin-managed source (`roomLibrary`/`exteriorZones`) this list defers to when available.
 */
export const DEFAULT_INTERIOR_ROOMS = [
  { code: 'BEDROOM', name: 'Bedroom', icon: '🛏️' },
  { code: 'LIVING_ROOM', name: 'Living Room', icon: '🛋️' },
  { code: 'DINING_ROOM', name: 'Dining Room', icon: '🍽️' },
  { code: 'KITCHEN', name: 'Kitchen', icon: '🍳' },
  { code: 'STORE_ROOM', name: 'Store Room', icon: '📦' },
  { code: 'BATH_ROOM', name: 'Bath Room', icon: '🚿' },
  { code: 'POOJA_ROOM', name: 'Pooja Room', icon: '🪔' },
  { code: 'CUSTOM', name: 'Custom Room', icon: '➕' }
];

export const DEFAULT_EXTERIOR_ZONES = [
  { code: 'BALCONY', name: 'Balcony', icon: '🏞️' },
  { code: 'FENCE', name: 'Fence', icon: '🚧' },
  { code: 'DOORS', name: 'Doors', icon: '🚪' },
  { code: 'GRILLS', name: 'Grills', icon: '🔲' },
  { code: 'WINDOWS', name: 'Windows', icon: '🪟' },
  { code: 'CUSTOM', name: 'Custom Area', icon: '➕' }
];

export const SHADE_OPTIONS = [
  { value: 'LIGHT', label: 'Light Shade' },
  { value: 'DARK', label: 'Dark Shade' }
];

export const REPAIR_OPTIONS = [
  { value: 'NONE', label: 'None', hint: 'Repaint — surface is already good' },
  { value: 'PUTTY', label: 'Putty', hint: 'Fresh paint — needs putty prep' },
  { value: 'PRIMER', label: 'Primer', hint: 'Repaint with a primer coat first' }
];

export const FURNISHING_OPTIONS = [
  { value: 'UNFURNISHED', label: 'Unfurnished' },
  { value: 'FURNISHED', label: 'Furnished' }
];

export const WATERPROOFING_TYPES = [
  { value: 'TILE_GROUTING_HEAVY', label: 'Tile Grouting + Heavy Waterproofing' },
  { value: 'LIGHT_WATERPROOFING', label: 'Light Waterproofing' },
  { value: 'BRICK_WATERPROOFING', label: 'Brick Waterproofing' },
  { value: 'TERRACE_WATERPROOFING', label: 'Terrace Waterproofing' }
];

export const PAINTER_CATEGORY_OPTIONS = [
  { value: 'POD', label: 'POD', hint: 'Individually-registered partner' },
  { value: 'SMB', label: 'SMB', hint: 'Registered painting business' }
];

/** width*height area, rounded to 2dp — the one place every screen computes a deduction area. */
export const area = (w, h) => Math.round((Number(w) || 0) * (Number(h) || 0) * 100) / 100;

let localIdCounter = 0;
/** React-key-only id — stripped silently by Mongoose (strict schema) before it ever persists. */
export const nextLocalId = () => `local_${Date.now()}_${localIdCounter++}`;

export const createEmptyWall = (name) => ({
  _localId: nextLocalId(),
  name: name || 'Wall',
  width: 0,
  height: 0,
  shade: 'LIGHT',
  repairType: 'NONE',
  paintingRequired: true,
  deductions: { doors: [], windows: [], cupboards: [] },
  waterproofing: []
});

export const createEmptyRoom = (typeDef, scope) => ({
  _localId: nextLocalId(),
  name: typeDef.name,
  roomCode: typeDef.code,
  scope,
  furnishing: 'UNFURNISHED',
  doorsCount: 0,
  windowsCount: 0,
  brandId: '',
  tierId: '',
  ceiling: {
    included: false,
    length: 0,
    width: 0,
    shade: 'LIGHT',
    repairType: 'NONE',
    paintingRequired: true
  },
  walls: [createEmptyWall('Wall 1')]
});


/** The faces an exterior block starts with; the vendor can add more (e.g. "Terrace wall"). */
export const EXTERIOR_FACES = ['Front', 'Back', 'Left side', 'Right side'];

/**
 * The "Add exterior" block: the outside of the building as one block, measured face by face and
 * priced with an exterior paint (admin's own list) instead of an interior brand + tier.
 */
export const createExteriorBlock = () => ({
  _localId: nextLocalId(),
  name: 'Exterior',
  roomCode: 'EXTERIOR',
  blockType: 'EXTERIOR',
  scope: 'EXTERIOR',
  exteriorPaintId: '',
  furnishing: 'UNFURNISHED',
  doorsCount: 0,
  windowsCount: 0,
  brandId: '',
  tierId: '',
  ceiling: { included: false, length: 0, width: 0, shade: 'LIGHT', repairType: 'NONE', paintingRequired: true },
  walls: EXTERIOR_FACES.map((name) => createEmptyWall(name))
});

/** An exterior block (added from "Add exterior") vs an ordinary room. */
export const isExteriorBlock = (room) => room?.blockType === 'EXTERIOR';

/**
 * A room pre-filled from the admin's property template: `wallCount` empty walls ready to measure and
 * a ceiling line when the template says the room has one.
 */
export const createRoomFromTemplate = (t) => {
  const room = createEmptyRoom({ name: t.name, code: t.roomCode }, t.scope === 'EXTERIOR' ? 'EXTERIOR' : 'INTERIOR');
  room.walls = Array.from({ length: Math.max(1, Number(t.wallCount) || 4) }, (_, i) => createEmptyWall(`Wall ${i + 1}`));
  room.ceiling = { ...room.ceiling, included: !!t.hasCeiling };
  return room;
};
