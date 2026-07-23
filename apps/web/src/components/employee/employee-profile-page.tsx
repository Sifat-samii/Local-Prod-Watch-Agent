"use client";

import { useCallback, useEffect, useState } from "react";
import { EmptyState, ErrorState, LoadingState, StatusBadge } from "@/components/ui";
import type { EmployeeMeResponse } from "@/lib/employee-portal";

function formatProfileDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function ProfileField({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="rounded-xl border border-border/50 bg-background/70 px-3 py-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm text-foreground whitespace-pre-wrap break-words">{value?.trim() || "—"}</p>
    </div>
  );
}

export function EmployeeProfilePage() {
  const [data, setData] = useState<EmployeeMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/employee/me");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load profile");
      setData(json.employee);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load profile");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) return <LoadingState message="Loading profile…" />;
  if (error && !data) return <ErrorState message={error} />;
  if (!data) return <EmptyState message="Profile not found." />;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Profile</p>
        <h1 className="text-2xl font-semibold tracking-tight">{data.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          ID {data.employeeId} · {data.designation}
        </p>
      </div>

      <section className="rounded-2xl border border-border/60 bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={data.isActive ? "active" : "inactive"} />
          {data.floorRoles.map((role) => (
            <span
              key={role}
              className="rounded-full border border-border/60 bg-muted/30 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
            >
              {role}
            </span>
          ))}
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <ProfileField label="Employee ID" value={data.employeeId} />
          <ProfileField label="Designation" value={data.designation} />
          <ProfileField label="Joining date" value={formatProfileDate(data.joiningDate)} />
          <ProfileField label="Date of birth" value={formatProfileDate(data.dateOfBirth)} />
          <ProfileField label="Blood group" value={data.bloodGroup} />
          <ProfileField label="Contact number" value={data.contactNumber} />
          <ProfileField label="Emergency contact" value={data.emergencyContactNumber} />
          <ProfileField label="Emergency relation" value={data.emergencyContactRelation} />
          <ProfileField label="Email" value={data.email} />
          <ProfileField label="Present address" value={data.presentAddress} />
        </div>
      </section>
    </div>
  );
}
