"use client";
import { useEffect } from "react";
import { MapContainer, ScaleControl, CircleMarker, Polygon, TileLayer, Tooltip, useMap } from "react-leaflet";
import { useTranslation } from "react-i18next";
import "leaflet/dist/leaflet.css";
import { DISTRICTS } from "@/shared/districts";
import type { VillageRainSummary as Village } from "@/shared/schemas/rain";

/** The same colours as the key above the map. */
export const MARKER = { ready: "#17603f", waiting: "#d3a04c" };
const point = (v: Village): [number, number] => [v.latitude, v.longitude];

function Pan({ selected }: { selected: Village }) {
  const map = useMap();
  useEffect(() => {
    map.panInside(point(selected), { padding: [100, 65] });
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
        className="village-grid h-full w-full [&_.leaflet-bar]:border-line-strong! [&_.leaflet-bar_a]:text-ink! [&_.leaflet-control-attribution]:text-muted! [&_.leaflet-control-attribution_a]:text-muted! [&_.leaflet-control-scale-line]:border-muted! [&_.leaflet-control-scale-line]:text-muted!"
        minZoom={7}
        maxZoom={16}
        bounds={villages.map(point)}
        boundsOptions={{ padding: [25, 25], maxZoom: 12 }}
        scrollWheelZoom={false}
      >
        {/* The real map. Without internet the plain grid shows behind the markers, and everything else still works. */}
        <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
        {DISTRICTS.map(({ name, outline }) => (
          <Polygon key={name} positions={outline} interactive={false} pathOptions={{ color: MARKER.ready, weight: 2, opacity: 0.7, dashArray: "6 5", fillOpacity: 0.05 }} />
        ))}
        <ScaleControl imperial={false} />
        <Pan selected={selected} />
        {villages.map((v) => (
          <CircleMarker
            key={v.villageId}
            center={point(v)}
            radius={v === selected ? 10 : 7}
            pathOptions={{
              color: v === selected ? "#1a201c" : "#fff",
              weight: v === selected ? 2.5 : 2,
              fillColor: MARKER[v.readyForSowing ? "ready" : "waiting"],
              fillOpacity: 1,
            }}
            eventHandlers={{ click: () => select(v.villageId) }}
          >
            <Tooltip key={String(v === selected)} permanent={v === selected} direction="top" offset={[0, -12]}>
              <span className="font-semibold">{(i18n.language === "hi" && v.villageNameHi) || v.villageName}</span> · {v.totalMm} mm
            </Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
      <span aria-hidden className="absolute top-3 right-4 z-[1000] text-sm font-medium text-muted">
        ↑ N
      </span>
    </>
  );
}
