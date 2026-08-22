import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  GoogleMap,
  useJsApiLoader,
  Marker,
  Rectangle,
  Polygon,
  InfoWindow
} from '@react-google-maps/api';
import { motion } from 'framer-motion';
import { toast } from 'react-hot-toast';
import {
  FiMapPin,
  FiUsers,
  FiAlertTriangle,
  FiTrendingUp,
  FiDownload,
  FiRefreshCw,
  FiLayers,
  FiTarget,
  FiCrosshair,
  FiActivity,
  FiInfo
} from 'react-icons/fi';
import api from '../../../../services/api';
import heatmapService from '../../services/heatmapService';
import HeatCanvasLayer from '../../components/map/HeatCanvasLayer';
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../../utils/googleMaps';
import { formatCurrency } from '../../utils/adminHelpers';

const MAP_CONTAINER_STYLE = { width: '100%', height: '100%' };
const DEFAULT_CENTER = { lat: 22.7196, lng: 75.8577 };

const MAP_OPTIONS = {
  streetViewControl: false,
  mapTypeControl: true,
  fullscreenControl: true,
  zoomControl: true,
  gestureHandling: 'greedy',
  styles: [
    { featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] },
    { featureType: 'transit', elementType: 'labels', stylers: [{ visibility: 'off' }] }
  ]
};

const MAX_GAP_RECTANGLES = 200;

/**
 * Cell severity. `unzoned` is deliberately its own colour and its own word: it is not a staffing
 * problem, it is demand that fell outside every polygon, and no amount of onboarding fixes it
 * until somebody draws a zone there.
 */
const SEVERITY = {
  unzoned: { color: '#7c3aed', label: 'Outside every zone', pill: 'bg-violet-100 text-violet-700 border-violet-200' },
  critical: { color: '#dc2626', label: 'Zone has no vendors', pill: 'bg-red-100 text-red-700 border-red-200' },
  high: { color: '#ea580c', label: 'Severely stretched', pill: 'bg-orange-100 text-orange-700 border-orange-200' },
  medium: { color: '#f59e0b', label: 'Under pressure', pill: 'bg-amber-100 text-amber-700 border-amber-200' },
  healthy: { color: '#10b981', label: 'Healthy', pill: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  idle: { color: '#64748b', label: 'Idle', pill: 'bg-slate-100 text-slate-600 border-slate-200' },
  none: { color: '#94a3b8', label: 'No activity', pill: 'bg-slate-100 text-slate-500 border-slate-200' }
};

const ZONE_STATUS = {
  critical: { color: '#dc2626', label: 'Demand, zero vendors', pill: 'bg-red-100 text-red-700 border-red-200' },
  understaffed: { color: '#f59e0b', label: 'Understaffed', pill: 'bg-amber-100 text-amber-700 border-amber-200' },
  unstaffed: { color: '#94a3b8', label: 'No vendors assigned', pill: 'bg-slate-100 text-slate-600 border-slate-200' },
  idle: { color: '#64748b', label: 'Staffed, no demand', pill: 'bg-slate-100 text-slate-600 border-slate-200' },
  healthy: { color: '#10b981', label: 'Healthy', pill: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  inactive: { color: '#cbd5e1', label: 'Inactive', pill: 'bg-slate-100 text-slate-400 border-slate-200' }
};

const PERIOD_OPTIONS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '365', label: 'Last 12 months' },
  { value: 'custom', label: 'Custom range' }
];

const CELL_OPTIONS = [
  { value: '1', label: '1 km grid — street level' },
  { value: '2', label: '2 km grid — neighbourhood' },
  { value: '5', label: '5 km grid — city sector' },
  { value: '10', label: '10 km grid — regional' }
];

const severityOf = (key) => SEVERITY[key] || SEVERITY.none;
const zoneStatusOf = (key) => ZONE_STATUS[key] || ZONE_STATUS.idle;

const percentile = (values, p) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[index];
};

const ringToPath = (zone) => {
  const ring = zone?.coordinates?.coordinates?.[0];
  if (!Array.isArray(ring)) return [];
  return ring.map((c) => ({ lat: Number(c[1]), lng: Number(c[0]) }));
};

const pathCentroid = (path) => {
  if (!path.length) return null;
  const sum = path.reduce((acc, p) => ({ lat: acc.lat + p.lat, lng: acc.lng + p.lng }), { lat: 0, lng: 0 });
  return { lat: sum.lat / path.length, lng: sum.lng / path.length };
};

const StatCard = ({ icon: Icon, label, value, sub, tone = 'slate' }) => {
  const tones = {
    slate: 'bg-slate-50 text-slate-600 border-slate-200',
    blue: 'bg-blue-50 text-blue-600 border-blue-200',
    emerald: 'bg-emerald-50 text-emerald-600 border-emerald-200',
    amber: 'bg-amber-50 text-amber-600 border-amber-200',
    red: 'bg-red-50 text-red-600 border-red-200',
    violet: 'bg-violet-50 text-violet-600 border-violet-200'
  };
  return (
    <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
          <p className="text-2xl font-bold text-slate-900 mt-1 truncate">{value}</p>
          {sub && <p className="text-[11px] text-slate-500 mt-0.5 leading-tight">{sub}</p>}
        </div>
        <div className={`p-2 rounded-xl border ${tones[tone]}`}>
          <Icon className="w-4 h-4" />
        </div>
      </div>
    </div>
  );
};

const Pill = ({ tone, children }) => (
  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${tone}`}>{children}</span>
);

const LayerToggle = ({ active, onClick, color, children }) => (
  <button
    type="button"
    onClick={onClick}
    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer ${
      active ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
    }`}
  >
    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
    {children}
  </button>
);

const AdminHeatmap = () => {
  const { isLoaded, loadError } = useJsApiLoader(GOOGLE_MAPS_LOADER_OPTIONS);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState([]);
  const [zoneOptions, setZoneOptions] = useState([]);

  const [filters, setFilters] = useState({
    period: '30',
    startDate: new Date(new Date().setDate(new Date().getDate() - 30)).toISOString().split('T')[0],
    endDate: new Date().toISOString().split('T')[0],
    categoryId: '',
    categoryTitle: '',
    zoneId: '',
    cellKm: '2',
    includeUnapproved: false
  });

  const [layers, setLayers] = useState({
    demand: true,
    gaps: true,
    zones: true,
    vendors: true,
    users: true
  });

  const [panel, setPanel] = useState('zones');
  const [selectedCell, setSelectedCell] = useState(null);
  const [selectedVendor, setSelectedVendor] = useState(null);
  const [selectedZone, setSelectedZone] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);
  const mapRef = useRef(null);
  const hasFitBounds = useRef(false);

  // Filter dropdowns are loaded once — they must keep listing every option even after a filter
  // narrows the report payload down to a single category or zone.
  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [catRes, zoneRes] = await Promise.all([
          api.get('/admin/categories'),
          api.get('/admin/zones')
        ]);
        setCategories(catRes.data?.categories || catRes.data?.data || []);
        setZoneOptions(zoneRes.data?.zones || []);
      } catch (error) {
        console.error('Heatmap filter options error:', error);
      }
    };
    loadOptions();
  }, []);

  const fetchHeatmap = useCallback(async () => {
    try {
      setLoading(true);
      const params = { cellKm: filters.cellKm };

      if (filters.period === 'custom') {
        params.startDate = filters.startDate;
        params.endDate = filters.endDate;
      } else {
        params.days = filters.period;
      }

      if (filters.categoryId) {
        // Bookings store the category title, vendor rows may store either — send both.
        params.categoryId = filters.categoryId;
        if (filters.categoryTitle) params.category = filters.categoryTitle;
      }
      if (filters.zoneId) params.zoneId = filters.zoneId;
      if (filters.includeUnapproved) params.includeUnapproved = 'true';

      const res = await heatmapService.getOverview(params);
      if (res.success) {
        setData(res.data);
        setSelectedCell(null);
        setSelectedVendor(null);
        setSelectedZone(null);
        setSelectedUser(null);
      } else {
        toast.error(res.message || 'Failed to load heatmap');
      }
    } catch (error) {
      console.error('Heatmap fetch error:', error);
      toast.error(error?.response?.data?.message || 'Failed to load coverage heatmap');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchHeatmap();
  }, [fetchHeatmap]);

  const summary = data?.summary;
  const cells = useMemo(() => data?.cells || [], [data]);
  const vendors = useMemo(() => data?.vendors || [], [data]);
  const heatmapUsers = useMemo(() => data?.users || [], [data]);
  const gaps = useMemo(() => data?.gaps || [], [data]);
  const zones = useMemo(() => data?.zones || [], [data]);

  const zonesNeedingVendors = useMemo(
    () => zones.filter((z) => z.isActive && (z.recommendedVendors > 0 || z.status === 'critical')),
    [zones]
  );

  const onMapLoad = useCallback((map) => {
    mapRef.current = map;
  }, []);

  // Frame the map on the data the first time a non-empty report lands. Later refreshes keep
  // whatever the admin has panned to.
  useEffect(() => {
    if (!isLoaded || !mapRef.current || hasFitBounds.current) return;
    const points = [...cells, ...vendors, ...heatmapUsers];
    const zonePaths = zones.flatMap(ringToPath);
    if (points.length === 0 && zonePaths.length === 0) return;

    const bounds = new window.google.maps.LatLngBounds();
    points.forEach((p) => bounds.extend({ lat: p.lat, lng: p.lng }));
    zonePaths.forEach((p) => bounds.extend(p));
    mapRef.current.fitBounds(bounds, 48);
    hasFitBounds.current = true;
  }, [isLoaded, cells, vendors, heatmapUsers, zones]);

  const focusPoint = (point, zoom = 13) => {
    if (!mapRef.current || !point) return;
    mapRef.current.panTo(point);
    if (mapRef.current.getZoom() < zoom) mapRef.current.setZoom(zoom);
  };

  const focusCell = (cell) => {
    setSelectedZone(null);
    setSelectedVendor(null);
    setSelectedUser(null);
    setSelectedCell(cell);
    focusPoint({ lat: cell.lat, lng: cell.lng });
  };

  const focusZone = (zone) => {
    setSelectedCell(null);
    setSelectedVendor(null);
    setSelectedUser(null);
    const path = ringToPath(zone);
    setSelectedZone({ ...zone, centroid: pathCentroid(path) });
    if (mapRef.current && path.length) {
      const bounds = new window.google.maps.LatLngBounds();
      path.forEach((p) => bounds.extend(p));
      mapRef.current.fitBounds(bounds, 64);
    }
  };

  // The admin picking a zone in the filter dropdown re-fetches the report scoped to just that
  // zone (`zoneDocs` on the backend narrows to it), so as soon as that narrower `zones` array
  // lands, pan/zoom the map straight to its boundary instead of leaving whatever view was already
  // showing. Clearing the filter goes back to "all zones" and this simply stops firing.
  useEffect(() => {
    if (!isLoaded || !mapRef.current || !filters.zoneId) return;
    const zone = zones.find((z) => String(z._id) === String(filters.zoneId));
    if (zone) focusZone(zone);
  }, [filters.zoneId, zones, isLoaded]);

  const heatPoints = useMemo(
    () => cells.map((c) => ({ lat: c.lat, lng: c.lng, weight: c.bookings })),
    [cells]
  );

  // One runaway cell would otherwise saturate the gradient and flatten everything else, so the
  // heat scale tops out at the 90th percentile of cell volume.
  const maxIntensity = useMemo(() => {
    if (cells.length === 0) return 1;
    return Math.max(3, percentile(cells.map((c) => c.bookings), 0.9));
  }, [cells]);

  const gapRectangles = useMemo(
    () => (layers.gaps ? gaps.slice(0, MAX_GAP_RECTANGLES) : []),
    [layers.gaps, gaps]
  );

  const handleExportZones = () => {
    if (zones.length === 0) {
      toast.error('No zones to export');
      return;
    }
    const headers = [
      'zone', 'status', 'active', 'area_km2', 'vendors_assigned', 'bookings',
      'unserved', 'bookings_per_vendor', 'vendors_needed', 'revenue'
    ];
    const rows = zones.map((z) => [
      z.name,
      z.status,
      z.isActive ? 'yes' : 'no',
      z.areaKm2,
      z.vendors,
      z.bookings,
      z.unserved,
      z.bookingsPerVendor ?? '',
      z.recommendedVendors,
      z.revenue
    ]);

    if (summary?.unzonedBookings > 0) {
      rows.push([
        'OUTSIDE EVERY ZONE', 'unzoned', 'n/a', '', 0,
        summary.unzonedBookings, '', '', Math.ceil(summary.unzonedBookings / (summary.bookingsPerVendor || 1)), ''
      ]);
    }

    const csv = [headers, ...rows]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `zone_staffing_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success('Zone staffing exported');
  };

  if (loadError) {
    return (
      <div className="p-8 bg-red-50 text-red-700 border border-red-200 rounded-2xl text-center">
        <h3 className="font-bold text-lg mb-2">Google Maps failed to load</h3>
        <p className="text-sm">Check <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> and that the Maps JavaScript API is enabled for it.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + filters */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <FiCrosshair className="text-blue-500" /> Coverage Heatmap
            </h1>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl">
              Where the bookings come from, which service zones have vendors assigned to serve them,
              and which areas are generating demand nobody can be dispatched to.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filters.period}
              onChange={(e) => setFilters((f) => ({ ...f, period: e.target.value }))}
              className="px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl bg-white text-slate-700 cursor-pointer"
            >
              {PERIOD_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>

            {filters.period === 'custom' && (
              <>
                <input
                  type="date"
                  value={filters.startDate}
                  onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
                  className="px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl text-slate-700"
                />
                <input
                  type="date"
                  value={filters.endDate}
                  onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
                  className="px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl text-slate-700"
                />
              </>
            )}

            <select
              value={filters.categoryId}
              onChange={(e) => {
                const picked = categories.find((c) => String(c._id || c.id) === e.target.value);
                setFilters((f) => ({ ...f, categoryId: e.target.value, categoryTitle: picked?.title || '' }));
              }}
              className="px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl bg-white text-slate-700 cursor-pointer"
            >
              <option value="">All services</option>
              {categories.map((c) => (
                <option key={c._id || c.id} value={c._id || c.id}>{c.title}</option>
              ))}
            </select>

            <select
              value={filters.zoneId}
              onChange={(e) => setFilters((f) => ({ ...f, zoneId: e.target.value }))}
              className="px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl bg-white text-slate-700 cursor-pointer"
            >
              <option value="">All zones</option>
              {zoneOptions.map((z) => (
                <option key={z._id} value={z._id}>{z.name}</option>
              ))}
            </select>

            <select
              value={filters.cellKm}
              onChange={(e) => setFilters((f) => ({ ...f, cellKm: e.target.value }))}
              className="px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl bg-white text-slate-700 cursor-pointer"
            >
              {CELL_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>

            <button
              onClick={fetchHeatmap}
              disabled={loading}
              className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {summary?.unzonedBookings > 0 && (
          <div className="mt-3 flex items-start gap-2 text-[11px] text-violet-700 bg-violet-50 border border-violet-200 rounded-xl px-3 py-2">
            <FiAlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              <b>{summary.unzonedBookings} bookings</b> landed outside every service zone. No vendor can be
              dispatched to them no matter how many you onboard — a zone has to be drawn there first.
            </span>
          </div>
        )}

        {summary?.vendorsWithoutZone > 0 && (
          <div className="mt-2 flex items-start gap-2 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            <FiInfo className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              <b>{summary.vendorsWithoutZone} vendors</b> have no zone assigned and no legacy zone, so they
              receive nothing. Assign them in Admin → Vendors → Edit Vendor Settings.
            </span>
          </div>
        )}
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-7 gap-4">
        <StatCard
          icon={FiUsers}
          tone="blue"
          label="Vendors"
          value={summary?.totalVendors ?? '—'}
          sub={summary ? `${summary.servingVendors} serving a zone · ${summary.onlineVendors} online` : ''}
        />
        <StatCard
          icon={FiMapPin}
          tone="amber"
          label="Users mapped"
          value={summary?.mappedUsers?.toLocaleString('en-IN') ?? '—'}
          sub={filters.zoneId ? 'Default address, in the selected zone' : 'Default address on file'}
        />
        <StatCard
          icon={FiLayers}
          tone="emerald"
          label="Area covered"
          value={summary ? `${summary.coverageAreaKm2.toLocaleString('en-IN')} km²` : '—'}
          sub={summary ? `${summary.zonesStaffed} of ${summary.zonesTotal} zones staffed · ${summary.servicedAreaKm2.toLocaleString('en-IN')} km² drawn` : ''}
        />
        <StatCard
          icon={FiActivity}
          tone="violet"
          label="Bookings in range"
          value={summary?.totalBookings?.toLocaleString('en-IN') ?? '—'}
          sub={summary ? `${formatCurrency(summary.revenue)} completed revenue` : ''}
        />
        <StatCard
          icon={FiTarget}
          tone={summary && summary.bookingsInsideCoveragePct < 90 ? 'amber' : 'emerald'}
          label="Inside coverage"
          value={summary ? `${summary.bookingsInsideCoveragePct}%` : '—'}
          sub="Bookings in a zone that has vendors"
        />
        <StatCard
          icon={FiAlertTriangle}
          tone="red"
          label="Unserved demand"
          value={summary?.unservedBookings?.toLocaleString('en-IN') ?? '—'}
          sub={summary ? `${summary.unzonedBookings} outside every zone` : ''}
        />
        <StatCard
          icon={FiTrendingUp}
          tone="amber"
          label="Vendors needed"
          value={summary?.recommendedVendorsTotal ?? '—'}
          sub={summary ? `At ${summary.bookingsPerVendor} bookings per vendor` : ''}
        />
      </div>

      {/* Map + side panel */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h3 className="font-bold text-slate-800 text-base flex items-center gap-2">
              <FiMapPin className="text-blue-500" /> Demand vs zone coverage
            </h3>
            <div className="flex flex-wrap gap-2">
              <LayerToggle active={layers.demand} onClick={() => setLayers((l) => ({ ...l, demand: !l.demand }))} color="#f97316">
                Booking heat
              </LayerToggle>
              <LayerToggle active={layers.gaps} onClick={() => setLayers((l) => ({ ...l, gaps: !l.gaps }))} color="#dc2626">
                Demand gaps
              </LayerToggle>
              <LayerToggle active={layers.zones} onClick={() => setLayers((l) => ({ ...l, zones: !l.zones }))} color="#10b981">
                Zone coverage
              </LayerToggle>
              <LayerToggle active={layers.vendors} onClick={() => setLayers((l) => ({ ...l, vendors: !l.vendors }))} color="#2563eb">
                Vendors
              </LayerToggle>
              <LayerToggle active={layers.users} onClick={() => setLayers((l) => ({ ...l, users: !l.users }))} color="#eab308">
                Users
              </LayerToggle>
            </div>
          </div>

          <div className="h-[560px] w-full rounded-xl overflow-hidden border border-slate-200 relative">
            {!isLoaded ? (
              <div className="h-full flex items-center justify-center bg-slate-100 text-slate-400 text-sm">Loading map…</div>
            ) : (
              <GoogleMap
                mapContainerStyle={MAP_CONTAINER_STYLE}
                center={DEFAULT_CENTER}
                zoom={11}
                options={MAP_OPTIONS}
                onLoad={onMapLoad}
                onClick={() => { setSelectedCell(null); setSelectedVendor(null); setSelectedZone(null); setSelectedUser(null); }}
              >
                {/* Zone coverage — drawn as a BOUNDARY, not a filled block.
                    A zone and a demand-gap cell can both be "critical", and a filled zone in the
                    same red as a filled cell is impossible to tell apart on the map. Zones are
                    outlines with only a wash of fill; gap cells below stay solid. Region = outline,
                    demand = filled square. */}
                {layers.zones && zones.map((zone) => {
                  const path = ringToPath(zone);
                  if (path.length === 0) return null;
                  const status = zoneStatusOf(zone.status);
                  return (
                    <Polygon
                      key={zone._id}
                      paths={path}
                      onClick={() => focusZone(zone)}
                      options={{
                        strokeColor: status.color,
                        strokeOpacity: zone.isActive ? 1 : 0.45,
                        strokeWeight: zone.isActive ? 3.5 : 1.5,
                        fillColor: status.color,
                        fillOpacity: zone.isActive ? 0.04 : 0.02,
                        zIndex: 1
                      }}
                    />
                  );
                })}

                {/* Booking density — own canvas overlay; Maps JS 3.65 deleted HeatmapLayer */}
                {layers.demand && heatPoints.length > 0 && (
                  <HeatCanvasLayer
                    points={heatPoints}
                    // One blob covers roughly one grid cell of real ground, so zooming out
                    // merges neighbours the way density actually merges.
                    radiusMeters={(data?.meta?.cellKm || 2) * 700}
                    maxIntensity={maxIntensity}
                    opacity={0.78}
                  />
                )}

                {/* Demand gaps — click for the full breakdown */}
                {gapRectangles.map((cell) => (
                  <Rectangle
                    key={`gap-${cell.id}`}
                    bounds={{
                      north: cell.bounds.north,
                      south: cell.bounds.south,
                      east: cell.bounds.east,
                      west: cell.bounds.west
                    }}
                    onClick={() => focusCell(cell)}
                    options={{
                      strokeColor: severityOf(cell.severity).color,
                      strokeOpacity: 0.9,
                      strokeWeight: 1.5,
                      fillColor: severityOf(cell.severity).color,
                      fillOpacity: 0.1 + (cell.gapScore / 100) * 0.35,
                      zIndex: 4
                    }}
                  />
                ))}

                {/* Vendor pins — where they live, which is not where they are allowed to work */}
                {layers.vendors && vendors.map((vendor) => (
                  <Marker
                    key={vendor._id}
                    position={{ lat: vendor.lat, lng: vendor.lng }}
                    onClick={() => { setSelectedVendor(vendor); setSelectedCell(null); setSelectedZone(null); setSelectedUser(null); }}
                    icon={{
                      path: window.google.maps.SymbolPath.CIRCLE,
                      scale: 5.5,
                      fillColor: vendor.isOnline ? '#2563eb' : '#64748b',
                      fillOpacity: 1,
                      strokeColor: '#ffffff',
                      strokeWeight: 1.5
                    }}
                    zIndex={5}
                  />
                ))}

                {/* User pins — each customer's own DEFAULT address, plotted straight from their
                    account setting rather than any one booking, so it stays in sync the moment
                    they change it and a fresh report is pulled. When a zone filter is active the
                    backend has already limited this list to that zone's users. */}
                {layers.users && heatmapUsers.map((user) => (
                  <Marker
                    key={user._id}
                    position={{ lat: user.lat, lng: user.lng }}
                    onClick={() => { setSelectedUser(user); setSelectedCell(null); setSelectedZone(null); setSelectedVendor(null); }}
                    icon={{
                      path: window.google.maps.SymbolPath.CIRCLE,
                      scale: 5,
                      fillColor: '#eab308',
                      fillOpacity: 1,
                      strokeColor: '#ffffff',
                      strokeWeight: 1.5
                    }}
                    zIndex={5}
                  />
                ))}

                {selectedVendor && (
                  <InfoWindow
                    position={{ lat: selectedVendor.lat, lng: selectedVendor.lng }}
                    onCloseClick={() => setSelectedVendor(null)}
                  >
                    <div className="min-w-[180px]">
                      <p className="font-bold text-slate-800 text-xs m-0">
                        {selectedVendor.businessName || selectedVendor.name}
                      </p>
                      <p className="text-[11px] text-slate-500 m-0 mt-0.5">
                        {selectedVendor.isOnline ? '🔵 Online' : '⚪ Offline'} · assigned to {selectedVendor.zoneCount} zone{selectedVendor.zoneCount === 1 ? '' : 's'}
                      </p>
                      <p className="text-[11px] text-slate-500 m-0 mt-0.5">
                        ⭐ {selectedVendor.rating?.toFixed?.(1) || 0} · {selectedVendor.completedJobs} jobs done
                      </p>
                      {selectedVendor.phone && (
                        <p className="text-[10px] text-slate-400 m-0 mt-0.5">{selectedVendor.phone}</p>
                      )}
                    </div>
                  </InfoWindow>
                )}

                {selectedUser && (
                  <InfoWindow
                    position={{ lat: selectedUser.lat, lng: selectedUser.lng }}
                    onCloseClick={() => setSelectedUser(null)}
                  >
                    <div className="min-w-[180px]">
                      <p className="font-bold text-slate-800 text-xs m-0">
                        {selectedUser.name || 'Unnamed user'}
                      </p>
                      <p className="text-[11px] text-slate-500 m-0 mt-0.5">
                        {[
                          selectedUser.address?.addressLine1,
                          selectedUser.address?.addressLine2,
                          selectedUser.address?.city,
                          selectedUser.address?.state,
                          selectedUser.address?.pincode
                        ].filter(Boolean).join(', ') || 'No default address on file'}
                      </p>
                      <p className="text-[11px] text-slate-500 m-0 mt-0.5">
                        Zone: <b>{selectedUser.zone ? selectedUser.zone.name : 'outside every zone'}</b>
                      </p>
                      {selectedUser.phone && (
                        <p className="text-[10px] text-slate-400 m-0 mt-0.5">{selectedUser.phone}</p>
                      )}
                    </div>
                  </InfoWindow>
                )}

                {selectedZone?.centroid && (
                  <InfoWindow position={selectedZone.centroid} onCloseClick={() => setSelectedZone(null)}>
                    <div className="min-w-[200px]">
                      <p className="font-bold text-slate-800 text-xs m-0">{selectedZone.name}</p>
                      <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-600">
                        <p className="m-0">Vendors assigned: <b>{selectedZone.vendors}</b></p>
                        <p className="m-0">Users (default address): <b className="text-amber-600">{selectedZone.users ?? 0}</b></p>
                        <p className="m-0">Bookings: <b>{selectedZone.bookings}</b> · unserved <b className="text-red-600">{selectedZone.unserved}</b></p>
                        {selectedZone.bookingsPerVendor !== null && (
                          <p className="m-0">Load: <b>{selectedZone.bookingsPerVendor}</b> per vendor</p>
                        )}
                        <p className="m-0">Area: <b>{selectedZone.areaKm2.toLocaleString('en-IN')} km²</b></p>
                        {selectedZone.recommendedVendors > 0 && (
                          <p className="m-0 text-orange-600 font-bold">
                            Assign {selectedZone.recommendedVendors} more vendor{selectedZone.recommendedVendors > 1 ? 's' : ''}
                          </p>
                        )}
                      </div>
                    </div>
                  </InfoWindow>
                )}

                {selectedCell && (
                  <InfoWindow
                    position={{ lat: selectedCell.lat, lng: selectedCell.lng }}
                    onCloseClick={() => setSelectedCell(null)}
                  >
                    <div className="min-w-[210px]">
                      <p className="font-bold text-slate-800 text-xs m-0">
                        {selectedCell.area?.label || 'Unnamed area'}
                      </p>
                      <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-600">
                        <p className="m-0">
                          Zone: <b>{selectedCell.zone ? selectedCell.zone.name : 'none — outside every zone'}</b>
                        </p>
                        <p className="m-0">Bookings: <b>{selectedCell.bookings}</b> ({selectedCell.completed} completed)</p>
                        <p className="m-0">Unserved: <b className="text-red-600">{selectedCell.unserved}</b></p>
                        <p className="m-0">Vendors in this zone: <b>{selectedCell.zoneVendors}</b></p>
                        {selectedCell.bookingsPerZoneVendor !== null && (
                          <p className="m-0">Load here: <b>{selectedCell.bookingsPerZoneVendor}</b> per zone vendor</p>
                        )}
                        <p className="m-0">Revenue: <b>{formatCurrency(selectedCell.revenue)}</b></p>
                        {selectedCell.topCategories?.length > 0 && (
                          <p className="m-0 text-slate-400">
                            Top: {selectedCell.topCategories.map((t) => t.name).join(', ')}
                          </p>
                        )}
                      </div>
                    </div>
                  </InfoWindow>
                )}
              </GoogleMap>
            )}

            {loading && (
              <div className="absolute inset-0 bg-white/60 backdrop-blur-[1px] flex items-center justify-center">
                <div className="px-4 py-2 bg-white rounded-xl border border-slate-200 shadow text-xs font-bold text-slate-600 flex items-center gap-2">
                  <FiRefreshCw className="w-3.5 h-3.5 animate-spin" /> Recalculating grid…
                </div>
              </div>
            )}
          </div>

          {/* Legend */}
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="w-10 h-2 rounded-full" style={{ background: 'linear-gradient(90deg,#38bdf8,#22c55e,#facc15,#dc2626)' }} />
              Low → high booking density
            </span>
            <span className="w-full flex flex-wrap items-center gap-x-5 gap-y-2">
              <span className="font-semibold text-slate-600">Zone outlines:</span>
              {['healthy', 'understaffed', 'critical'].map((key) => (
                <span key={key} className="flex items-center gap-1.5">
                  <span className="w-4 h-3 rounded-[2px]" style={{ border: `2.5px solid ${ZONE_STATUS[key].color}`, backgroundColor: `${ZONE_STATUS[key].color}0d` }} />
                  {ZONE_STATUS[key].label}
                </span>
              ))}
            </span>
            <span className="w-full flex flex-wrap items-center gap-x-5 gap-y-2">
              <span className="font-semibold text-slate-600">Filled squares (demand):</span>
              {/* Must list every severity the gap layer actually draws, or a colour appears on
                  the map with nothing explaining it — `medium` was missing here. */}
              {['critical', 'high', 'medium', 'unzoned'].map((key) => (
                <span key={key} className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: `${SEVERITY[key].color}80`, border: `1px solid ${SEVERITY[key].color}` }} />
                  {SEVERITY[key].label}
                </span>
              ))}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-blue-600 border border-white ring-1 ring-slate-200" /> Vendor home location
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full ring-1 ring-slate-200" style={{ backgroundColor: '#eab308', border: '1px solid white' }} /> User default address
            </span>
          </div>
        </div>

        {/* Side panel */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col">
          <div className="flex items-center gap-1 p-2 border-b border-slate-100">
            {[
              { key: 'zones', label: 'Need vendors', count: zonesNeedingVendors.length },
              { key: 'gaps', label: 'Demand gaps', count: gaps.length },
              { key: 'hotspots', label: 'Hotspots', count: data?.hotspots?.length || 0 }
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => setPanel(tab.key)}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  panel === tab.key ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                {tab.label}
                <span className={`ml-1.5 ${panel === tab.key ? 'text-slate-300' : 'text-slate-400'}`}>{tab.count}</span>
              </button>
            ))}
          </div>

          <div className="p-4 flex-1 overflow-y-auto max-h-[560px] space-y-2.5">
            {panel === 'zones' && (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-[11px] text-slate-500 leading-tight pr-2">
                    Vendors are assigned per zone, so this is the list you act on.
                  </p>
                  <button
                    onClick={handleExportZones}
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <FiDownload className="w-3 h-3" /> CSV
                  </button>
                </div>

                {summary?.unzonedBookings > 0 && (
                  <div className="p-3 rounded-xl border border-violet-200 bg-violet-50">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-xs text-violet-900">Outside every zone</p>
                      <Pill tone={SEVERITY.unzoned.pill}>Draw a zone</Pill>
                    </div>
                    <p className="text-[11px] text-violet-700 mt-1">
                      {summary.unzonedBookings} bookings across {summary.unzonedCells} areas could never be
                      dispatched. Onboarding vendors will not reach them.
                    </p>
                  </div>
                )}

                {zones.length === 0 && !loading && (
                  <p className="text-xs text-slate-400 italic py-6 text-center">
                    No service zones drawn yet. Create them in Zone Management.
                  </p>
                )}

                {zones.map((zone, index) => (
                  <motion.button
                    key={zone._id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(index * 0.02, 0.3) }}
                    onClick={() => focusZone(zone)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      String(selectedZone?._id) === String(zone._id)
                        ? 'border-slate-900 bg-slate-50'
                        : 'border-slate-100 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-xs text-slate-800 truncate">{zone.name}</p>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {zone.areaKm2.toLocaleString('en-IN')} km²
                        </p>
                      </div>
                      {zone.recommendedVendors > 0 && (
                        <div
                          className="shrink-0 px-2 h-9 rounded-lg grid place-items-center text-[11px] font-bold text-white"
                          style={{ backgroundColor: zoneStatusOf(zone.status).color }}
                        >
                          +{zone.recommendedVendors}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-4 gap-2 mt-2.5">
                      <div>
                        <p className="text-[9px] uppercase font-bold text-slate-400">Vendors</p>
                        <p className={`text-sm font-bold ${zone.vendors === 0 ? 'text-red-600' : 'text-slate-800'}`}>
                          {zone.vendors}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] uppercase font-bold text-slate-400">Users</p>
                        <p className="text-sm font-bold text-amber-600">{zone.users ?? 0}</p>
                      </div>
                      <div>
                        <p className="text-[9px] uppercase font-bold text-slate-400">Bookings</p>
                        <p className="text-sm font-bold text-slate-800">{zone.bookings}</p>
                      </div>
                      <div>
                        <p className="text-[9px] uppercase font-bold text-slate-400">Per vendor</p>
                        <p className="text-sm font-bold text-slate-800">{zone.bookingsPerVendor ?? '—'}</p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-slate-100">
                      <Pill tone={zoneStatusOf(zone.status).pill}>{zoneStatusOf(zone.status).label}</Pill>
                      {zone.unserved > 0 && (
                        <span className="text-[10px] font-bold text-red-600">{zone.unserved} unserved</span>
                      )}
                    </div>
                  </motion.button>
                ))}
              </>
            )}

            {panel === 'gaps' && (
              <>
                <p className="text-[11px] text-slate-500 leading-tight">
                  Where inside (and outside) your zones the unmet demand actually sits.
                </p>

                {gaps.length === 0 && !loading && (
                  <p className="text-xs text-slate-400 italic py-6 text-center">
                    No demand gaps in this range — every area with bookings sits in a staffed zone.
                  </p>
                )}

                {gaps.map((cell, index) => (
                  <motion.button
                    key={cell.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(index * 0.02, 0.3) }}
                    onClick={() => focusCell(cell)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      selectedCell?.id === cell.id
                        ? 'border-slate-900 bg-slate-50'
                        : 'border-slate-100 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-xs text-slate-800 truncate">
                          {cell.area?.label || 'Unnamed area'}
                        </p>
                        <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                          {cell.zone ? cell.zone.name : 'Outside every zone'}
                        </p>
                      </div>
                      <div
                        className="shrink-0 w-9 h-9 rounded-lg grid place-items-center text-[11px] font-bold text-white"
                        style={{ backgroundColor: severityOf(cell.severity).color }}
                        title="Gap score"
                      >
                        {cell.gapScore}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 mt-2.5">
                      <div>
                        <p className="text-[9px] uppercase font-bold text-slate-400">Bookings</p>
                        <p className="text-sm font-bold text-slate-800">{cell.bookings}</p>
                      </div>
                      <div>
                        <p className="text-[9px] uppercase font-bold text-slate-400">Unserved</p>
                        <p className={`text-sm font-bold ${cell.unserved > 0 ? 'text-red-600' : 'text-slate-800'}`}>
                          {cell.unserved}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] uppercase font-bold text-slate-400">Zone vendors</p>
                        <p className={`text-sm font-bold ${cell.zoneVendors === 0 ? 'text-red-600' : 'text-slate-800'}`}>
                          {cell.zone ? cell.zoneVendors : '—'}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-slate-100">
                      <Pill tone={severityOf(cell.severity).pill}>{severityOf(cell.severity).label}</Pill>
                    </div>
                  </motion.button>
                ))}
              </>
            )}

            {panel === 'hotspots' && (
              <>
                <p className="text-[11px] text-slate-500 leading-tight">
                  Highest booking volume per {data?.meta?.cellKm || 2} km cell.
                </p>
                {(data?.hotspots || []).map((cell, index) => (
                  <button
                    key={cell.id}
                    onClick={() => focusCell(cell)}
                    className="w-full text-left p-3 rounded-xl border border-slate-100 hover:border-slate-300 transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-[10px] font-bold grid place-items-center shrink-0">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-xs text-slate-800 truncate">{cell.area?.label || 'Unnamed area'}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                          {cell.bookings} bookings · {formatCurrency(cell.revenue)} · {cell.zone?.name || 'no zone'}
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-orange-500 rounded-full"
                        style={{ width: `${(cell.bookings / (data.hotspots[0]?.bookings || 1)) * 100}%` }}
                      />
                    </div>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Area table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="font-bold text-slate-800 text-base">Where the bookings come from</h3>
          <p className="text-xs text-slate-500 mt-0.5">Grouped by the city and pincode on the booking address.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="text-left font-bold px-5 py-3">Area</th>
                <th className="text-right font-bold px-5 py-3">Bookings</th>
                <th className="text-right font-bold px-5 py-3">Unserved</th>
                <th className="text-right font-bold px-5 py-3">Revenue</th>
                <th className="text-left font-bold px-5 py-3 w-1/3">Share of demand</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.topAreas || []).map((area) => {
                const top = data.topAreas[0]?.bookings || 1;
                return (
                  <tr key={area.label} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3">
                      <p className="font-bold text-slate-800 text-xs">{area.city || 'Unknown city'}</p>
                      <p className="text-[11px] text-slate-400">{area.pincode || 'No pincode'}</p>
                    </td>
                    <td className="px-5 py-3 text-right font-bold text-slate-800">{area.bookings}</td>
                    <td className={`px-5 py-3 text-right font-bold ${area.unserved > 0 ? 'text-red-600' : 'text-slate-400'}`}>
                      {area.unserved}
                    </td>
                    <td className="px-5 py-3 text-right text-slate-600">{formatCurrency(area.revenue)}</td>
                    <td className="px-5 py-3">
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500 rounded-full" style={{ width: `${(area.bookings / top) * 100}%` }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
              {(!data?.topAreas || data.topAreas.length === 0) && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-400 italic">
                    No bookings with a mapped address in this range.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Methodology */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-[11px] text-slate-500 leading-relaxed">
        <p className="font-bold text-slate-600 mb-1 flex items-center gap-1.5"><FiInfo className="w-3.5 h-3.5" /> How these numbers are built</p>
        <p>
          <b>Supply is zone assignment, not distance.</b> This platform dispatches on zones: a vendor is
          eligible for a booking when the booking's zone is in their assigned zones (or, for vendors who
          were never assigned, their legacy zone). Distance is used only to order the eligible vendors, so
          a vendor's own service radius is not what decides who gets the job — and it is not what this page
          measures. <b>Area covered</b> is the ground inside active zones that have at least one vendor
          assigned, measured by unioning the polygons on a shared grid so nested zones are not counted
          twice. <b>Demand</b> is every booking with coordinates, placed in a {data?.meta?.cellKm || 2} km
          cell and attributed to the zone it resolved into when it was created. <b>Unserved</b> counts
          bookings closed as <i>no_vendors</i>, cancelled or rejected before any vendor was attached, or
          still searching more than 6 hours after being raised. <b>Vendors needed</b> is each zone's
          shortfall against the platform's own observed load of {summary?.bookingsPerVendor ?? '—'} bookings
          per vendor over this period.
        </p>
      </div>
    </div>
  );
};

export default AdminHeatmap;
