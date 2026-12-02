import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { IncidentSummary } from '../types';

interface IncidentMapProps {
  incidents: IncidentSummary[];
  onSelectIncident?: (incidentId: number) => void;
  heightClass?: string;
}

const BATO_CENTER: [number, number] = [10.328, 124.792];

export function IncidentMap({
  incidents,
  onSelectIncident,
  heightClass = 'h-[420px]',
}: IncidentMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: BATO_CENTER,
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors | Municipality of Bato, Leyte',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const bounds: [number, number][] = [];

    incidents.forEach((inc) => {
      const lat = Number(inc.mapLatitude);
      const lng = Number(inc.mapLongitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      bounds.push([lat, lng]);
      const isResolved = inc.current_status === 'Resolved' || inc.current_status === 'Closed';
      const color = isResolved ? '#10B981' : inc.category_color || '#DC2626';

      const iconHtml = `
        <div style="
          width: 28px; height: 28px; border-radius: 9999px;
          background: ${color}; border: 3px solid #ffffff;
          box-shadow: 0 2px 8px rgba(0,0,0,0.35);
          display: flex; align-items: center; justify-content: center;
          color: #ffffff; font-size: 11px; font-weight: 800;
          opacity: ${isResolved ? '0.78' : '1'};
        ">
          ${inc.category_name.slice(0, 1).toUpperCase()}
        </div>
      `;

      const icon = L.divIcon({
        className: 'berms-custom-marker',
        html: iconHtml,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const marker = L.marker([lat, lng], { icon });
      const agencies =
        inc.assignments?.map((a) => `${a.agency_short_name} (${a.acceptance_status})`).join(', ') || 'Unassigned';

      const popupDiv = document.createElement('div');
      popupDiv.className = 'text-xs space-y-1 min-w-[210px]';
      popupDiv.innerHTML = `
        <div style="font-weight:800;color:#0F294A;font-size:13px;">${inc.reference_number}</div>
        <div><strong>Category:</strong> ${inc.category_name}</div>
        <div><strong>Barangay:</strong> ${inc.barangay_name}</div>
        <div><strong>Location:</strong> ${inc.location_details}</div>
        <div><strong>Status:</strong> ${inc.current_status}</div>
        <div><strong>Department:</strong> ${agencies}</div>
        <div style="color:#64748b;font-size:10px;">${inc.hasExactGps ? 'Exact GPS Pin' : 'Barangay Center Pin'}</div>
        <div style="display:flex;gap:6px;margin-top:6px;">
          <button type="button" data-open-incident="${inc.id}" style="background:#0F294A;color:#fff;border:none;border-radius:6px;padding:5px 9px;font-weight:600;cursor:pointer;">View Details</button>
          <a href="https://www.openstreetmap.org/directions?to=${lat}%2C${lng}" target="_blank" rel="noopener noreferrer" style="background:#DC2626;color:#fff;text-decoration:none;border-radius:6px;padding:5px 9px;font-weight:600;">Navigate</a>
        </div>
      `;

      popupDiv.querySelector('[data-open-incident]')?.addEventListener('click', () => {
        onSelectIncident?.(inc.id);
      });

      marker.bindPopup(popupDiv);
      marker.addTo(group);
    });

    if (bounds.length > 0) {
      if (bounds.length === 1) {
        map.setView(bounds[0], 15);
      } else {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
      }
    } else {
      map.setView(BATO_CENTER, 13);
    }
  }, [incidents, onSelectIncident]);

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <div ref={containerRef} className={`w-full ${heightClass} z-10`} />
      {incidents.length === 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
          <span className="rounded-full bg-white/95 px-3 py-1 text-xs font-medium text-slate-700 shadow">
            Centered on Bato, Leyte (10.328° N, 124.792° E) — No incident markers matching filter
          </span>
        </div>
      )}
    </div>
  );
}
