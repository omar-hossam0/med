"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { ApiError } from "@/lib/api/admin";
import { adminExtraApi, type DepartmentPayload } from "@/lib/api/adminExtra";
import {
  calculateDepartmentsGlobalStats,
  type Department,
  type DepartmentIconKey,
  type DepartmentStatus,
} from "@/lib/admin/departments";

export type DepartmentTab = "all" | "active" | "inactive";
export type DepartmentView = "grid" | "list";

export type DepartmentCreateInput = {
  name: string;
  description: string;
  icon: DepartmentIconKey;
  status?: DepartmentStatus;
  displayOrder?: number;
  services?: string[];
};

type Status = "loading" | "ready" | "error";

type ToastState = {
  message: string;
  type: "success" | "info" | "error";
  visible: boolean;
};

type DepartmentsContextValue = {
  departments: Department[];
  filteredDepartments: Department[];
  stats: ReturnType<typeof calculateDepartmentsGlobalStats>;
  status: Status;
  error: string | null;
  reload: () => void;

  tab: DepartmentTab;
  setTab: (t: DepartmentTab) => void;
  view: DepartmentView;
  setView: (v: DepartmentView) => void;
  search: string;
  setSearch: (q: string) => void;
  statusFilter: string;
  setStatusFilter: (s: string) => void;
  sortBy: string;
  setSortBy: (s: string) => void;
  clearFilters: () => void;

  // Modals state & controls
  isAddModalOpen: boolean;
  openAddModal: () => void;
  closeAddModal: () => void;

  editingDept: Department | null;
  openEditModal: (d: Department) => void;
  closeEditModal: () => void;

  managingDoctorsDept: Department | null;
  openManageDoctorsModal: (d: Department) => void;
  closeManageDoctorsModal: () => void;

  managingServicesDept: Department | null;
  openManageServicesModal: (d: Department) => void;
  closeManageServicesModal: () => void;

  deactivatingDept: Department | null;
  openDeactivateDialog: (d: Department) => void;
  closeDeactivateDialog: () => void;

  // Mutations. Each resolves to whether the server accepted the change.
  createDepartment: (input: DepartmentCreateInput) => Promise<Department | null>;
  updateDepartment: (id: string, updates: Partial<Department>) => Promise<boolean>;
  duplicateDepartment: (id: string) => Promise<void>;
  toggleDepartmentStatus: (id: string) => Promise<boolean>;
  updateDepartmentDoctors: (id: string, doctorIds: string[]) => Promise<boolean>;
  updateDepartmentServices: (id: string, services: string[]) => Promise<boolean>;

  // Toast
  toast: ToastState;
  showToast: (message: string, type?: "success" | "info" | "error") => void;
  hideToast: () => void;
};

const DepartmentsContext = createContext<DepartmentsContextValue | undefined>(
  undefined,
);

function messageFor(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.errors && error.errors.length > 0) return error.errors[0].message;
    return error.message;
  }
  return fallback;
}

/** Map the editable card fields onto the payload the API accepts. */
function toPayload(updates: Partial<Department>): DepartmentPayload {
  const payload: DepartmentPayload = {};
  if (updates.name !== undefined) payload.name = updates.name;
  if (updates.description !== undefined) payload.description = updates.description;
  if (updates.icon !== undefined) payload.icon = updates.icon;
  if (updates.displayOrder !== undefined) payload.display_order = updates.displayOrder;
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.services !== undefined) payload.services = updates.services;
  return payload;
}

export function DepartmentsProvider({ children }: { children: ReactNode }) {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<DepartmentTab>("all");
  const [view, setView] = useState<DepartmentView>("grid");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All Statuses");
  const [sortBy, setSortBy] = useState("Name (A-Z)");

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [managingDoctorsDept, setManagingDoctorsDept] =
    useState<Department | null>(null);
  const [managingServicesDept, setManagingServicesDept] =
    useState<Department | null>(null);
  const [deactivatingDept, setDeactivatingDept] =
    useState<Department | null>(null);

  // Toast
  const [toast, setToast] = useState<ToastState>({
    message: "",
    type: "success",
    visible: false,
  });

  const showToast = useCallback(
    (message: string, type: "success" | "info" | "error" = "success") => {
      setToast({ message, type, visible: true });
    },
    [],
  );

  const hideToast = useCallback(() => {
    setToast((prev) => ({ ...prev, visible: false }));
  }, []);

  const load = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      const response = await adminExtraApi.listDepartments();
      setDepartments(response.departments);
      setStatus("ready");
    } catch (err) {
      setError(messageFor(err, "The departments could not be loaded."));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Replace one department and keep any open dialog pointed at the new row. */
  const applyDepartment = useCallback((updated: Department) => {
    setDepartments((prev) => {
      const exists = prev.some((department) => department.id === updated.id);
      return exists
        ? prev.map((department) =>
            department.id === updated.id ? updated : department,
          )
        : [updated, ...prev];
    });
    const sync = (current: Department | null) =>
      current && current.id === updated.id ? updated : current;
    setEditingDept(sync);
    setManagingDoctorsDept(sync);
    setManagingServicesDept(sync);
    setDeactivatingDept(sync);
  }, []);

  const clearFilters = useCallback(() => {
    setSearch("");
    setStatusFilter("All Statuses");
    setSortBy("Name (A-Z)");
    setTab("all");
  }, []);

  const openAddModal = useCallback(() => setIsAddModalOpen(true), []);
  const closeAddModal = useCallback(() => setIsAddModalOpen(false), []);

  const openEditModal = useCallback((d: Department) => setEditingDept(d), []);
  const closeEditModal = useCallback(() => setEditingDept(null), []);

  const openManageDoctorsModal = useCallback(
    (d: Department) => setManagingDoctorsDept(d),
    [],
  );
  const closeManageDoctorsModal = useCallback(
    () => setManagingDoctorsDept(null),
    [],
  );

  const openManageServicesModal = useCallback(
    (d: Department) => setManagingServicesDept(d),
    [],
  );
  const closeManageServicesModal = useCallback(
    () => setManagingServicesDept(null),
    [],
  );

  const openDeactivateDialog = useCallback(
    (d: Department) => setDeactivatingDept(d),
    [],
  );
  const closeDeactivateDialog = useCallback(
    () => setDeactivatingDept(null),
    [],
  );

  // Mutations
  const createDepartment = useCallback(
    async (input: DepartmentCreateInput): Promise<Department | null> => {
      try {
        const response = await adminExtraApi.createDepartment({
          name: input.name.trim(),
          description: input.description.trim(),
          icon: input.icon,
          status: input.status ?? "active",
          ...(input.displayOrder !== undefined
            ? { display_order: input.displayOrder }
            : {}),
          ...(input.services && input.services.length > 0
            ? { services: input.services }
            : {}),
        });
        applyDepartment(response.department);
        showToast(`Department "${response.department.name}" created.`, "success");
        return response.department;
      } catch (err) {
        showToast(
          messageFor(err, "The department could not be created."),
          "error",
        );
        return null;
      }
    },
    [applyDepartment, showToast],
  );

  const updateDepartment = useCallback(
    async (id: string, updates: Partial<Department>): Promise<boolean> => {
      const payload = toPayload(updates);
      if (Object.keys(payload).length === 0) return true;
      try {
        const response = await adminExtraApi.updateDepartment(id, payload);
        applyDepartment(response.department);
        showToast("Department details updated.", "success");
        return true;
      } catch (err) {
        showToast(
          messageFor(err, "The department could not be updated."),
          "error",
        );
        return false;
      }
    },
    [applyDepartment, showToast],
  );

  const duplicateDepartment = useCallback(
    async (id: string) => {
      const source = departments.find((department) => department.id === id);
      if (!source) return;

      // The API enforces a unique name, so pick the first free "(Copy n)".
      let name = `${source.name} (Copy)`;
      let counter = 2;
      while (
        departments.some(
          (department) => department.name.toLowerCase() === name.toLowerCase(),
        ) &&
        counter <= 50
      ) {
        name = `${source.name} (Copy ${counter})`;
        counter += 1;
      }

      const nextOrder =
        departments.reduce(
          (max, department) => Math.max(max, department.displayOrder),
          0,
        ) + 1;

      try {
        const response = await adminExtraApi.createDepartment({
          name,
          description: source.description,
          icon: source.icon,
          status: source.status,
          display_order: nextOrder,
          ...(source.services.length > 0 ? { services: source.services } : {}),
        });
        applyDepartment(response.department);
        showToast(`Duplicated "${source.name}" as "${name}".`, "success");
      } catch (err) {
        showToast(
          messageFor(err, "The department could not be duplicated."),
          "error",
        );
      }
    },
    [applyDepartment, departments, showToast],
  );

  const toggleDepartmentStatus = useCallback(
    async (id: string): Promise<boolean> => {
      const target = departments.find((department) => department.id === id);
      if (!target) return false;
      const nextStatus: DepartmentStatus =
        target.status === "active" ? "inactive" : "active";
      try {
        const response = await adminExtraApi.updateDepartment(id, {
          status: nextStatus,
        });
        applyDepartment(response.department);
        showToast(
          `Department status changed to ${nextStatus === "active" ? "Active" : "Inactive"}.`,
          nextStatus === "active" ? "success" : "info",
        );
        return true;
      } catch (err) {
        showToast(
          messageFor(err, "The status could not be changed."),
          "error",
        );
        return false;
      }
    },
    [applyDepartment, departments, showToast],
  );

  const updateDepartmentDoctors = useCallback(
    async (id: string, doctorIds: string[]): Promise<boolean> => {
      try {
        const response = await adminExtraApi.setDepartmentDoctors(id, {
          doctorIds,
        });
        applyDepartment(response.department);
        showToast("Doctor assignments updated.", "success");
        return true;
      } catch (err) {
        showToast(
          messageFor(err, "The doctor assignments could not be saved."),
          "error",
        );
        return false;
      }
    },
    [applyDepartment, showToast],
  );

  const updateDepartmentServices = useCallback(
    async (id: string, services: string[]): Promise<boolean> => {
      try {
        const response = await adminExtraApi.setDepartmentServices(id, services);
        applyDepartment(response.department);
        showToast("Department services updated.", "success");
        return true;
      } catch (err) {
        showToast(
          messageFor(err, "The service list could not be saved."),
          "error",
        );
        return false;
      }
    },
    [applyDepartment, showToast],
  );

  // Global derived stats
  const stats = useMemo(
    () => calculateDepartmentsGlobalStats(departments),
    [departments],
  );

  // Filtered & sorted departments
  const filteredDepartments = useMemo(() => {
    let result = [...departments];

    if (tab === "active") {
      result = result.filter((department) => department.status === "active");
    } else if (tab === "inactive") {
      result = result.filter((department) => department.status === "inactive");
    }

    if (statusFilter === "Active") {
      result = result.filter((department) => department.status === "active");
    } else if (statusFilter === "Inactive") {
      result = result.filter((department) => department.status === "inactive");
    }

    const query = search.trim().toLowerCase();
    if (query) {
      result = result.filter(
        (department) =>
          department.name.toLowerCase().includes(query) ||
          department.description.toLowerCase().includes(query) ||
          department.services.some((service) =>
            service.toLowerCase().includes(query),
          ) ||
          (department.headOfDepartment
            ? department.headOfDepartment.toLowerCase().includes(query)
            : false),
      );
    }

    result.sort((a, b) => {
      switch (sortBy) {
        case "Name (A-Z)":
          return a.name.localeCompare(b.name);
        case "Name (Z-A)":
          return b.name.localeCompare(a.name);
        case "Newest First":
          return b.createdAt.localeCompare(a.createdAt);
        case "Oldest First":
          return a.createdAt.localeCompare(b.createdAt);
        case "Display Order":
          return a.displayOrder - b.displayOrder || a.name.localeCompare(b.name);
        default:
          return 0;
      }
    });

    return result;
  }, [departments, tab, statusFilter, search, sortBy]);

  const value = useMemo(
    () => ({
      departments,
      filteredDepartments,
      stats,
      status,
      error,
      reload: () => void load(),

      tab,
      setTab,
      view,
      setView,
      search,
      setSearch,
      statusFilter,
      setStatusFilter,
      sortBy,
      setSortBy,
      clearFilters,

      isAddModalOpen,
      openAddModal,
      closeAddModal,

      editingDept,
      openEditModal,
      closeEditModal,

      managingDoctorsDept,
      openManageDoctorsModal,
      closeManageDoctorsModal,

      managingServicesDept,
      openManageServicesModal,
      closeManageServicesModal,

      deactivatingDept,
      openDeactivateDialog,
      closeDeactivateDialog,

      createDepartment,
      updateDepartment,
      duplicateDepartment,
      toggleDepartmentStatus,
      updateDepartmentDoctors,
      updateDepartmentServices,

      toast,
      showToast,
      hideToast,
    }),
    [
      departments,
      filteredDepartments,
      stats,
      status,
      error,
      load,
      tab,
      view,
      search,
      statusFilter,
      sortBy,
      clearFilters,
      isAddModalOpen,
      openAddModal,
      closeAddModal,
      editingDept,
      openEditModal,
      closeEditModal,
      managingDoctorsDept,
      openManageDoctorsModal,
      closeManageDoctorsModal,
      managingServicesDept,
      openManageServicesModal,
      closeManageServicesModal,
      deactivatingDept,
      openDeactivateDialog,
      closeDeactivateDialog,
      createDepartment,
      updateDepartment,
      duplicateDepartment,
      toggleDepartmentStatus,
      updateDepartmentDoctors,
      updateDepartmentServices,
      toast,
      showToast,
      hideToast,
    ],
  );

  return (
    <DepartmentsContext.Provider value={value}>
      {children}
    </DepartmentsContext.Provider>
  );
}

export function useDepartments() {
  const context = useContext(DepartmentsContext);
  if (!context) {
    throw new Error("useDepartments must be used within a DepartmentsProvider");
  }
  return context;
}

function DepartmentsSkeleton() {
  return (
    <div className="min-w-0 space-y-3" aria-busy="true" aria-label="Loading departments">
      <div className="h-[104px] animate-pulse rounded-2xl border border-line bg-surface-subtle" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="h-[92px] animate-pulse rounded-2xl border border-line bg-surface-subtle"
          />
        ))}
      </div>
      <div className="h-[260px] animate-pulse rounded-2xl border border-line bg-surface-subtle" />
    </div>
  );
}

function DepartmentsError({
  message,
  onRetry,
}: {
  message: string | null;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-2xl border border-line bg-white p-8 text-center shadow-soft dark:bg-surface">
      <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-[#FDECEF] text-[#E5484D] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]">
        <AlertTriangle size={20} aria-hidden />
      </span>
      <p className="mt-3 text-[14px] font-semibold text-[#0F2D4A] dark:text-foreground">
        Departments are unavailable
      </p>
      <p className="mx-auto mt-1 max-w-md text-[12.5px] leading-relaxed text-[#7A8B9C] dark:text-foreground-muted">
        {message ?? "The request could not be completed."}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex h-9 items-center gap-2 rounded-xl bg-[#0A9189] px-4 text-[12px] font-semibold text-white transition hover:bg-[#087F78] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
      >
        <RefreshCw size={13} aria-hidden />
        Try again
      </button>
    </div>
  );
}

/** Renders the page only when the first load succeeded. */
export function DepartmentsGate({ children }: { children: ReactNode }) {
  const { status, error, reload } = useDepartments();
  if (status === "loading") return <DepartmentsSkeleton />;
  if (status === "error") return <DepartmentsError message={error} onRetry={reload} />;
  return <>{children}</>;
}
