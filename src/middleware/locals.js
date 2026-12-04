const { avatarFor } = require("../lib/avatar")
const prisma = require("../lib/prisma")

function timeAgo(date) {
  const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000)
  const units = [
    ["y", 31536000],
    ["mo", 2592000],
    ["d", 86400],
    ["h", 3600],
    ["m", 60],
  ]
  for (const [label, size] of units) {
    if (seconds >= size) return `${Math.floor(seconds / size)}${label}`
  }
  return "now"
}

async function locals(req, res, next) {
  res.locals.currentUser = req.user || null
  res.locals.avatarFor = avatarFor
  res.locals.timeAgo = timeAgo
  res.locals.path = req.path
  res.locals.flash = req.session.flash || null
  delete req.session.flash
  res.locals.pendingRequestCount = 0
  if (req.user) {
    try {
      res.locals.pendingRequestCount = await prisma.follow.count({
        where: { followingId: req.user.id, status: "PENDING" },
      })
    } catch (err) {
      return next(err)
    }
  }
  next()
}

module.exports = locals
