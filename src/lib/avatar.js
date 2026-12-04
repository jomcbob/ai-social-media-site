const crypto = require("crypto")

// Gravatar fallback: hash the email if we have one, otherwise the username,
// and use the "identicon" default so every user gets a unique picture.
function gravatarUrl(seed, size = 200) {
  const hash = crypto
    .createHash("md5")
    .update(String(seed).trim().toLowerCase())
    .digest("hex")
  return `https://www.gravatar.com/avatar/${hash}?d=identicon&s=${size}`
}

function avatarFor(user, size = 200) {
  if (!user) return gravatarUrl("unknown", size)
  return user.avatarUrl || gravatarUrl(user.email || user.username, size)
}

module.exports = { gravatarUrl, avatarFor }
