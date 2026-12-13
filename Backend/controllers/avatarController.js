/** Thin HTTP layer for profile pictures. */
const { handler } = require("../utils/controllerHelpers");
const { requestContext } = require("../services/auditService");
const avatarService = require("../services/avatarService");

module.exports = {
  /** POST /api/avatars/me — multipart `file`. */
  upload: handler(avatarService.uploadOwnAvatar),

  /** GET /api/avatars/me — `{ avatar: url | null }` for the caller. */
  me: handler(avatarService.getOwnAvatar),

  /** DELETE /api/avatars/me */
  remove: handler(avatarService.removeOwnAvatar),

  /**
   * GET /api/avatars/:userId — the image itself.
   *
   * Writes to `res` directly: `handler` always answers JSON.
   */
  get: async (req, res, next) => {
    try {
      const result = await avatarService.getAvatar({
        params: req.params || {},
        user: req.user,
        actorId: req.user ? req.user.id : null,
        context: requestContext(req),
        req,
      });

      if (result.notModified) {
        res.status(304).setHeader("ETag", result.etag).end();
        return;
      }

      res.setHeader("Content-Type", result.mimeType);
      res.setHeader("ETag", result.etag);
      // Private but cacheable: an avatar changes rarely and is requested by
      // every list that renders a person.
      res.setHeader("Cache-Control", "private, max-age=300, must-revalidate");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Length", String(result.bytes.length));
      res.status(200).send(result.bytes);
    } catch (err) {
      next(err);
    }
  },
};
