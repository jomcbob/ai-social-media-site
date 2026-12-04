const passport = require("passport")
const LocalStrategy = require("passport-local").Strategy
const bcrypt = require("bcryptjs")
const prisma = require("./prisma")

passport.use(
  new LocalStrategy(async (username, password, done) => {
    try {
      const user = await prisma.user.findUnique({
        where: { username: username.trim().toLowerCase() },
      })
      if (!user || !user.passwordHash) {
        return done(null, false, { message: "Incorrect username or password." })
      }
      const ok = await bcrypt.compare(password, user.passwordHash)
      if (!ok) {
        return done(null, false, { message: "Incorrect username or password." })
      }
      return done(null, user)
    } catch (err) {
      return done(err)
    }
  })
)

passport.serializeUser((user, done) => done(null, user.id))

passport.deserializeUser(async (id, done) => {
  try {
    const user = await prisma.user.findUnique({ where: { id } })
    done(null, user || false)
  } catch (err) {
    done(err)
  }
})

module.exports = passport
