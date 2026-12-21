"use client";

import { useState } from "react";
import { Marker, useMapEvents } from "react-leaflet";
import L from "leaflet";

// Fix default marker icons for Leaflet (client-only chunk)
delete (L.Icon.Default.prototype as unknown as { _getIconUrl?: unknown })
  ._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl:
    "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
});

export function LocationMarker({
  onLocationSelect,
}: {
  onLocationSelect: (lat: number, lng: number, address: string) => void;
}) {
  const [position, setPosition] = useState<[number, number] | null>(null);

  useMapEvents({
    click(e) {
      const { lat, lng } = e.latlng;
      setPosition([lat, lng]);
      const address = `Lat: ${lat.toFixed(6)}, Lng: ${lng.toFixed(6)}`;
      onLocationSelect(lat, lng, address);
    },
  });

  return position === null ? null : <Marker position={position} />;
}
