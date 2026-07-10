"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity } from "lucide-react";
import { Button, ErrorState, Input, Label } from "@/components/ui";
import { ADMIN_HOME, SHIFT_INCHARGE_HOME } from "@/lib/dashboard-routes";

type LoginEmployee = {
  employeeId: string;
  name: string;
  designation: string;
  canLogin: boolean;
  restrictedReason: string | null;
};

export default function LoginPage() {
  const [employeeId, setEmployeeId] = useState("");
  const [employee, setEmployee] = useState<LoginEmployee | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [password, setPassword] = useState("password");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const id = employeeId.trim();
    setError("");
    setLookupError(null);
    if (!id) {
      setEmployee(null);
      setLookupLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLookupLoading(true);
      try {
        const res = await fetch(`/api/auth/employee?employeeId=${encodeURIComponent(id)}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          setEmployee(null);
          setLookupError(
            res.status >= 500
              ? "Unable to connect to the employee database. Please try again or contact an administrator."
              : "Unable to look up employee. Please try again."
          );
          return;
        }
        setEmployee(data.employee ?? null);
      } catch (fetchError) {
        if ((fetchError as Error).name !== "AbortError") {
          setEmployee(null);
          setLookupError(
            "Unable to connect to the employee database. Please try again or contact an administrator."
          );
        }
      } finally {
        if (!controller.signal.aborted) setLookupLoading(false);
      }
    }, 250);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [employeeId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ employeeId, password }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Login failed");
      return;
    }
    router.push(data.user.role === "admin" ? ADMIN_HOME : SHIFT_INCHARGE_HOME);
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-[420px] animate-slide-up">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-primary/15 border border-primary/25 mb-4">
            <Activity className="w-7 h-7 text-primary" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Production Tracker</h1>
          <p className="text-muted text-sm mt-2">Sign in to manage production workflows</p>
        </div>

        <div className="card p-8 shadow-elevated">
          {error && (
            <div className="mb-5">
              <ErrorState message={error} />
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <Label htmlFor="employeeId">Employee ID</Label>
              <Input
                id="employeeId"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                placeholder="1003"
                required
                autoComplete="username"
              />
            </div>
            <div>
              <Label htmlFor="employeeName">Name</Label>
              <Input
                id="employeeName"
                value={employee?.name ?? ""}
                readOnly
                placeholder={lookupLoading ? "Loading..." : ""}
              />
            </div>
            <div>
              <Label htmlFor="designation">Designation</Label>
              <Input id="designation" value={employee?.designation ?? ""} readOnly />
              {lookupError && <p className="mt-2 text-xs text-danger">{lookupError}</p>}
              {employee?.restrictedReason && (
                <p className="mt-2 text-xs text-danger">{employee.restrictedReason}</p>
              )}
              {employeeId.trim() && !lookupLoading && !employee && !lookupError && (
                <p className="mt-2 text-xs text-danger">Employee ID not found</p>
              )}
            </div>
            <div>
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>
            <Button type="submit" loading={loading} className="w-full" disabled={!employee?.canLogin || lookupLoading}>
              {loading ? "Signing in..." : "Sign in"}
            </Button>
          </form>
        </div>

        <p className="text-center text-xs text-muted-foreground mt-6">
          Image editing production workflow monitor
        </p>
      </div>
    </div>
  );
}
