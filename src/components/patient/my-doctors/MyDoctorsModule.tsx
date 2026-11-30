"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { patientApi } from "@/lib/api/patient";
import { useResource } from "@/lib/patient/useResource";
import { toUiDepartments, toUiDoctors } from "@/lib/patient/adapters";
import { FEATURED_DEPARTMENT_IDS, type DepartmentId } from "@/lib/mock/doctors";
import {
  DoctorDirectory,
  EMPTY_DIRECTORY_FILTERS,
  type DirectoryFilters,
} from "./DoctorDirectory";
import { DoctorProfileView } from "./DoctorProfileView";

/**
 * Client orchestrator for /patient/my-doctors.
 *
 * Data now comes from `GET /api/patient/doctors` and
 * `GET /api/patient/departments`. The backend returns the full verified roster
 * (no pagination), so search and filtering stay client-side and instant — the
 * same behaviour the approved UI already had.
 *
 * The selected doctor is mirrored in the URL (`?doctor=<id>`) for deep links and
 * browser back/forward.
 */
export function MyDoctorsModule() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [department, setDepartment] = useState<DepartmentId | null>(null);
  const [showAllDepartments, setShowAllDepartments] = useState(false);
  const [favorites, setFavorites] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<DirectoryFilters>(EMPTY_DIRECTORY_FILTERS);
  const [panelOpen, setPanelOpen] = useState(false);

  const directory = useResource(
    async () => {
      const [doctorsRes, departmentsRes] = await Promise.all([
        patientApi.listDoctors(),
        patientApi.listDepartments(),
      ]);
      return {
        doctors: toUiDoctors(doctorsRes.doctors),
        departments: toUiDepartments(departmentsRes.departments),
      };
    },
    [],
  );

  const doctors = useMemo(() => directory.data?.doctors ?? [], [directory.data]);
  const departments = useMemo(
    () => directory.data?.departments ?? [],
    [directory.data],
  );

  const activeDoctor = useMemo(
    () => doctors.find((doctor) => doctor.id === doctorId) ?? null,
    [doctors, doctorId],
  );

  const applyFromUrl = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    setDoctorId(params.get("doctor"));
  }, []);

  useEffect(() => {
    applyFromUrl();
    setReady(true);

    const onPopState = () => applyFromUrl();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [applyFromUrl]);

  // Once the roster arrives, follow the URL's doctor into their department.
  useEffect(() => {
    if (!activeDoctor) return;
    if (!department) setDepartment(activeDoctor.departmentId || null);
    if (
      activeDoctor.departmentId &&
      !FEATURED_DEPARTMENT_IDS.includes(activeDoctor.departmentId)
    ) {
      setShowAllDepartments(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoctor?.id]);

  /**
   * Favorites have no backend store yet, so this is deliberately session-local
   * and the button says so. It is never presented as saved to the account.
   */
  const toggleFavorite = useCallback((id: string) => {
    setFavorites((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const openDoctor = useCallback((id: string) => {
    setDoctorId(id);
    window.history.pushState(
      { doctorId: id },
      "",
      `${window.location.pathname}?doctor=${encodeURIComponent(id)}`,
    );
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, []);

  const backToDirectory = useCallback(() => {
    setDoctorId(null);
    window.history.pushState({}, "", window.location.pathname);
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, []);

  const bookDoctor = useCallback(
    (id: string) => {
      router.push(`/patient/appointments?view=book&doctor=${encodeURIComponent(id)}`);
    },
    [router],
  );

  if (!ready) {
    return <MyDoctorsSkeleton />;
  }

  if (activeDoctor) {
    return (
      <DoctorProfileView
        key={activeDoctor.id}
        doctor={activeDoctor}
        favorite={favorites.has(activeDoctor.id)}
        onToggleFavorite={() => toggleFavorite(activeDoctor.id)}
        onBack={backToDirectory}
        onSelectDepartment={(id) => {
          setDepartment(id);
          setDoctorId(null);
          window.history.pushState({}, "", window.location.pathname);
          window.scrollTo({ top: 0, left: 0, behavior: "auto" });
        }}
        onBook={() => bookDoctor(activeDoctor.id)}
      />
    );
  }

  return (
    <DoctorDirectory
      doctors={doctors}
      departments={departments}
      loading={directory.loading}
      error={directory.error?.message ?? null}
      onRetry={directory.reload}
      department={department}
      showAllDepartments={showAllDepartments}
      favorites={favorites}
      query={query}
      filters={filters}
      panelOpen={panelOpen}
      onQueryChange={setQuery}
      onFiltersChange={setFilters}
      onPanelOpenChange={setPanelOpen}
      onSelectDepartment={(id) => setDepartment(id)}
      onToggleShowAllDepartments={() => setShowAllDepartments((current) => !current)}
      onToggleFavorite={toggleFavorite}
      onViewDoctor={openDoctor}
    />
  );
}

function MyDoctorsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading doctors" className="animate-pulse">
      <div className="h-7 w-44 rounded-lg bg-[#E9F1F0] dark:bg-surface-muted" />
      <div className="mt-2 h-3 w-80 max-w-full rounded bg-[#EEF4F4] dark:bg-surface-muted" />
      <div className="mt-5 h-11 rounded-2xl bg-white dark:bg-surface" />
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((item) => (
          <div key={item} className="h-[96px] rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface" />
        ))}
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="h-[320px] rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface"
          />
        ))}
      </div>
    </div>
  );
}
