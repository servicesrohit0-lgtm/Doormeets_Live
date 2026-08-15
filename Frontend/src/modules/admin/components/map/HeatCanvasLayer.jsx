import { useEffect, useMemo, useRef } from 'react';
import { useGoogleMap } from '@react-google-maps/api';

/**
 * Canvas heat layer for Google Maps.
 *
 * Google deleted `visualization.HeatmapLayer` in Maps JavaScript API 3.65 — it now throws on
 * construction rather than being absent, so there is no feature-detect that saves you. This is
 * the same two-pass algorithm the old layer used, drawn on our own canvas overlay:
 *
 *   1. Paint each point as a radial alpha gradient into a transparent canvas. Overlapping points
 *      accumulate alpha, which is what turns a cluster into a hotter spot.
 *   2. Read the alpha channel back and use it as an index into a 256-entry colour ramp, so
 *      "how much stacked up here" becomes "what colour is it".
 *
 * The canvas lives in the `overlayLayer` pane, i.e. under the markers and rectangles, so nothing
 * on top of it stops being clickable.
 */

// [offset 0..1, css colour]. Transparent at the bottom so empty map stays empty. Kept module-local
// so this file only exports the component and fast refresh keeps working.
const DEFAULT_HEAT_GRADIENT = [
  [0.0, 'rgba(56, 189, 248, 0)'],
  [0.2, 'rgba(56, 189, 248, 0.7)'],
  [0.4, 'rgba(34, 197, 94, 0.8)'],
  [0.6, 'rgba(250, 204, 21, 0.9)'],
  [0.8, 'rgba(249, 115, 22, 0.95)'],
  [1.0, 'rgba(220, 38, 38, 1)']
];

const MIN_RADIUS_PX = 14;
const MAX_RADIUS_PX = 90;

/** Bakes the colour stops into a 256x1 lookup table indexed by accumulated alpha. */
const buildPalette = (stops) => {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 256, 0);
  stops.forEach(([offset, color]) => gradient.addColorStop(offset, color));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 1);
  return ctx.getImageData(0, 0, 256, 1).data;
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/**
 * `google.maps.OverlayView` only exists once the API script has run, so the class has to be
 * built at mount time rather than at module load.
 */
const createHeatOverlayClass = () =>
  class HeatOverlay extends window.google.maps.OverlayView {
    constructor() {
      super();
      this.canvas = null;
      this.frame = null;
      this.config = { points: [], radiusMeters: 1000, maxIntensity: 1, opacity: 0.8, palette: null };
    }

    onAdd() {
      const canvas = document.createElement('canvas');
      canvas.style.position = 'absolute';
      canvas.style.pointerEvents = 'none';
      this.canvas = canvas;
      this.getPanes().overlayLayer.appendChild(canvas);
    }

    onRemove() {
      if (this.frame) cancelAnimationFrame(this.frame);
      this.frame = null;
      if (this.canvas?.parentNode) this.canvas.parentNode.removeChild(this.canvas);
      this.canvas = null;
    }

    setConfig(config) {
      this.config = { ...this.config, ...config };
      this.schedule();
    }

    // Called by the Maps API on every pan/zoom frame — coalesced so a drag repaints once per frame.
    draw() {
      this.schedule();
    }

    schedule() {
      if (!this.canvas || this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = null;
        this.render();
      });
    }

    /** Screen pixels per ground metre at the current zoom, measured off the projection itself. */
    pixelsPerMeter(projection, centre) {
      const delta = 0.01;
      const a = projection.fromLatLngToDivPixel(centre);
      const b = projection.fromLatLngToDivPixel(
        new window.google.maps.LatLng(centre.lat(), centre.lng() + delta)
      );
      const metresPerDegLng = 111320 * Math.cos((centre.lat() * Math.PI) / 180);
      if (!metresPerDegLng) return 0;
      return Math.abs(b.x - a.x) / delta / metresPerDegLng;
    }

    render() {
      const map = this.getMap();
      const projection = this.getProjection();
      if (!map || !projection || !this.canvas) return;

      const centre = map.getCenter();
      if (!centre) return;

      const { points, radiusMeters, maxIntensity, opacity, palette } = this.config;

      // Size the canvas off the map container rather than the LatLng bounds — same result, but
      // immune to the bounds inverting when the viewport straddles the antimeridian.
      const div = map.getDiv();
      const radius = clamp(
        radiusMeters * this.pixelsPerMeter(projection, centre) || MIN_RADIUS_PX,
        MIN_RADIUS_PX,
        MAX_RADIUS_PX
      );
      const pad = Math.ceil(radius * 2);
      const width = Math.ceil(div.offsetWidth) + pad * 2;
      const height = Math.ceil(div.offsetHeight) + pad * 2;
      if (width <= 0 || height <= 0) return;

      const centrePx = projection.fromLatLngToDivPixel(centre);
      const left = centrePx.x - width / 2;
      const top = centrePx.y - height / 2;

      this.canvas.width = width;
      this.canvas.height = height;
      this.canvas.style.left = `${left}px`;
      this.canvas.style.top = `${top}px`;
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;

      const ctx = this.canvas.getContext('2d');
      ctx.clearRect(0, 0, width, height);
      if (!points.length || !palette) return;

      // Pass 1 — accumulate alpha.
      for (const point of points) {
        const px = projection.fromLatLngToDivPixel(point.latLng);
        const x = px.x - left;
        const y = px.y - top;
        if (x < -radius || y < -radius || x > width + radius || y > height + radius) continue;

        // Floor at 0.08 so a single booking still leaves a visible mark next to a busy cell.
        const intensity = clamp(point.weight / maxIntensity, 0.08, 1);
        const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
        gradient.addColorStop(0, `rgba(0, 0, 0, ${intensity})`);
        gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      }

      // Pass 2 — map accumulated alpha through the colour ramp.
      const image = ctx.getImageData(0, 0, width, height);
      const data = image.data;
      for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3];
        if (alpha === 0) continue;
        const offset = alpha * 4;
        data[i] = palette[offset];
        data[i + 1] = palette[offset + 1];
        data[i + 2] = palette[offset + 2];
        data[i + 3] = Math.round(alpha * opacity);
      }
      ctx.putImageData(image, 0, 0);
    }
  };

/**
 * @param {Array<{lat:number, lng:number, weight:number}>} points
 * @param {number} radiusMeters - blob radius on the ground, so the heat reflects real area
 * @param {number} maxIntensity - weight that saturates the ramp
 */
const HeatCanvasLayer = ({
  points = [],
  radiusMeters = 1000,
  maxIntensity = 1,
  opacity = 0.8,
  gradient = DEFAULT_HEAT_GRADIENT
}) => {
  const map = useGoogleMap();
  const overlayRef = useRef(null);

  const palette = useMemo(() => buildPalette(gradient), [gradient]);

  // LatLng objects are rebuilt only when the data changes, never per frame.
  const projectedPoints = useMemo(
    () =>
      points.map((p) => ({
        latLng: new window.google.maps.LatLng(p.lat, p.lng),
        weight: p.weight
      })),
    [points]
  );

  useEffect(() => {
    if (!map || !window.google?.maps?.OverlayView) return undefined;
    const HeatOverlay = createHeatOverlayClass();
    const overlay = new HeatOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;
    return () => {
      overlay.setMap(null);
      overlayRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    overlayRef.current?.setConfig({
      points: projectedPoints,
      radiusMeters,
      maxIntensity,
      opacity,
      palette
    });
  }, [projectedPoints, radiusMeters, maxIntensity, opacity, palette]);

  return null;
};

export default HeatCanvasLayer;
