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
    subtitle: "Incoming Patient Requests, Accept/Decline & Live GPS Tracking",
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
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-50">
      {/* Left Hero Panel (Dark Navy with subtle grid & 3 role feature cards) */}
      <div
        className="relative hidden lg:flex flex-col justify-between p-12 text-white overflow-hidden"
        style={{
          background:
            "radial-gradient(circle at 20% 20%, rgba(225, 29, 72, 0.16), transparent 45%), radial-gradient(circle at 80% 75%, rgba(37, 99, 235, 0.18), transparent 50%), linear-gradient(135deg, #0b1224 0%, #111c3a 55%, #0e172a 100%)",
        }}
      >
        {/* Subtle blueprint grid overlay */}
        <div
          className="pointer-events-none absolute inset-0 opacity-15"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(148,163,184,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.22) 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />

        {/* Brand Header */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 flex items-center justify-center shadow-lg shadow-rose-600/30">
            <HeartPulse className="w-5 h-5 text-white" />
          </div>
          <span className="text-xl font-bold tracking-tight text-white">
            Saarthi
          </span>
        </div>

        {/* Center Headline & Feature Cards */}
        <div className="relative z-10 max-w-md space-y-6 my-auto">
          <div className="w-16 h-0.5 bg-gradient-to-r from-rose-500 to-pink-400 rounded-full" />

          <h2 className="text-4xl font-extrabold tracking-tight leading-tight text-white">
            Intelligent Emergency Response
          </h2>

          <div className="space-y-3 pt-2">
            {(Object.keys(ROLE_META) as UserRole[]).map((r) => {
              const Icon = ROLE_META[r].icon;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => handleRoleSwitch(r)}
                  className={`w-full text-left rounded-xl px-4 py-3.5 border backdrop-blur-sm transition-all flex items-center gap-3.5 ${
                    role === r
                      ? "bg-white/12 border-white/25 shadow-lg"
                      : "bg-white/5 border-white/10 hover:bg-white/10"
                  }`}
                >
                  <div className="w-9 h-9 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center text-slate-200 shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {ROLE_META[r].title}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-0.5">
                      {ROLE_META[r].subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 text-[11px] text-slate-400">
          Ahmedabad Smart Emergency Coordination Network
        </div>
      </div>

      {/* Right Login Card Panel */}
      <div className="flex items-center justify-center p-6 sm:p-10 bg-slate-50">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-xl shadow-slate-200/70 border border-slate-200/80 p-7 space-y-5">
          <div className="flex items-center gap-3 lg:block">
            <div className="w-10 h-10 rounded-xl bg-rose-500 flex items-center justify-center text-white lg:hidden">
              <HeartPulse className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                Project Saarthi Login
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Select your authority role to open your dedicated portal
              </p>
            </div>
          </div>

          {/* Role Selector Tabs */}
          <div className="grid grid-cols-3 gap-2.5">
            {(Object.keys(ROLE_META) as UserRole[]).map((r) => {
              const Icon = ROLE_META[r].icon;
              const active = role === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => handleRoleSwitch(r)}
                  className={`py-3 px-2 rounded-xl border text-center transition-all flex flex-col items-center gap-1.5 ${
                    active
                      ? "border-blue-600 bg-blue-50/50 text-blue-700 ring-1 ring-blue-500/20"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-xs font-semibold leading-tight">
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

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs">
            <div className="font-semibold text-slate-900">{meta.title}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {meta.subtitle}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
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
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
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
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {ambulanceOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.id} ({a.type}) — {a.areaName}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>
            </div>

            {error && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all"
            >
              {loading ? "Signing in..." : `Login to ${meta.title}`}
            </button>
          </form>

          <div className="border-t border-slate-100 pt-3.5 text-[11px] text-slate-500 space-y-1">
            <div className="font-semibold text-slate-700">
              Default Demo Passwords:
            </div>
            <div>Call Center: `callcenter` / `saarthi123`</div>
            <div>Hospital: any `AMD-HOSP-*` / `hospital123`</div>
            <div>Ambulance: any `AMD-AMB-*` / `ambulance123`</div>
          </div>
        </div>
      </div>
    </div>
  );
}
