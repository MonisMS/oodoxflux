"use client";
import { useEffect } from "react";
import { MapContainer, ScaleControl, CircleMarker, Tooltip, useMap } from "react-leaflet";
import { useTranslation } from "react-i18next";
import "leaflet/dist/leaflet.css";
import type { VillageRainSummary as Village } from "@/shared/schemas/rain";

const point = (v: Village): [number, number] => [v.latitude, v.longitude];

function Pan({ selected }: { selected: Village }) {
  const map = useMap();
  useEffect(() => {
    map.panInside(point(selected), { padding: [65, 65] });
  }, [map, selected]);
  return null;
}

export default function MapLayer({
  villages,
  selected,
  select,
}: {
  villages: Village[];
  selected: Village;
  select: (id: number) => void;
}) {
  const { i18n } = useTranslation();
  return (
    <>
      <MapContainer
        className="village-grid h-full w-full"
        zoomSnap={0.25}
        minZoom={3}
        maxZoom={16}
        bounds={villages.map(point)}
        boundsOptions={{ padding: [25, 25], maxZoom: 12 }}
        scrollWheelZoom={false}
      >
        <ScaleControl imperial={false} />
        <Pan selected={selected} />
        {villages.map((v) => (
          <CircleMarker
            key={v.villageId}
            center={point(v)}
            radius={v === selected ? 12 : 8}
            pathOptions={{
              color: "#fff",
              weight: 3,
              fillColor: v === selected ? "#163d32" : v.readyForSowing ? "#278256" : "#c77b1c",
              fillOpacity: 1,
            }}
            eventHandlers={{ click: () => select(v.villageId) }}
          >
            <Tooltip key={String(v === selected)} permanent={v === selected} direction="top" offset={[0, -12]}>
              <strong>{(i18n.language === "hi" && v.villageNameHi) || v.villageName}</strong> · {v.totalMm} mm
            </Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
      <span aria-hidden className="absolute top-3 right-4 z-[1000] font-bold text-brand-800">
        ↑ N
      </span>
    </>
  );
}
