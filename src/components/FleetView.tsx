"use client";

import { useState } from "react";
import {
  Ambulance as AmbulanceIcon,
  Download,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import type { Ambulance, AmbulanceType } from "../../shared/types";

interface FleetViewProps {
  ambulances: Ambulance[];
  onAddAmbulance: (data: {
    id: string;
    type: AmbulanceType;
    areaName: string;
    lat: number;
    lng: number;
    contact: string;
  }) => void;
  onRemoveAmbulance: (id: string) => void;
}

export function FleetView({
  ambulances,
  onAddAmbulance,
  onRemoveAmbulance,
}: FleetViewProps) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [showAdd, setShowAdd] = useState(false);

  const [newId, setNewId] = useState("AMD-AMB-126");
  const [newType, setNewType] = useState<AmbulanceType>("ALS");
  const [newArea, setNewArea] = useState("Navrangpura, Ahmedabad");
  const [newLat, setNewLat] = useState("23.0365");
  const [newLng, setNewLng] = useState("72.5612");
  const [newContact, setNewContact] = useState("+91 98250 00226");

  const filtered = ambulances.filter((a) => {
    const matchType = typeFilter === "ALL" || a.type === typeFilter;
    const matchQuery =
      !search.trim() ||
      a.id.toLowerCase().includes(search.toLowerCase()) ||
      a.areaName.toLowerCase().includes(search.toLowerCase());
    return matchType && matchQuery;
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    onAddAmbulance({
      id: newId.trim(),
      type: newType,
      areaName: newArea.trim(),
      lat: Number(newLat) || 23.0338,
      lng: Number(newLng) || 72.567,
      contact: newContact.trim(),
    });
    setShowAdd(false);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
      <div className="max-w-6xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Ambulance Fleet ({ambulances.length} Units)
            </h1>
            <p className="text-xs text-slate-500">
              Ahmedabad ambulance dataset (MFR, ALS, BLS, PTV, NICU/Pediatric). Add,
              remove, or download as Excel.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/api/export/ambulances.xlsx"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Excel (.xlsx)</span>
            </a>

            <button
              onClick={() => setShowAdd(!showAdd)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Ambulance</span>
            </button>
          </div>
        </div>

        {showAdd && (
          <form
            onSubmit={handleCreate}
            className="bg-white rounded-xl border border-blue-200 p-4 grid sm:grid-cols-6 gap-3 text-xs shadow-sm"
          >
            <input
              value={newId}
              onChange={(e) => setNewId(e.target.value)}
              placeholder="Ambulance ID"
              className="rounded-lg border border-slate-300 px-2.5 py-2"
              required
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as AmbulanceType)}
              className="rounded-lg border border-slate-300 px-2.5 py-2"
            >
              <option value="ALS">ALS</option>
              <option value="BLS">BLS</option>
              <option value="MFR">MFR</option>
              <option value="PTV">PTV</option>
              <option value="NICU/Pediatric">NICU/Pediatric</option>
            </select>
            <input
              value={newArea}
              onChange={(e) => setNewArea(e.target.value)}
              placeholder="Location / Area"
              className="rounded-lg border border-slate-300 px-2.5 py-2 sm:col-span-2"
              required
            />
            <div className="flex gap-1.5">
              <input
                value={newLat}
                onChange={(e) => setNewLat(e.target.value)}
                placeholder="Lat"
                className="w-1/2 rounded-lg border border-slate-300 px-2 py-2"
              />
              <input
                value={newLng}
                onChange={(e) => setNewLng(e.target.value)}
                placeholder="Lng"
                className="w-1/2 rounded-lg border border-slate-300 px-2 py-2"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 text-white font-semibold px-3 py-2"
            >
              Save Unit
            </button>
          </form>
        )}

        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Ambulance ID or area..."
              className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
          >
            <option value="ALL">All Types</option>
            <option value="ALS">ALS</option>
            <option value="BLS">BLS</option>
            <option value="MFR">MFR</option>
            <option value="PTV">PTV</option>
            <option value="NICU/Pediatric">NICU/Pediatric</option>
          </select>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">Ambulance ID</th>
                <th className="py-3 px-4 font-semibold">Type</th>
                <th className="py-3 px-4 font-semibold">Availability</th>
                <th className="py-3 px-4 font-semibold">Location</th>
                <th className="py-3 px-4 font-semibold">Contact</th>
                <th className="py-3 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((amb) => (
                <tr key={amb.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-bold text-slate-900 flex items-center gap-2">
                    <AmbulanceIcon className="w-4 h-4 text-blue-600" />
                    {amb.id}
                  </td>
                  <td className="py-2.5 px-4 font-semibold text-slate-700">
                    {amb.type}
                  </td>
                  <td className="py-2.5 px-4">
                    <span
                      className={`px-2 py-0.5 rounded-full font-semibold ${
                        amb.status === "Available"
                          ? "bg-emerald-50 text-emerald-700"
                          : amb.status === "Pending"
                          ? "bg-amber-50 text-amber-700"
                          : amb.status === "En Route" || amb.status === "Transporting"
                          ? "bg-blue-50 text-blue-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {amb.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{amb.areaName}</td>
                  <td className="py-2.5 px-4 text-slate-500 font-mono">
                    {amb.contact}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      onClick={() => onRemoveAmbulance(amb.id)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-rose-600 hover:bg-rose-50"
                      title="Remove Ambulance"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
