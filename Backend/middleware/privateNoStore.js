module.exports = function privateNoStore(req, res, next) {
  res.set("Cache-Control", "private, no-store");
  next();
};
