"use client";

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const DUMAGUETE: [number, number] = [9.3103, 123.3081];
const DEFAULT_ZOOM = 13;
const markerIcon = L.icon({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  shadowSize: [41, 41],
});

interface MapProps {
  onLocationSelect: (lat: number, lng: number, address: string) => void;
  selectedLat: number | null;
  selectedLng: number | null;
}

export default function LocationPickerMap({ onLocationSelect, selectedLat, selectedLng }: MapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const lookupRef = useRef<AbortController | null>(null);
  const onSelectRef = useRef(onLocationSelect);

  useEffect(() => {
    onSelectRef.current = onLocationSelect;
  }, [onLocationSelect]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = L.map(container, { trackResize: false }).setView(DUMAGUETE, DEFAULT_ZOOM);
    mapRef.current = map;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    const observer = new ResizeObserver(() => {
      if (container.clientWidth && container.clientHeight) {
        map.invalidateSize({ pan: false, debounceMoveend: true });
      }
    });
    observer.observe(container);

    async function selectLocation({ latlng }: L.LeafletMouseEvent) {
      lookupRef.current?.abort();
      const lookup = new AbortController();
      lookupRef.current = lookup;

      const { lat, lng } = latlng;
      if (markerRef.current) {
        markerRef.current.setLatLng(latlng);
      } else {
        markerRef.current = L.marker(latlng, { icon: markerIcon }).addTo(map);
      }

      let address = 'Selected location';
      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
          { signal: lookup.signal },
        );
        if (response.ok) {
          const data = await response.json();
          address = data.display_name || address;
        }
      } catch (error) {
        if (!lookup.signal.aborted) console.error('Error getting address:', error);
      }

      if (!lookup.signal.aborted) {
        lookupRef.current = null;
        onSelectRef.current(lat, lng, address);
      }
    }

    map.on('click', selectLocation);
    return () => {
      lookupRef.current?.abort();
      lookupRef.current = null;
      observer.disconnect();
      map.off('click', selectLocation);
      map.remove();
      markerRef.current = null;
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const marker = markerRef.current;
    if (selectedLat === null || selectedLng === null) {
      lookupRef.current?.abort();
      lookupRef.current = null;
      marker?.remove();
      markerRef.current = null;
      map.setView(DUMAGUETE, DEFAULT_ZOOM, { animate: false });
      return;
    }

    const location = L.latLng(selectedLat, selectedLng);
    if (marker?.getLatLng().equals(location)) return;

    if (marker) {
      marker.setLatLng(location);
    } else {
      markerRef.current = L.marker(location, { icon: markerIcon }).addTo(map);
    }
    map.setView(location, 15, { animate: false });
  }, [selectedLat, selectedLng]);

  function resetToDumaguete() {
    lookupRef.current?.abort();
    lookupRef.current = null;
    const map = mapRef.current;
    if (!map) return;

    map.setView(DUMAGUETE, DEFAULT_ZOOM, { animate: false });
    if (markerRef.current) {
      markerRef.current.setLatLng(DUMAGUETE);
    } else {
      markerRef.current = L.marker(DUMAGUETE, { icon: markerIcon }).addTo(map);
    }
    onLocationSelect(...DUMAGUETE, 'Dumaguete City Center');
  }

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      <button
        type="button"
        onClick={resetToDumaguete}
        className="absolute top-4 right-4 z-[1000] rounded-lg bg-blue-600 px-3 py-2 text-white shadow-lg transition-colors hover:bg-blue-700"
      >
        Reset to Dumaguete
      </button>
    </div>
  );
}
