const express = require("express")
const { body, validationResult } = require("express-validator")
const prisma = require("../lib/prisma")
const { postInclude, shapePost } = require("../lib/postQuery")
const { setFlash } = require("../lib/flash")
const { backTo } = require("./posts")

const router = express.Router()

// Map of targetUserId -> "PENDING" | "ACCEPTED" for follows the viewer sent.
async function outgoingStatusMap(viewerId) {
  const rows = await prisma.follow.findMany({
    where: { followerId: viewerId },
    select: { followingId: true, status: true },
  })
  return Object.fromEntries(rows.map((r) => [r.followingId, r.status]))
}

router.get("/users", async (req, res, next) => {
  try {
    const q = (req.query.q || "").trim()
    const where = q
      ? {
          OR: [
            { username: { contains: q, mode: "insensitive" } },
            { displayName: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}
    const [users, statusMap] = await Promise.all([
      prisma.user.findMany({
        where: { ...where, NOT: { id: req.user.id } },
        orderBy: [{ isGuest: "asc" }, { displayName: "asc" }],
        include: {
          _count: {
            select: {
              posts: true,
              followers: { where: { status: "ACCEPTED" } },
            },
          },
        },
        take: 200,
      }),
      outgoingStatusMap(req.user.id),
    ])
    res.render("users/index", { title: "People", users, statusMap, q })
  } catch (err) {
    next(err)
  }
})

router.get("/users/:username", async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { username: req.params.username.toLowerCase() },
      include: {
        _count: {
          select: {
            posts: true,
            followers: { where: { status: "ACCEPTED" } },
            following: { where: { status: "ACCEPTED" } },
          },
        },
      },
    })
    if (!user) return next()

    const [posts, relation] = await Promise.all([
      prisma.post.findMany({
        where: { authorId: user.id },
        include: postInclude(req.user.id),
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.follow.findUnique({
        where: {
          followerId_followingId: { followerId: req.user.id, followingId: user.id },
        },
      }),
    ])

    res.render("users/show", {
      title: user.displayName,
      profile: user,
      posts: posts.map(shapePost),
      followStatus: relation?.status || null,
      isSelf: user.id === req.user.id,
    })
  } catch (err) {
    next(err)
  }
})

router.get("/users/:username/:list(followers|following)", async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { username: req.params.username.toLowerCase() },
    })
    if (!user) return next()
    const isFollowers = req.params.list === "followers"
    const rows = await prisma.follow.findMany({
      where: isFollowers
        ? { followingId: user.id, status: "ACCEPTED" }
        : { followerId: user.id, status: "ACCEPTED" },
      include: { follower: true, following: true },
      orderBy: { createdAt: "desc" },
    })
    const users = rows.map((r) => (isFollowers ? r.follower : r.following))
    res.render("users/list", {
      title: `${user.displayName} · ${isFollowers ? "Followers" : "Following"}`,
      profile: user,
      users,
      heading: isFollowers ? "Followers" : "Following",
      statusMap: await outgoingStatusMap(req.user.id),
    })
  } catch (err) {
    next(err)
  }
})

// Send a follow request.
router.post("/users/:id/follow", async (req, res, next) => {
  try {
    const followingId = parseInt(req.params.id, 10)
    if (!followingId || followingId === req.user.id) {
      return res.redirect(backTo(req, "/users"))
    }
    const target = await prisma.user.findUnique({ where: { id: followingId } })
    if (!target) return next()
    await prisma.follow.upsert({
      where: {
        followerId_followingId: { followerId: req.user.id, followingId },
      },
      update: {},
      // Guest accounts can't log back in to approve requests, so auto-accept.
      create: {
        followerId: req.user.id,
        followingId,
        status: target.isGuest ? "ACCEPTED" : "PENDING",
      },
    })
    setFlash(
      req,
      "success",
      target.isGuest
        ? `You're now following ${target.displayName}.`
        : `Follow request sent to ${target.displayName}.`
    )
    res.redirect(backTo(req, "/users"))
  } catch (err) {
    next(err)
  }
})

// Unfollow or cancel a pending request.
router.post("/users/:id/unfollow", async (req, res, next) => {
  try {
    const followingId = parseInt(req.params.id, 10)
    await prisma.follow.deleteMany({
      where: { followerId: req.user.id, followingId },
    })
    res.redirect(backTo(req, "/users"))
  } catch (err) {
    next(err)
  }
})

router.get("/requests", async (req, res, next) => {
  try {
    const [incoming, outgoing] = await Promise.all([
      prisma.follow.findMany({
        where: { followingId: req.user.id, status: "PENDING" },
        include: { follower: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.follow.findMany({
        where: { followerId: req.user.id, status: "PENDING" },
        include: { following: true },
        orderBy: { createdAt: "desc" },
      }),
    ])
    res.render("users/requests", { title: "Follow requests", incoming, outgoing })
  } catch (err) {
    next(err)
  }
})

router.post("/requests/:followerId/:action(accept|decline)", async (req, res, next) => {
  try {
    const followerId = parseInt(req.params.followerId, 10)
    const where = { followerId, followingId: req.user.id, status: "PENDING" }
    if (req.params.action === "accept") {
      await prisma.follow.updateMany({ where, data: { status: "ACCEPTED" } })
    } else {
      await prisma.follow.deleteMany({ where })
    }
    res.redirect("/requests")
  } catch (err) {
    next(err)
  }
})

// Remove someone who follows you.
router.post("/followers/:followerId/remove", async (req, res, next) => {
  try {
    await prisma.follow.deleteMany({
      where: {
        followerId: parseInt(req.params.followerId, 10),
        followingId: req.user.id,
      },
    })
    res.redirect(backTo(req))
  } catch (err) {
    next(err)
  }
})

router.get("/settings", (req, res) => {
  res.render("users/settings", { title: "Edit profile", errors: [], values: req.user })
})

router.post(
  "/settings",
  [
    body("displayName")
      .trim()
      .isLength({ min: 1, max: 50 })
      .withMessage("Display name is required (max 50 characters)."),
    body("bio").trim().isLength({ max: 280 }).withMessage("Bio max is 280 characters."),
    body("avatarUrl")
      .optional({ values: "falsy" })
      .trim()
      .isURL({ protocols: ["http", "https"], require_protocol: true })
      .withMessage("Profile photo must be a valid http(s) URL."),
    body("email")
      .optional({ values: "falsy" })
      .trim()
      .isEmail()
      .withMessage("Enter a valid email or leave it blank.")
      .normalizeEmail(),
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req).array().map((e) => e.msg)
      const email = req.body.email || null
      if (!errors.length && email) {
        const clash = await prisma.user.findFirst({
          where: { email, NOT: { id: req.user.id } },
        })
        if (clash) errors.push("That email is already in use.")
      }
      if (errors.length) {
        return res.status(422).render("users/settings", {
          title: "Edit profile",
          errors,
          values: { ...req.user, ...req.body },
        })
      }
      await prisma.user.update({
        where: { id: req.user.id },
        data: {
          displayName: req.body.displayName,
          bio: req.body.bio,
          avatarUrl: req.body.avatarUrl || null,
          email,
        },
      })
      setFlash(req, "success", "Profile updated.")
      res.redirect(`/users/${req.user.username}`)
    } catch (err) {
      next(err)
    }
  }
)

module.exports = router
