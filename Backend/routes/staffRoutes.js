const express = require("express");
const staffController = require("../controllers/staffController");
const aiSchedulingController = require("../controllers/aiSchedulingController");
const { requireAuth, requireRole, requirePermission } = require("../middleware/auth");
const { verifyCsrf } = require("../middleware/csrf");
const { clinicalMutationLimiter } = require("../middleware/rateLimiter");
const privateNoStore = require("../middleware/privateNoStore");

const router = express.Router();

// The two status transitions that a doctor may perform are mounted with a
// wider role guard. The shared service checks the appropriate permission
// and doctor assignment against the locked appointment on both URL families.
const staff = [requireAuth, requireRole("receptionist", "staff"), requirePermission("appointments.manage")];
const staffOrDoctor = [requireAuth, requireRole("receptionist", "staff", "doctor")];
const mutate = [clinicalMutationLimiter, verifyCsrf];

// Patient administration is gated on its own permissions (seeded in migration
// 020), not on appointments.manage — a receptionist who may book appointments
// is not automatically allowed to edit demographics or register accounts.
const viewPatients = [requireAuth, requireRole("receptionist", "staff"), requirePermission("patients.view_directory")];
const registerPatients = [requireAuth, requireRole("receptionist", "staff"), requirePermission("patients.register")];
const updatePatients = [requireAuth, requireRole("receptionist", "staff"), requirePermission("patients.update_demographics")];

// -- Overview and profile ----------------------------------------------------
router.get("/me", ...staff, staffController.getMe);
router.get("/dashboard", ...staff, staffController.getDashboard);

// -- Patients ----------------------------------------------------------------
// Static segments must precede the /:id pattern.
router.get("/patients", ...viewPatients, staffController.listPatients);
router.post("/patients", ...registerPatients, ...mutate, staffController.registerPatient);
router.get("/patients/:id", ...viewPatients, staffController.getPatient);
router.patch("/patients/:id", ...updatePatients, ...mutate, staffController.updatePatient);
router.get("/patients/:id/appointments", ...viewPatients, staffController.listPatientAppointments);
router.post("/patients/:id/invitations", ...registerPatients, ...mutate, staffController.resendInvitation);

// -- Appointments ------------------------------------------------------------
router.get("/appointments", ...staff, staffController.listAppointments);
router.post("/appointments", ...staff, ...mutate, staffController.createAppointment);
router.get("/appointments/:id", ...staff, staffController.getAppointment);
router.patch("/appointments/:id/schedule", ...staff, ...mutate, staffController.scheduleAppointment);
router.post("/appointments/:id/confirm", ...staff, ...mutate, staffController.confirmAppointment);
router.post("/appointments/:id/check-in", ...staff, ...mutate, staffController.checkInAppointment);
router.post("/appointments/:id/wait", ...staff, ...mutate, staffController.waitAppointment);
router.post("/appointments/:id/start", ...staffOrDoctor, ...mutate, staffController.startAppointment);
router.post("/appointments/:id/complete", ...staffOrDoctor, ...mutate, staffController.completeAppointment);
router.post("/appointments/:id/no-show", ...staff, ...mutate, staffController.noShowAppointment);
router.post("/appointments/:id/reschedule", ...staff, ...mutate, staffController.rescheduleAppointment);
router.post("/appointments/:id/cancel", ...staff, ...mutate, staffController.cancelAppointment);
router.patch("/appointments/:id/notes", ...staff, ...mutate, staffController.updateAppointmentNotes);
router.get("/appointments/:id/notes", ...staff, staffController.listAppointmentNotes);
router.post("/appointments/:id/notes", ...staff, ...mutate, staffController.createAppointmentNote);

// -- AI scheduling (Scheduler Agent gateway) ---------------------------------
// The browser never calls the Python service. These routes build the trusted
// payload from authorized records and reuse the existing booking transaction.
// Static paths precede the /:id patterns.
router.get("/ai-scheduling/health", ...staff, aiSchedulingController.readiness);
router.get("/ai-scheduling/eligible-requests", privateNoStore, ...staff, aiSchedulingController.listEligible);
router.get("/ai-scheduling/runs", privateNoStore, ...staff, aiSchedulingController.listRuns);
router.get("/ai-scheduling/proposals", privateNoStore, ...staff, aiSchedulingController.listProposals);
router.post("/ai-scheduling/runs", ...staff, ...mutate, aiSchedulingController.createRun);
router.get("/ai-scheduling/runs/:id", privateNoStore, ...staff, aiSchedulingController.getRun);
router.post("/ai-scheduling/proposals/:id/confirm", ...staff, ...mutate, aiSchedulingController.confirmProposal);

// -- Doctors and availability ------------------------------------------------
router.get("/doctors", ...staff, staffController.listDoctors);
router.get("/availability/slots", ...staff, staffController.getSlots);

// -- Follow-ups (read-only for staff) ---------------------------------------
router.get("/follow-ups", ...staff, staffController.listFollowUps);
router.post("/appointment-proposals/:id/book", ...staff, ...mutate, staffController.bookProposal);

module.exports = router;
