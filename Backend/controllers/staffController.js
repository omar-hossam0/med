/** Thin HTTP layer for /api/staff/*. No SQL here; services never touch `res`. */
const { handler } = require("../utils/controllerHelpers");
const staffService = require("../services/staffService");
const staffPatientsService = require("../services/staffPatientsService");
const staffSchedulingService = require("../services/staffSchedulingService");
const staffFollowUpService = require("../services/staffFollowUpService");
const schedulingService = require("../services/schedulingService");
const followUpService = require("../services/followUpService");

module.exports = {
  // Overview and profile
  getMe: handler(staffService.getMe),
  getDashboard: handler(staffService.getDashboard),

  // Patient directory
  listPatients: handler(staffService.listPatients),
  registerPatient: handler(staffPatientsService.registerPatient, 201),
  getPatient: handler(staffService.getPatient),
  updatePatient: handler(staffPatientsService.updatePatient),
  listPatientAppointments: handler(staffService.listPatientAppointments),
  resendInvitation: handler(staffPatientsService.resendInvitation, 201),

  // Appointments
  listAppointments: handler(schedulingService.listStaffAppointments),
  createAppointment: handler(staffSchedulingService.createAppointment, 201),
  getAppointment: handler(schedulingService.getStaffAppointment),
  scheduleAppointment: handler(schedulingService.staffSchedule),
  confirmAppointment: handler(schedulingService.staffConfirm),
  checkInAppointment: handler(schedulingService.staffCheckIn),
  waitAppointment: handler(staffSchedulingService.waitAppointment),
  startAppointment: handler(schedulingService.staffStart),
  completeAppointment: handler(schedulingService.staffComplete),
  noShowAppointment: handler(schedulingService.staffNoShow),
  rescheduleAppointment: handler(staffSchedulingService.rescheduleAppointment, 201),
  cancelAppointment: handler(staffSchedulingService.cancelAppointment),
  updateAppointmentNotes: handler(schedulingService.staffNotes),
  listAppointmentNotes: handler(staffSchedulingService.listNotes),
  createAppointmentNote: handler(staffSchedulingService.createNote, 201),

  // Doctors and availability
  listDoctors: handler(staffSchedulingService.listDoctors),
  // The SAME role-agnostic generator the patient uses, so the receptionist and
  // the patient can never see different availability for one doctor and date.
  getSlots: handler(schedulingService.getSlots),

  // Follow-ups (read-only for staff)
  listFollowUps: handler(staffFollowUpService.listFollowUps),
  bookProposal: handler(followUpService.bookProposal, 201),
};
