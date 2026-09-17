/**
 * Single source of truth for the Google Maps JS loader inside the admin panel.
 *
 * `useJsApiLoader` injects one script keyed by id — whichever admin map mounts first wins, and a
 * later page asking for a library the first page did not request just silently gets nothing back.
 * Loading the union from one place keeps every admin map independent of mount order.
 *
 * Deliberately no `visualization`: Maps JavaScript API 3.65 removed HeatmapLayer, and the library
 * now exists only to throw when you construct one. The coverage heatmap draws its own canvas
 * overlay instead — see components/map/HeatCanvasLayer.jsx.
 */
export const GOOGLE_MAPS_LIBRARIES = ['places', 'geometry'];

export const GOOGLE_MAPS_LOADER_OPTIONS = {
  id: 'google-map-script',
  googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY,
  libraries: GOOGLE_MAPS_LIBRARIES,
  language: typeof window !== 'undefined' ? (localStorage.getItem('appLanguage') || 'en') : 'en'
};
