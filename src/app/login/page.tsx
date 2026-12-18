"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Ambulance as AmbulanceIcon,
  Building2,
  Headphones,
  HeartPulse,
  Lock,
  User,
} from "lucide-react";
import type { UserRole } from "@shared/types";

const ROLE_META: Record<
  UserRole,
  {
    title: string;
    subtitle: string;
    icon: typeof Headphones;
    defaultUser: string;
    defaultPass: string;
    route: string;
  }
> = {
  call_center: {
    title: "Central Call Center",
    subtitle: "Live Mic Triage, Map, Fleet, Hospitals & Dispatch",
    icon: Headphones,
    defaultUser: "callcenter",
    defaultPass: "saarthi123",
    route: "/call-center",
  },
  hospital: {
    title: "Hospital Portal",
    subtitle: "Incoming Patient Requests, Accept/Decline & Live GPS ETA",
    icon: Building2,
    defaultUser: "AMD-HOSP-001",
    defaultPass: "hospital123",
    route: "/hospital",
  },
  ambulance: {
    title: "Ambulance Crew App",
    subtitle: "Mobile Dispatch Alerts, GPS Navigation & Traffic Popups",
    icon: AmbulanceIcon,
    defaultUser: "AMD-AMB-001",
    defaultPass: "ambulance123",
    route: "/ambulance",
  },
};

export default function LoginPage() {
  const router = useRouter();
  const [role, setRole] = useState<UserRole>("call_center");
  const [username, setUsername] = useState("callcenter");
  const [password, setPassword] = useState("saarthi123");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [hospitalOptions, setHospitalOptions] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [ambulanceOptions, setAmbulanceOptions] = useState<
    Array<{ id: string; type: string; areaName: string }>
  >([]);

  useEffect(() => {
    fetch("/api/snapshot")
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.hospitals)) setHospitalOptions(data.hospitals);
        if (Array.isArray(data.ambulances)) setAmbulanceOptions(data.ambulances);
      })
      .catch(() => {});
  }, []);

  const handleRoleSwitch = (nextRole: UserRole) => {
    setRole(nextRole);
    setUsername(ROLE_META[nextRole].defaultUser);
    setPassword(ROLE_META[nextRole].defaultPass);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          username,
          password,
          entityId: role !== "call_center" ? username : undefined,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Login failed");
        setLoading(false);
        return;
      }
      router.push(ROLE_META[role].route);
    } catch {
      setError("Unable to reach server");
      setLoading(false);
    }
  };

  const meta = ROLE_META[role];

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
            <HeartPulse className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Project Saarthi Login
            </h1>
            <p className="text-xs text-slate-500">
              Select your authority role to open your dedicated portal
            </p>
          </div>
        </div>

        {/* Role Selector */}
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(ROLE_META) as UserRole[]).map((r) => {
            const Icon = ROLE_META[r].icon;
            const active = role === r;
            return (
              <button
                key={r}
                type="button"
                onClick={() => handleRoleSwitch(r)}
                className={`p-2.5 rounded-xl border text-center transition-all flex flex-col items-center gap-1.5 ${
                  active
                    ? "border-blue-600 bg-blue-50 text-blue-700 shadow-sm"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[11px] font-semibold leading-tight">
                  {r === "call_center"
                    ? "Call Center"
                    : r === "hospital"
                    ? "Hospital"
                    : "Ambulance"}
                </span>
              </button>
            );
          })}
        </div>

        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600">
          <div className="font-semibold text-slate-800">{meta.title}</div>
          <div className="text-[11px]">{meta.subtitle}</div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {role === "call_center"
                ? "Operator Username"
                : role === "hospital"
                ? "Hospital ID / Account"
                : "Ambulance Unit ID"}
            </label>

            {role === "hospital" && hospitalOptions.length > 0 ? (
              <select
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-800 bg-white"
              >
                {hospitalOptions.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.id} — {h.name}
                  </option>
                ))}
              </select>
            ) : role === "ambulance" && ambulanceOptions.length > 0 ? (
              <select
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-800 bg-white"
              >
                {ambulanceOptions.slice(0, 40).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.id} ({a.type}) — {a.areaName}
                  </option>
                ))}
              </select>
            ) : (
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
                  required
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
                required
              />
            </div>
          </div>

          {error && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-colors"
          >
            {loading ? "Signing in..." : `Login to ${meta.title}`}
          </button>
        </form>

        <div className="border-t border-slate-100 pt-3 text-[11px] text-slate-500 space-y-1">
          <div className="font-semibold text-slate-700">
            Default Demo Passwords:
          </div>
          <div>Call Center: `callcenter` / `saarthi123`</div>
          <div>Hospital: any `AMD-HOSP-*` / `hospital123`</div>
          <div>Ambulance: any `AMD-AMB-*` / `ambulance123`</div>
        </div>
      </div>
    </div>
  );
}
