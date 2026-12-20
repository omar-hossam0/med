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
import { MyCareTeam } from "./MyCareTeam";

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
  // "Find a Doctor" is the directory; "My Doctors" is the care team (confirmed
  // care relationships). Kept as tabs so both live on the existing route.
  const [tab, setTab] = useState<"find" | "mine">("find");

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

  const careTeam = useResource(
    async () => {
      const result = await patientApi.getDashboard();
      return result.dashboard.careTeam ?? [];
    },
    [],
  );

  const doctors = useMemo(() => directory.data?.doctors ?? [], [directory.data]);
  const doctorIds = useMemo(() => new Set(doctors.map((doctor) => doctor.id)), [doctors]);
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
    setTab(params.get("tab") === "mine" ? "mine" : "find");
  }, []);

  const changeTab = useCallback((next: "find" | "mine") => {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "mine") url.searchParams.set("tab", "mine");
    else url.searchParams.delete("tab");
    url.searchParams.delete("doctor");
    window.history.pushState({}, "", `${url.pathname}${url.search}`);
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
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
    <>
      <div
        role="tablist"
        aria-label="Doctors views"
        className="mb-4 inline-flex rounded-full border border-[#E6EFEE] bg-[#F7FBFA] p-1 dark:border-border dark:bg-surface-muted"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "find"}
          onClick={() => changeTab("find")}
          className={
            tab === "find"
              ? "inline-flex h-8 items-center rounded-full bg-[#0A9189] px-4 text-[12px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
              : "inline-flex h-8 items-center rounded-full px-4 text-[12px] font-semibold text-[#5B6B7C] transition hover:text-[#0F2D4A] dark:text-foreground-secondary dark:hover:text-foreground"
          }
        >
          Find a Doctor
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "mine"}
          onClick={() => changeTab("mine")}
          className={
            tab === "mine"
              ? "inline-flex h-8 items-center rounded-full bg-[#0A9189] px-4 text-[12px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
              : "inline-flex h-8 items-center rounded-full px-4 text-[12px] font-semibold text-[#5B6B7C] transition hover:text-[#0F2D4A] dark:text-foreground-secondary dark:hover:text-foreground"
          }
        >
          My Doctors
          {careTeam.data && careTeam.data.length > 0 ? (
            <span className="ml-1.5 rounded-full bg-black/10 px-1.5 text-[10px] leading-4 dark:bg-white/15">
              {careTeam.data.length}
            </span>
          ) : null}
        </button>
      </div>

      {tab === "mine" ? (
        <MyCareTeam
          members={careTeam.data ?? []}
          loading={careTeam.loading}
          error={careTeam.error?.message ?? null}
          onRetry={careTeam.reload}
          onViewDoctor={openDoctor}
          onBook={bookDoctor}
          onFindDoctor={() => changeTab("find")}
          knownDoctorIds={doctorIds}
        />
      ) : (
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
      )}
    </>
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
