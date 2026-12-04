function requireAuth(req, res, next) {
  if (req.isAuthenticated()) return next()
  return res.redirect("/login")
}

function requireGuest(req, res, next) {
  if (!req.isAuthenticated()) return next()
  return res.redirect("/")
}

module.exports = { requireAuth, requireGuest }
