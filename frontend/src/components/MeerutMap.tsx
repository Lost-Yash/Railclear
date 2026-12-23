import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { Ambulance, Crossing, RailwaySection, RouteCalculateResponse } from '../types';

interface MeerutMapProps {
  crossings: Crossing[];
  sections: RailwaySection[];
  ambulances: Ambulance[];
  activeAmbulanceId: string;
  ambulancePos: [number, number];
  destinationPos: [number, number];
  destinationName: string;
  routeResult: RouteCalculateResponse | null;
  alarmActive?: boolean;
  isDriving?: boolean;
  onMapClick?: (lat: number, lng: number) => void;
}

function getCrossingColor(c: Crossing): string {
  if (c.crossing_type !== 'level_crossing') return '#38bdf8'; // sky blue for overbridge/underpass
  const ver = c.status?.verified_status || 'Unverified';
  const pred = c.status?.predicted_status || 'Unknown';
  if (ver === 'Verified Closed' || pred === 'Expected Closure (Predicted)') return '#ef4444';
  if (pred === 'Train Approaching (Predicted)') return '#f59e0b';
  if (pred === 'Stale Data' || pred === 'Unknown') return '#a855f7';
  return '#10b981';
}

export function MeerutMap({
  crossings,
  sections,
  ambulances,
  activeAmbulanceId,
  ambulancePos,
  destinationPos,
  destinationName,
  routeResult,
  alarmActive = false,
  isDriving = false,
  onMapClick,
}: MeerutMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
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

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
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
      layerGroupRef.current = null;
    };
  }, []);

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
          color: '#ef4444',
          weight: 4,
          dashArray: '10 8',
          opacity: 0.9,
        })
          .bindTooltip(
            `Delayed Primary Route: ${Math.round(routeResult.primary_route.duration_sec / 60)}m driving (+${Math.round(
              routeResult.primary_route.estimated_delay_sec / 60
            )}m crossing delay)`
          )
          .addTo(group);
      } else {
        // Active clear primary route: Google Maps blue (#4285F4) with dark blue casing (#1d4ed8)
        L.polyline(primaryGeom, {
          color: '#1e3a8a',
          weight: 12,
          opacity: 0.9,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);
        L.polyline(primaryGeom, {
          color: '#4285f4',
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
          color: '#064e3b',
          weight: 12,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);
        L.polyline(recGeom, {
          color: '#10b981',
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

    // 3. Crossings
    for (const c of crossings) {
      const color = getCrossingColor(c);
      const isLevel = c.crossing_type === 'level_crossing';
      const marker = L.circleMarker([c.latitude, c.longitude], {
        radius: isLevel ? 9 : 7,
        color: '#0f172a',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      });

      const pred = c.status?.predicted_status ?? 'Unknown';
      const ver = c.status?.verified_status ?? 'Unverified';
      marker.bindPopup(
        `<div style="min-width:210px;color:#0f172a">
          <div style="font-weight:700;font-size:13px;margin-bottom:4px">${c.name}</div>
          <div style="font-size:11px;color:#475569;margin-bottom:6px">${c.crossing_id} • ${
            isLevel ? 'Level Crossing' : c.crossing_type.toUpperCase()
          }</div>
          <div style="font-size:12px"><strong>Predicted:</strong> ${pred}</div>
          <div style="font-size:12px"><strong>Verified:</strong> ${ver}</div>
          <div style="font-size:11px;color:#64748b;margin-top:4px">Stations: ${c.adjacent_stations || 'N/A'}</div>
        </div>`
      );
      marker.addTo(group);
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

    const destIcon = L.divIcon({
      className: 'railclear-dest-icon',
      html: `<div style="background:#0284c7;color:#fff;font-weight:700;font-size:11px;padding:3px 7px;border-radius:9999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.45);white-space:nowrap">HOSPITAL</div>`,
      iconSize: [74, 24],
      iconAnchor: [37, 12],
    });
    L.marker(destinationPos, { icon: destIcon }).bindTooltip(destinationName).addTo(group);
  }, [crossings, sections, ambulances, activeAmbulanceId, ambulancePos, destinationPos, destinationName, routeResult, alarmActive]);

  // Google Maps-style navigation auto-zoom & follow camera when driving
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (isDriving && !prevDrivingRef.current) {
      setFollowCamera(true);
      map.flyTo(ambulancePos, 16, { animate: true, duration: 0.9 });
    } else if (isDriving && followCamera) {
      map.panTo(ambulancePos, { animate: true, duration: 0.5 });
      if (map.getZoom() < 16) {
        map.setZoom(16, { animate: true });
      }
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

  return (
    <div className="relative w-full h-full rounded-xl overflow-hidden border border-slate-800">
      <div ref={containerRef} className="w-full h-full" />
      {isDriving && (
        <div className="absolute top-3 right-3 z-[1000] flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-slate-900/90 border border-emerald-500/50 text-emerald-300 text-xs font-semibold shadow-lg">
            Navigation Zoom (16x)
          </span>
          {!followCamera && (
            <button
              onClick={handleRecenter}
              className="px-3 py-1 rounded-full bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold shadow-lg"
            >
              Re-center GPS
            </button>
          )}
        </div>
      )}
    </div>
  );
}
