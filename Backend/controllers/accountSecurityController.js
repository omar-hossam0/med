/** HTTP layer for patient account-security operations. No SQL here. */
const { handler } = require("../utils/controllerHelpers");
const accountSecurityService = require("../services/accountSecurityService");

module.exports = {
  securityStatus: handler(accountSecurityService.getSecurityStatus),
  changePassword: handler(accountSecurityService.changePassword),
  listSessions: handler(accountSecurityService.listSessions),
  revokeSession: handler(accountSecurityService.revokeSession),
  revokeAllSessions: handler(accountSecurityService.revokeAllSessions),
};
