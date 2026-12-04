require("dotenv").config({ quiet: true })
const path = require("path")
const express = require("express")
const session = require("express-session")
const PgSession = require("connect-pg-simple")(session)
const passport = require("./lib/passport")
const locals = require("./middleware/locals")
const { requireAuth } = require("./middleware/auth")

const app = express()

app.set("views", path.join(__dirname, "..", "views"))
app.set("view engine", "ejs")
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1)

app.use(express.static(path.join(__dirname, "..", "public")))
app.use(express.urlencoded({ extended: false }))

app.use(
  session({
    store: new PgSession({
      conString: process.env.DATABASE_URL,
      createTableIfMissing: true,
    }),
    secret: process.env.SESSION_SECRET || "dev-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 1000 * 60 * 60 * 24 * 14,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
  })
)
app.use(passport.session())
app.use(locals)

// Public routes (sign in / sign up / guest).
app.use(require("./routes/auth"))

// Everything below requires sign-in.
app.use(requireAuth)
app.use(require("./routes/posts"))
app.use(require("./routes/users"))

app.use((req, res) => {
  res.status(404).render("error", { title: "Not found", status: 404, message: "That page doesn't exist." })
})

 
app.use((err, req, res, next) => {
  console.error(err)
  res.status(500).render("error", { title: "Error", status: 500, message: "Something went wrong." })
})

module.exports = app
