const express = require("express")
const { body, validationResult } = require("express-validator")
const prisma = require("../lib/prisma")
const { postInclude, shapePost } = require("../lib/postQuery")
const { setFlash } = require("../lib/flash")

const router = express.Router()

const PAGE_SIZE = 20

function backTo(req, fallback = "/") {
  const ref = req.get("Referer")
  if (!ref) return fallback
  try {
    const url = new URL(ref)
    return url.host === req.get("host") ? url.pathname + url.search : fallback
  } catch {
    return fallback
  }
}

const postRules = [
  body("content")
    .trim()
    .isLength({ min: 1, max: 1000 })
    .withMessage("Posts must be 1–1000 characters."),
  body("imageUrl")
    .optional({ values: "falsy" })
    .trim()
    .isURL({ protocols: ["http", "https"], require_protocol: true })
    .withMessage("Image must be a valid http(s) URL."),
]

// Feed: current user's posts + posts from users they follow (accepted only).
router.get("/", async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1)
    const following = await prisma.follow.findMany({
      where: { followerId: req.user.id, status: "ACCEPTED" },
      select: { followingId: true },
    })
    const authorIds = [req.user.id, ...following.map((f) => f.followingId)]

    const posts = await prisma.post.findMany({
      where: { authorId: { in: authorIds } },
      include: postInclude(req.user.id),
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE + 1,
    })
    const hasMore = posts.length > PAGE_SIZE

    const suggestions = await prisma.user.findMany({
      where: {
        id: { notIn: authorIds },
        isGuest: false,
        followers: { none: { followerId: req.user.id } },
      },
      take: 5,
      orderBy: { followers: { _count: "desc" } },
    })

    res.render("posts/feed", {
      title: "Home",
      posts: posts.slice(0, PAGE_SIZE).map(shapePost),
      page,
      hasMore,
      suggestions,
      errors: [],
      values: {},
    })
  } catch (err) {
    next(err)
  }
})

router.post("/posts", postRules, async (req, res, next) => {
  try {
    const errors = validationResult(req).array().map((e) => e.msg)
    if (errors.length) {
      setFlash(req, "error", errors.join(" "))
      return res.redirect(backTo(req))
    }
    await prisma.post.create({
      data: {
        content: req.body.content,
        imageUrl: req.body.imageUrl || null,
        authorId: req.user.id,
      },
    })
    res.redirect(backTo(req))
  } catch (err) {
    next(err)
  }
})

router.get("/posts/:id", async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10)
    if (!id) return next()
    const post = await prisma.post.findUnique({
      where: { id },
      include: postInclude(req.user.id),
    })
    if (!post) return next()
    res.render("posts/show", {
      title: `${post.author.displayName}'s post`,
      post: shapePost(post),
    })
  } catch (err) {
    next(err)
  }
})

router.post("/posts/:id/delete", async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10)
    const { count } = await prisma.post.deleteMany({
      where: { id, authorId: req.user.id },
    })
    if (!count) return res.status(403).send("Forbidden")
    setFlash(req, "success", "Post deleted.")
    const back = backTo(req)
    res.redirect(back.startsWith(`/posts/${id}`) ? "/" : back)
  } catch (err) {
    next(err)
  }
})

// Toggle like.
router.post("/posts/:id/like", async (req, res, next) => {
  try {
    const postId = parseInt(req.params.id, 10)
    const key = { userId_postId: { userId: req.user.id, postId } }
    const existing = await prisma.like.findUnique({ where: key })
    if (existing) {
      await prisma.like.delete({ where: key })
    } else {
      const post = await prisma.post.findUnique({ where: { id: postId } })
      if (!post) return next()
      await prisma.like.create({ data: { userId: req.user.id, postId } })
    }
    // In-page toggle (public/app.js) gets JSON so the page doesn't reload.
    if (req.get("X-Requested-With") === "fetch") {
      const likeCount = await prisma.like.count({ where: { postId } })
      return res.json({ liked: !existing, likeCount })
    }
    res.redirect(backTo(req) + `#post-${postId}`)
  } catch (err) {
    next(err)
  }
})

router.post(
  "/posts/:id/comments",
  body("content")
    .trim()
    .isLength({ min: 1, max: 500 })
    .withMessage("Comments must be 1–500 characters."),
  async (req, res, next) => {
    try {
      const postId = parseInt(req.params.id, 10)
      const errors = validationResult(req).array().map((e) => e.msg)
      if (errors.length) {
        setFlash(req, "error", errors.join(" "))
        return res.redirect(backTo(req))
      }
      const post = await prisma.post.findUnique({ where: { id: postId } })
      if (!post) return next()
      await prisma.comment.create({
        data: { content: req.body.content, postId, authorId: req.user.id },
      })
      res.redirect(backTo(req) + `#post-${postId}`)
    } catch (err) {
      next(err)
    }
  }
)

router.post("/comments/:id/delete", async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10)
    const comment = await prisma.comment.findUnique({
      where: { id },
      include: { post: { select: { authorId: true } } },
    })
    if (!comment) return next()
    // Comment author or the post's author may delete.
    if (comment.authorId !== req.user.id && comment.post.authorId !== req.user.id) {
      return res.status(403).send("Forbidden")
    }
    await prisma.comment.delete({ where: { id } })
    res.redirect(backTo(req) + `#post-${comment.postId}`)
  } catch (err) {
    next(err)
  }
})

module.exports = router
module.exports.backTo = backTo
