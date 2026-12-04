const express = require("express")
const bcrypt = require("bcryptjs")
const crypto = require("crypto")
const { body, validationResult } = require("express-validator")
const passport = require("../lib/passport")
const prisma = require("../lib/prisma")
const { requireGuest } = require("../middleware/auth")
const { setFlash } = require("../lib/flash")

const router = express.Router()

router.get("/login", requireGuest, (req, res) => {
  res.render("auth/login", { title: "Sign in", error: null, username: "" })
})

router.post("/login", requireGuest, (req, res, next) => {
  passport.authenticate("local", (err, user, info) => {
    if (err) return next(err)
    if (!user) {
      return res.status(401).render("auth/login", {
        title: "Sign in",
        error: info?.message || "Sign in failed.",
        username: req.body.username || "",
      })
    }
    req.login(user, (loginErr) => {
      if (loginErr) return next(loginErr)
      res.redirect("/")
    })
  })(req, res, next)
})

router.get("/signup", requireGuest, (req, res) => {
  res.render("auth/signup", { title: "Create account", errors: [], values: {} })
})

const signupRules = [
  body("username")
    .trim()
    .toLowerCase()
    .isLength({ min: 3, max: 30 })
    .withMessage("Username must be 3–30 characters.")
    .matches(/^[a-z0-9_]+$/)
    .withMessage("Username may only contain letters, numbers and underscores."),
  body("displayName")
    .trim()
    .isLength({ min: 1, max: 50 })
    .withMessage("Display name is required (max 50 characters)."),
  body("email")
    .optional({ values: "falsy" })
    .trim()
    .isEmail()
    .withMessage("Enter a valid email or leave it blank.")
    .normalizeEmail(),
  body("password")
    .isLength({ min: 8 })
    .withMessage("Password must be at least 8 characters."),
  body("confirm")
    .custom((value, { req }) => value === req.body.password)
    .withMessage("Passwords do not match."),
]

router.post("/signup", requireGuest, signupRules, async (req, res, next) => {
  const values = {
    username: req.body.username,
    displayName: req.body.displayName,
    email: req.body.email,
  }
  const errors = validationResult(req)
    .array()
    .map((e) => e.msg)

  try {
    if (!errors.length) {
      const clash = await prisma.user.findFirst({
        where: {
          OR: [
            { username: req.body.username },
            ...(req.body.email ? [{ email: req.body.email }] : []),
          ],
        },
      })
      if (clash) errors.push("That username or email is already taken.")
    }
    if (errors.length) {
      return res
        .status(422)
        .render("auth/signup", { title: "Create account", errors, values })
    }

    const user = await prisma.user.create({
      data: {
        username: req.body.username,
        displayName: req.body.displayName,
        email: req.body.email || null,
        passwordHash: await bcrypt.hash(req.body.password, 10),
      },
    })
    req.login(user, (err) => {
      if (err) return next(err)
      setFlash(req, "success", "Welcome to Odin-Book!")
      res.redirect("/")
    })
  } catch (err) {
    next(err)
  }
})

// Guest sign-in: creates a throwaway account that follows a few active users
// so the feed isn't empty for recruiters poking around.
router.post("/guest", requireGuest, async (req, res, next) => {
  try {
    const suffix = crypto.randomBytes(4).toString("hex")
    const guest = await prisma.user.create({
      data: {
        username: `guest_${suffix}`,
        displayName: "Guest Visitor",
        bio: "Just looking around.",
        isGuest: true,
      },
    })

    const popular = await prisma.user.findMany({
      where: { isGuest: false },
      orderBy: { posts: { _count: "desc" } },
      take: 5,
      select: { id: true },
    })
    if (popular.length) {
      await prisma.follow.createMany({
        data: popular.map((u) => ({
          followerId: guest.id,
          followingId: u.id,
          status: "ACCEPTED",
        })),
      })
    }

    req.login(guest, (err) => {
      if (err) return next(err)
      setFlash(req, "info", "You're signed in as a guest. Have a look around!")
      res.redirect("/")
    })
  } catch (err) {
    next(err)
  }
})

router.post("/logout", (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err)
    req.session.destroy(() => res.redirect("/login"))
  })
})

module.exports = router
