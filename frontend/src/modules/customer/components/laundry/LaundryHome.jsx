import React from "react";
import { Shirt, WashingMachine, Sparkles, Wind } from "lucide-react";

// Static service list until the laundry backend (services, pricing, booking) exists.
const LAUNDRY_SERVICES = [
  { id: "wash-fold", name: "Wash & Fold", description: "Everyday clothes washed and folded", Icon: WashingMachine },
  { id: "wash-iron", name: "Wash & Iron", description: "Washed, ironed and ready to wear", Icon: Shirt },
  { id: "dry-clean", name: "Dry Cleaning", description: "For delicate and formal wear", Icon: Sparkles },
  { id: "steam-iron", name: "Steam Iron", description: "Crisp, wrinkle-free finish", Icon: Wind },
];

const LaundryHome = () => (
  <div className="px-4 pt-3 pb-24">
    <div className="rounded-[24px] bg-gradient-to-br from-sky-600 to-cyan-500 p-5 text-white shadow-md">
      <h2 className="text-xl font-black leading-tight">Laundry Services</h2>
      <p className="mt-1 text-[13px] font-semibold text-white/90">
        Doorstep pickup and delivery is coming soon.
      </p>
    </div>

    <h3 className="mt-6 mb-3 text-sm font-black text-slate-800">Our Services</h3>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {LAUNDRY_SERVICES.map(({ id, name, description, Icon }) => (
        <div key={id} className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
            <Icon size={22} />
          </div>
          <h4 className="mt-3 text-[13px] font-black text-slate-800">{name}</h4>
          <p className="mt-1 text-[11px] font-medium leading-snug text-slate-500">{description}</p>
          <span className="mt-3 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-black uppercase text-slate-500">
            Coming soon
          </span>
        </div>
      ))}
    </div>
  </div>
);

export default LaundryHome;
