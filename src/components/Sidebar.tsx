"use client";

import {
  AlertTriangle,
  Ambulance,
  Building2,
  ChevronLeft,
  ChevronRight,
  MapPin,
  PhoneCall,
  RotateCcw,
} from "lucide-react";

export type NavTab =
  | "live_map"
  | "fleet"
  | "call_logs"
  | "traffic_alerts"
  | "hospital_info";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activeAlertsCount: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onReset: () => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof MapPin;
}> = [
  { id: "live_map", label: "Live Map", icon: MapPin },
  { id: "fleet", label: "Ambulance Fleet", icon: Ambulance },
  { id: "call_logs", label: "Call Logs", icon: PhoneCall },
  { id: "traffic_alerts", label: "Traffic Alerts", icon: AlertTriangle },
  { id: "hospital_info", label: "Hospital Info", icon: Building2 },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  activeAlertsCount,
  collapsed,
  onToggleCollapse,
  onReset,
}: SidebarProps) {
  return (
    <aside
      className={`${
        collapsed ? "w-14" : "w-56"
      } shrink-0 bg-white border-r border-slate-200 flex flex-col justify-between py-2.5 px-2 transition-all duration-200 select-none`}
    >
      <div className="space-y-1.5">
        <div className="flex justify-end px-1 pb-1">
          <button
            onClick={onToggleCollapse}
            title={collapsed ? "Expand Sidebar" : "Collapse Sidebar for Larger Map"}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                title={item.label}
                className={`w-full flex items-center ${
                  collapsed ? "justify-center px-1" : "justify-between px-3"
                } py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? "bg-blue-50 text-blue-600 border-l-4 border-blue-600"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!collapsed && <span>{item.label}</span>}
                </span>
                {!collapsed &&
                  item.id === "traffic_alerts" &&
                  activeAlertsCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded-full bg-amber-100 text-amber-700">
                      {activeAlertsCount}
                    </span>
                  )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-100 pt-2.5">
        <button
          onClick={onReset}
          title="Reset Simulation"
          className="w-full flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 border border-slate-200"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          {!collapsed && <span>Reset Demo</span>}
        </button>
      </div>
    </aside>
  );
}
