import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { Ambulance, Crossing, RailwaySection, RouteCalculateResponse, TrainPrediction } from '../types';

interface HospitalPoint {
  name: string;
  lat: number;
  lng: number;
}

interface MeerutMapProps {
  crossings: Crossing[];
  sections: RailwaySection[];
  ambulances: Ambulance[];
  predictions?: TrainPrediction[];
  hospitals?: HospitalPoint[];
  activeAmbulanceId: string;
  ambulancePos: [number, number];
  destinationPos: [number, number];
  destinationName: string;
  routeResult: RouteCalculateResponse | null;
  alarmActive?: boolean;
  isDriving?: boolean;
  isLiveGps?: boolean;
  gpsAccuracyM?: number | null;
  /** Optional live crossing countdown badge override for demo/alerts */
  crossingAlertOverride?: {
    crossingId: string;
    state: 'open' | 'warning' | 'closed';
    countdownLabel?: string;
  } | null;
  onSelectHospital?: (hospital: HospitalPoint) => void;
  onMapClick?: (lat: number, lng: number) => void;
}

function getCrossingColor(c: Crossing): string {
  if (c.crossing_type !== 'level_crossing') return '#299CFF'; // info blue for overbridge/underpass
  const ver = c.status?.verified_status || 'Unverified';
  const pred = c.status?.predicted_status || 'Unknown';
  if (ver === 'Verified Closed' || pred === 'Expected Closure (Predicted)') return '#FF4057';
  if (pred === 'Train Approaching (Predicted)') return '#FFB020';
  if (pred === 'Stale Data' || pred === 'Unknown') return '#94A3B8';
  return '#00D6A0';
}

const MAP_STYLE_STORAGE_KEY = 'railclear_map_style';
type MapStyle = 'street' | 'satellite';

function loadSavedMapStyle(): MapStyle {
  try {
    const val = window.localStorage.getItem(MAP_STYLE_STORAGE_KEY);
    return val === 'satellite' ? 'satellite' : 'street';
  } catch {
    return 'street';
  }
}

export function MeerutMap({
  crossings,
  sections,
  ambulances,
  predictions = [],
  hospitals = [],
  activeAmbulanceId,
  ambulancePos,
  destinationPos,
  destinationName,
  routeResult,
  alarmActive = false,
  isDriving = false,
  isLiveGps = false,
  gpsAccuracyM = null,
  crossingAlertOverride = null,
  onSelectHospital,
  onMapClick,
}: MeerutMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const streetLayerRef = useRef<L.TileLayer | null>(null);
  const satelliteGroupRef = useRef<L.LayerGroup | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyle>(loadSavedMapStyle);
  const [followCamera, setFollowCamera] = useState(true);
  const prevDrivingRef = useRef(false);
  const lastFittedRouteRef = useRef<RouteCalculateResponse | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [28.965, 77.69],
      zoom: 12,
      zoomControl: true,
    });

    // Standard Street View (OpenStreetMap — free, no API key)
    const streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    });

    // Satellite Hybrid View (Esri World Imagery + transparent road/place labels — free, no API key)
    const satelliteImagery = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
        maxZoom: 19,
      }
    );
    const satelliteRoadsOverlay = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
        opacity: 0.9,
      }
    );
    const satelliteLabelsOverlay = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
        opacity: 0.95,
      }
    );
    const satelliteGroup = L.layerGroup([satelliteImagery, satelliteRoadsOverlay, satelliteLabelsOverlay]);

    // Apply initial saved map style
    if (loadSavedMapStyle() === 'satellite') {
      satelliteGroup.addTo(map);
    } else {
      streetLayer.addTo(map);
    }

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    streetLayerRef.current = streetLayer;
    satelliteGroupRef.current = satelliteGroup;
    layerGroupRef.current = group;

    const handleDragStart = () => setFollowCamera(false);
    map.on('dragstart', handleDragStart);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.off('dragstart', handleDragStart);
      map.remove();
      mapRef.current = null;
      streetLayerRef.current = null;
      satelliteGroupRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Switch between Street and Satellite (Hybrid) without affecting zoom, center, routes, or markers
  useEffect(() => {
    const map = mapRef.current;
    const streetLayer = streetLayerRef.current;
    const satelliteGroup = satelliteGroupRef.current;
    if (!map || !streetLayer || !satelliteGroup) return;

    if (mapStyle === 'satellite') {
      if (map.hasLayer(streetLayer)) map.removeLayer(streetLayer);
      if (!map.hasLayer(satelliteGroup)) satelliteGroup.addTo(map);
      // Keep overlay layers beneath vector routes & markers
      satelliteGroup.eachLayer((l) => {
        if ('bringToBack' in l && typeof (l as L.TileLayer).bringToBack === 'function') {
          (l as L.TileLayer).bringToBack();
        }
      });
    } else {
      if (map.hasLayer(satelliteGroup)) map.removeLayer(satelliteGroup);
      if (!map.hasLayer(streetLayer)) streetLayer.addTo(map);
      streetLayer.bringToBack();
    }

    try {
      window.localStorage.setItem(MAP_STYLE_STORAGE_KEY, mapStyle);
    } catch {
      // ignore storage errors
    }
  }, [mapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !onMapClick) return;
    const handler = (e: L.LeafletMouseEvent) => {
      onMapClick(Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5)));
    };
    map.on('click', handler);
    return () => {
      map.off('click', handler);
    };
  }, [onMapClick]);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    // 1. Railway Sections
    for (const sec of sections) {
      if (sec.track_geometry?.length) {
        L.polyline(sec.track_geometry, {
          color: '#64748b',
          weight: 3,
          dashArray: '6 6',
          opacity: 0.8,
        })
          .bindTooltip(`${sec.section_name} (${sec.start_station} - ${sec.end_station})`)
          .addTo(group);
      }
    }

    // 2. Primary & Recommended Routes (Google Maps-style casing + inner stroke + directional chevrons)
    if (routeResult) {
      const hasAlt = Boolean(routeResult.recommended_route);
      const primaryGeom = routeResult.primary_route.geometry;

      if (hasAlt) {
        // Delayed primary route shown as dashed red with subtle casing
        L.polyline(primaryGeom, {
          color: '#7f1d1d',
          weight: 7,
          opacity: 0.45,
          dashArray: '10 8',
        }).addTo(group);
        L.polyline(primaryGeom, {
          color: '#FF4057',
          weight: 4,
          dashArray: '10 8',
          opacity: 0.95,
        })
          .bindTooltip(
            `Delayed Primary Route: ${Math.round(routeResult.primary_route.duration_sec / 60)}m driving (+${Math.round(
              routeResult.primary_route.estimated_delay_sec / 60
            )}m crossing delay)`
          )
          .addTo(group);
      } else {
        // Active clear primary route: Command Centre blue (#299CFF)
        L.polyline(primaryGeom, {
          color: '#0C4A6E',
          weight: 12,
          opacity: 0.9,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);
        L.polyline(primaryGeom, {
          color: '#299CFF',
          weight: 7,
          opacity: 1,
          lineCap: 'round',
          lineJoin: 'round',
        })
          .bindTooltip(`Active Route: ${Math.round(routeResult.primary_route.duration_sec / 60)}m driving`)
          .addTo(group);
      }

      if (routeResult.recommended_route) {
        const recGeom = routeResult.recommended_route.geometry;
        L.polyline(recGeom, {
          color: '#064E3B',
          weight: 12,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);
        L.polyline(recGeom, {
          color: '#00D6A0',
          weight: 7,
          opacity: 1,
          lineCap: 'round',
          lineJoin: 'round',
        })
          .bindTooltip(
            `Recommended Alternative: ${Math.round(routeResult.recommended_route.effective_duration_sec / 60)}m total`
          )
          .addTo(group);
      }

      // Directional waypoints along the active route for clear turn-by-turn visibility when zoomed
      const activeGeom = (routeResult.recommended_route || routeResult.primary_route).geometry;
      const step = Math.max(1, Math.floor(activeGeom.length / 10));
      for (let i = step; i < activeGeom.length - 1; i += step) {
        const [lat1, lng1] = activeGeom[i];
        const [lat2, lng2] = activeGeom[Math.min(i + 1, activeGeom.length - 1)];
        const angle = (Math.atan2(lng2 - lng1, lat2 - lat1) * 180) / Math.PI;
        const arrowIcon = L.divIcon({
          className: 'railclear-route-arrow',
          html: `<div style="transform:rotate(${angle}deg);color:#ffffff;font-size:11px;font-weight:900;text-shadow:0 1px 3px rgba(0,0,0,0.8);line-height:1">▲</div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        });
        L.marker([lat1, lng1], { icon: arrowIcon, interactive: false }).addTo(group);
      }
    }

    // 3. Crossings with clear Railway Gate status badges & countdown timers
    for (const c of crossings) {
      const isOverride = crossingAlertOverride && crossingAlertOverride.crossingId === c.crossing_id;
      const isLevel = c.crossing_type === 'level_crossing';
      const pred = c.status?.predicted_status ?? 'Unknown';
      const ver = c.status?.verified_status ?? 'Unverified';

      let color = getCrossingColor(c);
      let badgeText = isLevel ? 'OPEN' : 'OVERPASS';
      let badgeBg = isLevel ? '#065f46' : '#0c4a6e';
      let badgeBorder = isLevel ? '#10b981' : '#38bdf8';

      if (isOverride) {
        if (crossingAlertOverride.state === 'closed') {
          color = '#FF4057';
          badgeText = 'CLOSED';
          badgeBg = '#2A0E16';
          badgeBorder = '#FF4057';
        } else if (crossingAlertOverride.state === 'warning') {
          color = '#FFB020';
          badgeText = crossingAlertOverride.countdownLabel
            ? `CLOSING ${crossingAlertOverride.countdownLabel}`
            : 'CLOSING SOON';
          badgeBg = '#261C0A';
          badgeBorder = '#FFB020';
        } else {
          color = '#00D6A0';
          badgeText = 'OPEN';
          badgeBg = '#06261E';
          badgeBorder = '#00D6A0';
        }
      } else if (isLevel) {
        if (ver === 'Verified Closed' || pred === 'Expected Closure (Predicted)') {
          badgeText = 'CLOSED';
          badgeBg = '#2A0E16';
          badgeBorder = '#FF4057';
        } else if (pred === 'Train Approaching (Predicted)') {
          badgeText = 'CLOSING SOON';
          badgeBg = '#261C0A';
          badgeBorder = '#FFB020';
        } else if (pred === 'Stale Data' || pred === 'Unknown') {
          badgeText = 'UNKNOWN';
          badgeBg = '#101A2C';
          badgeBorder = '#94A3B8';
        } else {
          badgeBg = '#06261E';
          badgeBorder = '#00D6A0';
        }
      }

      const marker = L.circleMarker([c.latitude, c.longitude], {
        radius: isOverride && crossingAlertOverride.state !== 'open' ? 11 : isLevel ? 9 : 7,
        color: '#070B16',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      });

      const nearestPred = predictions.find((p) => p.crossing_id === c.crossing_id);
      const nearestTrainHtml = nearestPred
        ? `${nearestPred.train_number} ${nearestPred.train_name}`
        : 'No approaching train';
      const closureHtml = nearestPred
        ? `${new Date(nearestPred.estimated_arrival).toLocaleTimeString()} – ${new Date(
            nearestPred.estimated_clearance
          ).toLocaleTimeString()}`
        : 'No closure predicted';
      const confHtml = nearestPred ? `${Math.round(nearestPred.confidence * 100)}%` : 'N/A';
      const lastUpdatedHtml = c.status?.timestamp
        ? new Date(c.status.timestamp).toLocaleTimeString()
        : 'N/A';

      marker.bindPopup(
        `<div style="min-width:250px;color:#F8FAFC;font-family:Inter,system-ui,sans-serif">
          <div style="display:flex;justify-content:space-between;align-items:start;gap:8px;margin-bottom:6px">
            <div>
              <div style="font-weight:700;font-size:13px;line-height:1.25">${c.name}</div>
              <div style="font-size:11px;color:#94A3B8;margin-top:2px">${c.crossing_id} • ${
                isLevel ? 'Level Crossing' : c.crossing_type.toUpperCase()
              }</div>
            </div>
            <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:4px;background:${badgeBg};border:1px solid ${badgeBorder};color:${badgeBorder};white-space:nowrap">${badgeText}</span>
          </div>
          <div style="border-top:1px solid #1E293B;padding-top:6px;display:grid;gap:4px;font-size:11px">
            <div style="display:flex;justify-content:space-between;gap:8px"><span style="color:#94A3B8">Predicted</span><span style="font-weight:600">${pred}</span></div>
            <div style="display:flex;justify-content:space-between;gap:8px"><span style="color:#94A3B8">Verified</span><span style="font-weight:600">${ver}</span></div>
            <div style="display:flex;justify-content:space-between;gap:8px"><span style="color:#94A3B8">Nearest Train</span><span style="font-weight:600;color:#299CFF;text-align:right">${nearestTrainHtml}</span></div>
            <div style="display:flex;justify-content:space-between;gap:8px"><span style="color:#94A3B8">Est. Closure</span><span style="font-weight:600">${closureHtml}</span></div>
            <div style="display:flex;justify-content:space-between;gap:8px"><span style="color:#94A3B8">Confidence</span><span style="font-weight:600;color:#00D6A0">${confHtml}</span></div>
            <div style="display:flex;justify-content:space-between;gap:8px"><span style="color:#94A3B8">Last Updated</span><span>${lastUpdatedHtml}</span></div>
            <div style="margin-top:4px;padding:5px 7px;border-radius:6px;background:#101A2C;border:1px solid #1E293B;color:#94A3B8;font-size:10px">
              <strong style="color:#F8FAFC">Alt. Route:</strong> Bypass via Delhi Road Flyover (ROB-MRT-01)
            </div>
          </div>
        </div>`
      );
      marker.addTo(group);

      // Compact floating gate status pill next to level crossings
      if (isLevel) {
        const badgeIcon = L.divIcon({
          className: 'railclear-gate-badge',
          html: `<div style="display:inline-flex;align-items:center;gap:4px;background:${badgeBg};color:#f4f4f5;border:1px solid ${badgeBorder};font-size:9px;font-weight:700;letter-spacing:0.03em;padding:1.5px 5px;border-radius:4px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.6)">
            <span style="width:5px;height:5px;border-radius:9999px;background:${badgeBorder};display:inline-block"></span>
            ${badgeText}
          </div>`,
          iconSize: [0, 0],
          iconAnchor: [-10, 8],
        });
        L.marker([c.latitude, c.longitude], { icon: badgeIcon, interactive: false }).addTo(group);
      }
    }

    // 4. Multi-Ambulance Fleet & Destination Markers
    for (const amb of ambulances) {
      if (amb.ambulance_id === activeAmbulanceId) continue;
      const peerIcon = L.divIcon({
        className: 'railclear-peer-amb-icon',
        html: `<div style="background:#334155;color:#e2e8f0;font-weight:600;font-size:10px;padding:2px 6px;border-radius:9999px;border:1.5px solid #94a3b8;white-space:nowrap">${amb.callsign}</div>`,
        iconSize: [86, 20],
        iconAnchor: [43, 10],
      });
      L.marker([amb.current_lat, amb.current_lng], { icon: peerIcon })
        .bindTooltip(`${amb.callsign} (${amb.driver_name || 'Driver'}) → ${amb.destination_name || 'Standby'}`)
        .addTo(group);
    }

    const ambulanceSvg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24" width="32" height="22">
        <rect x="1" y="5" width="22" height="14" rx="2.5" fill="#ffffff" stroke="#dc2626" stroke-width="1.8"/>
        <path d="M23 9h6.5l3.5 4.2V19h-10V9z" fill="#fee2e2" stroke="#dc2626" stroke-width="1.8" stroke-linejoin="round"/>
        <rect x="25" y="10.5" width="4.5" height="3" rx="0.5" fill="#38bdf8"/>
        <rect x="9" y="8" width="6" height="8" rx="0.6" fill="#dc2626"/>
        <rect x="7" y="10" width="10" height="4" rx="0.6" fill="#dc2626"/>
        <rect x="10" y="2" width="4" height="3" rx="1" fill="${alarmActive ? '#ef4444' : '#3b82f6'}"/>
        <circle cx="8" cy="19.5" r="3" fill="#0f172a" stroke="#ffffff" stroke-width="1.2"/>
        <circle cx="27" cy="19.5" r="3" fill="#0f172a" stroke="#ffffff" stroke-width="1.2"/>
      </svg>
    `;

    // Place an ambulance route badge along the active route midpoint
    if (routeResult) {
      const activeGeom = (routeResult.recommended_route || routeResult.primary_route).geometry;
      if (activeGeom.length >= 2) {
        const midPt = activeGeom[Math.floor(activeGeom.length / 2)];
        const routeBadgeIcon = L.divIcon({
          className: 'railclear-route-amb-logo',
          html: `<div style="display:flex;align-items:center;gap:4px;background:${
            alarmActive ? 'rgba(220,38,38,0.95)' : 'rgba(15,23,42,0.92)'
          };padding:3px 7px;border-radius:9999px;border:2px solid ${
            alarmActive ? '#fca5a5' : '#10b981'
          };box-shadow:0 2px 8px rgba(0,0,0,0.5)">${ambulanceSvg}</div>`,
          iconSize: [48, 30],
          iconAnchor: [24, 15],
        });
        L.marker(midPt, { icon: routeBadgeIcon })
          .bindTooltip('Active Emergency Route — Ambulance Corridor')
          .addTo(group);
      }
    }

    // Pulsing Google Maps-style blue live-location dot when real GPS tracking is active
    if (isLiveGps) {
      if (gpsAccuracyM && gpsAccuracyM > 0 && gpsAccuracyM < 2000) {
        L.circle(ambulancePos, {
          radius: gpsAccuracyM,
          color: '#3b82f6',
          weight: 1,
          fillColor: '#60a5fa',
          fillOpacity: 0.16,
          interactive: false,
        }).addTo(group);
      }

      const liveDotIcon = L.divIcon({
        className: 'railclear-live-gps-dot',
        html: `<div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center">
          <span class="railclear-live-dot-pulse" style="position:absolute;width:22px;height:22px;border-radius:9999px;background:rgba(59,130,246,0.55)"></span>
          <span style="position:relative;width:14px;height:14px;border-radius:9999px;background:#2563eb;border:2.5px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.4)"></span>
        </div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker(ambulancePos, { icon: liveDotIcon, interactive: false, zIndexOffset: 500 }).addTo(group);
    }

    const activeAmb = ambulances.find((a) => a.ambulance_id === activeAmbulanceId);
    const ambIcon = L.divIcon({
      className: 'railclear-amb-icon',
      html: `<div style="display:flex;align-items:center;gap:5px;background:${
        alarmActive ? '#b91c1c' : '#dc2626'
      };color:#fff;font-weight:700;font-size:11px;padding:3px 8px 3px 5px;border-radius:9999px;border:2px solid #fff;box-shadow:0 0 ${
        alarmActive ? '16px rgba(239,68,68,0.95)' : '8px rgba(0,0,0,0.45)'
      };white-space:nowrap">${ambulanceSvg}<span>${activeAmb?.callsign || 'AMB 108'}</span></div>`,
      iconSize: [132, 30],
      iconAnchor: [66, 15],
    });
    L.marker(ambulancePos, { icon: ambIcon })
      .bindTooltip(`${activeAmb?.callsign || activeAmbulanceId}${alarmActive ? ' — EMERGENCY ALARM ACTIVE' : ' (Active Unit)'}`)
      .addTo(group);

    // 5. All Meerut Hospitals on the Map (clickable to route immediately)
    const distKm = (lat1: number, lng1: number, lat2: number, lng2: number) => {
      const r = 6371;
      const dLat = ((lat2 - lat1) * Math.PI) / 180;
      const dLng = ((lng2 - lng1) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
      return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    for (const h of hospitals) {
      const isSelected =
        Math.abs(h.lat - destinationPos[0]) < 0.0005 && Math.abs(h.lng - destinationPos[1]) < 0.0005;
      if (isSelected) continue; // drawn as primary destination marker below

      const km = distKm(ambulancePos[0], ambulancePos[1], h.lat, h.lng).toFixed(1);
      const hospIcon = L.divIcon({
        className: 'railclear-hospital-icon',
        html: `<div style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;background:#0B1220;border:2px solid #299CFF;color:#299CFF;font-weight:800;font-size:12px;box-shadow:0 2px 6px rgba(0,0,0,0.45)">H</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      const m = L.marker([h.lat, h.lng], { icon: hospIcon })
        .bindTooltip(`${h.name} (${km} km) — Click to route`)
        .addTo(group);
      if (onSelectHospital) {
        m.on('click', () => onSelectHospital(h));
      }
    }

    const destKm = distKm(ambulancePos[0], ambulancePos[1], destinationPos[0], destinationPos[1]).toFixed(1);
    const destIcon = L.divIcon({
      className: 'railclear-dest-icon',
      html: `<div style="display:flex;align-items:center;gap:4px;background:#299CFF;color:#fff;font-weight:700;font-size:10px;padding:3px 7px;border-radius:9999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.45);white-space:nowrap"><span>H</span><span>${destKm} km</span></div>`,
      iconSize: [68, 24],
      iconAnchor: [34, 12],
    });
    L.marker(destinationPos, { icon: destIcon }).bindTooltip(`${destinationName} (${destKm} km)`).addTo(group);
  }, [crossings, sections, ambulances, predictions, hospitals, activeAmbulanceId, ambulancePos, destinationPos, destinationName, routeResult, alarmActive, isLiveGps, gpsAccuracyM, crossingAlertOverride, onSelectHospital]);

  // Smooth Google Maps-style navigation auto-zoom & follow camera when driving
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (isDriving && !prevDrivingRef.current) {
      setFollowCamera(true);
      map.flyTo(ambulancePos, Math.max(map.getZoom(), 15), { animate: true, duration: 0.7 });
    } else if (isDriving && followCamera) {
      map.panTo(ambulancePos, { animate: true, duration: 0.4, noMoveStart: true });
    } else if (!isDriving && routeResult && lastFittedRouteRef.current !== routeResult) {
      const activeGeom = (routeResult.recommended_route || routeResult.primary_route).geometry;
      if (activeGeom.length >= 2) {
        map.fitBounds(L.latLngBounds(activeGeom), { padding: [45, 45], maxZoom: 14 });
        lastFittedRouteRef.current = routeResult;
      }
    }
    prevDrivingRef.current = isDriving;
  }, [isDriving, followCamera, ambulancePos, routeResult]);

  const handleRecenter = () => {
    setFollowCamera(true);
    mapRef.current?.flyTo(ambulancePos, isDriving ? 16 : 14, { animate: true, duration: 0.6 });
  };

  const handleResetView = () => {
    setFollowCamera(false);
    mapRef.current?.flyTo([28.965, 77.69], 12, { animate: true, duration: 0.7 });
  };

  const handleToggleMapStyle = () => {
    setMapStyle((prev) => (prev === 'street' ? 'satellite' : 'street'));
  };

  return (
    <div className="relative w-full h-full rounded-xl overflow-hidden border border-[#1E293B] bg-[#0B1220]">
      <div ref={containerRef} className="w-full h-full" />

      {/* Top-Right Map Controls: Navigation Zoom Badge, Re-center GPS, Reset View */}
      <div className="absolute top-2.5 right-2.5 z-[450] flex flex-wrap justify-end items-center gap-1.5 max-w-[75%]">
        {isDriving && (
          <span className="px-2 py-1 rounded-full bg-[#0B1220]/90 border border-[#00D6A0]/50 text-[#00D6A0] text-[10px] sm:text-xs font-semibold">
            Zoom 16x
          </span>
        )}
        {isDriving && !followCamera && (
          <button
            onClick={handleRecenter}
            className="px-2.5 py-1 rounded-full bg-[#299CFF] hover:bg-[#1D84E8] text-white text-[10px] sm:text-xs font-semibold cursor-pointer"
          >
            Re-center
          </button>
        )}
        <button
          onClick={handleResetView}
          title="Reset view to Meerut corridor"
          className="px-2 py-1 rounded-lg bg-[#101A2C]/95 hover:bg-[#1E293B] border border-[#1E293B] text-[#F8FAFC] text-[10px] sm:text-xs font-medium cursor-pointer shadow-md"
        >
          Reset View
        </button>
      </div>

      {/* Google Maps-style Satellite / Map Toggle Thumbnail (bottom-right above attribution) */}
      <button
        type="button"
        onClick={handleToggleMapStyle}
        title={mapStyle === 'street' ? 'Switch to Satellite Hybrid View' : 'Switch to Street Map View'}
        aria-label={mapStyle === 'street' ? 'Switch to Satellite view' : 'Switch to Street map view'}
        className="group absolute bottom-6 right-2.5 sm:bottom-7 sm:right-3 z-[450] w-[56px] h-[56px] sm:w-[72px] sm:h-[72px] rounded-xl overflow-hidden border-2 border-white shadow-[0_4px_16px_rgba(0,0,0,0.45)] hover:scale-105 transition-transform duration-150 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        {mapStyle === 'street' ? (
          /* Preview showing Satellite terrain */
          <div className="relative w-full h-full bg-[#1f3328]">
            <div
              className="absolute inset-0"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 28% 35%, #3a5a40 0%, transparent 45%), radial-gradient(circle at 75% 70%, #2d4739 0%, transparent 50%), linear-gradient(135deg, #1b2e26 0%, #263d31 55%, #16241d 100%)',
              }}
            />
            <svg className="absolute inset-0 w-full h-full opacity-70" viewBox="0 0 72 72">
              <path d="M 0 46 Q 28 34 72 18" stroke="#e2e8f0" strokeWidth="1.5" fill="none" />
              <path d="M 18 0 L 42 72" stroke="#cbd5e1" strokeWidth="1" fill="none" opacity="0.6" />
            </svg>
            <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent pt-3 pb-1 text-center">
              <span className="text-[11px] font-semibold text-white tracking-wide drop-shadow">Satellite</span>
            </div>
          </div>
        ) : (
          /* Preview showing Street Map grid */
          <div className="relative w-full h-full bg-[#eef2f6]">
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 72 72">
              <rect width="72" height="72" fill="#e8eef3" />
              <rect x="6" y="8" width="22" height="18" rx="2" fill="#d3e6d0" />
              <rect x="44" y="42" width="22" height="20" rx="2" fill="#d3e6d0" />
              <path d="M 0 38 L 72 22" stroke="#f59e0b" strokeWidth="3.5" fill="none" />
              <path d="M 32 0 L 40 72" stroke="#ffffff" strokeWidth="3" fill="none" />
              <path d="M 0 56 L 72 50" stroke="#ffffff" strokeWidth="2.5" fill="none" />
            </svg>
            <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-slate-900/80 via-slate-900/40 to-transparent pt-3 pb-1 text-center">
              <span className="text-[11px] font-semibold text-white tracking-wide drop-shadow">Map</span>
            </div>
          </div>
        )}
      </button>
    </div>
  );
}
