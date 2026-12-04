// Integration tests. Run against a throwaway database:
//   TEST_DATABASE_URL=postgresql://.../odin_book_test npm test
const { test, before, after } = require("node:test")
const assert = require("node:assert/strict")

if (!process.env.TEST_DATABASE_URL) {
  console.error("Set TEST_DATABASE_URL to run tests (it will be wiped).")
  process.exit(1)
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL

const request = require("supertest")
const app = require("../src/app")
const prisma = require("../src/lib/prisma")

async function signup(username) {
  const agent = request.agent(app)
  const res = await agent.post("/signup").type("form").send({
    username,
    displayName: username.toUpperCase(),
    password: "password123",
    confirm: "password123",
  })
  assert.equal(res.status, 302, `signup ${username} failed: ${res.text.slice(0, 300)}`)
  const user = await prisma.user.findUnique({ where: { username } })
  return { agent, user }
}

before(async () => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "Like", "Comment", "Post", "Follow", "User" RESTART IDENTITY CASCADE'
  )
})

after(async () => {
  await prisma.$disconnect()
  // connect-pg-simple keeps a pool open; exit explicitly.
  setImmediate(() => process.exit(0))
})

test("anonymous users are redirected to sign-in", async () => {
  for (const path of ["/", "/users", "/requests", "/settings", "/users/x"]) {
    const res = await request(app).get(path)
    assert.equal(res.status, 302, path)
    assert.equal(res.headers.location, "/login", path)
  }
  const login = await request(app).get("/login")
  assert.equal(login.status, 200)
})

test("signup validates input and rejects duplicates", async () => {
  const res = await request(app).post("/signup").type("form").send({
    username: "x", displayName: "", password: "short", confirm: "nope",
  })
  assert.equal(res.status, 422)
  assert.match(res.text, /Username must be 3/)
  await signup("dupe")
  const again = await request(app).post("/signup").type("form").send({
    username: "dupe", displayName: "D", password: "password123", confirm: "password123",
  })
  assert.equal(again.status, 422)
  assert.match(again.text, /already taken/)
})

test("login works with correct password only", async () => {
  await signup("logan")
  const bad = await request(app).post("/login").type("form").send({ username: "logan", password: "wrongpass" })
  assert.equal(bad.status, 401)
  const agent = request.agent(app)
  const good = await agent.post("/login").type("form").send({ username: "LOGAN", password: "password123" })
  assert.equal(good.status, 302)
  assert.equal((await agent.get("/")).status, 200)
  await agent.post("/logout")
  assert.equal((await agent.get("/")).status, 302)
})

test("follow requests, feed visibility, likes and comments", async () => {
  const alice = await signup("alice")
  const bob = await signup("bob")

  await bob.agent.post("/posts").type("form").send({ content: "Bob's secret post" })
  const post = await prisma.post.findFirst({ where: { authorId: bob.user.id } })
  assert.ok(post)

  // Not following yet: bob's post isn't in alice's feed.
  assert.doesNotMatch((await alice.agent.get("/")).text, /Bob&#39;s secret post/)

  // Users index shows a Follow button for bob.
  const usersPage = await alice.agent.get("/users")
  assert.match(usersPage.text, new RegExp(`/users/${bob.user.id}/follow`))

  // Send request -> pending; still not in feed; index shows "Requested".
  await alice.agent.post(`/users/${bob.user.id}/follow`)
  const pending = await prisma.follow.findUnique({
    where: { followerId_followingId: { followerId: alice.user.id, followingId: bob.user.id } },
  })
  assert.equal(pending.status, "PENDING")
  assert.match((await alice.agent.get("/users")).text, /Requested/)
  assert.doesNotMatch((await alice.agent.get("/")).text, /Bob&#39;s secret post/)

  // Alice cannot accept her own outgoing request on bob's behalf.
  await alice.agent.post(`/requests/${alice.user.id}/accept`)
  assert.equal((await prisma.follow.findFirst({ where: { followerId: alice.user.id } })).status, "PENDING")

  // Bob sees and accepts it.
  assert.match((await bob.agent.get("/requests")).text, /ALICE/)
  await bob.agent.post(`/requests/${alice.user.id}/accept`)
  assert.match((await alice.agent.get("/")).text, /Bob&#39;s secret post/)

  // Like toggles.
  await alice.agent.post(`/posts/${post.id}/like`)
  assert.equal(await prisma.like.count({ where: { postId: post.id } }), 1)
  await alice.agent.post(`/posts/${post.id}/like`)
  assert.equal(await prisma.like.count({ where: { postId: post.id } }), 0)
  await alice.agent.post(`/posts/${post.id}/like`)

  // In-page (fetch) toggle returns JSON instead of redirecting.
  const off = await alice.agent.post(`/posts/${post.id}/like`).set("X-Requested-With", "fetch")
  assert.equal(off.status, 200)
  assert.deepEqual(off.body, { liked: false, likeCount: 0 })
  const on = await alice.agent.post(`/posts/${post.id}/like`).set("X-Requested-With", "fetch")
  assert.deepEqual(on.body, { liked: true, likeCount: 1 })

  // Comment shows on post page along with author and like count.
  await alice.agent.post(`/posts/${post.id}/comments`).type("form").send({ content: "Nice one!" })
  const show = await alice.agent.get(`/posts/${post.id}`)
  assert.match(show.text, /Nice one!/)
  assert.match(show.text, /1 like\b/)
  assert.match(show.text, /BOB/)

  // Alice can't delete bob's post; bob can delete alice's comment on his post.
  const forbidden = await alice.agent.post(`/posts/${post.id}/delete`)
  assert.equal(forbidden.status, 403)
  const comment = await prisma.comment.findFirst({ where: { postId: post.id } })
  await bob.agent.post(`/comments/${comment.id}/delete`)
  assert.equal(await prisma.comment.count({ where: { postId: post.id } }), 0)

  // Unfollow removes from feed.
  await alice.agent.post(`/users/${bob.user.id}/unfollow`)
  assert.doesNotMatch((await alice.agent.get("/")).text, /Bob&#39;s secret post/)
})

test("profile page and settings update", async () => {
  const carol = await signup("carol")
  await carol.agent.post("/posts").type("form").send({ content: "hello <script>x</script>" })
  const profile = await carol.agent.get("/users/carol")
  assert.equal(profile.status, 200)
  assert.match(profile.text, /gravatar\.com\/avatar\//)
  assert.match(profile.text, /hello &lt;script&gt;/)

  const bad = await carol.agent.post("/settings").type("form").send({ displayName: "C", bio: "", avatarUrl: "javascript:alert(1)" })
  assert.equal(bad.status, 422)

  await carol.agent.post("/settings").type("form").send({
    displayName: "Carol C", bio: "Hi there", avatarUrl: "https://example.com/me.png", email: "",
  })
  const updated = await carol.agent.get("/users/carol")
  assert.match(updated.text, /Carol C/)
  assert.match(updated.text, /https:\/\/example\.com\/me\.png/)
})

test("guest sign-in creates a guest and lands on the feed", async () => {
  const agent = request.agent(app)
  const res = await agent.post("/guest")
  assert.equal(res.status, 302)
  assert.equal(res.headers.location, "/")
  const home = await agent.get("/")
  assert.equal(home.status, 200)
  assert.match(home.text, /Guest Visitor/)
})

test("unknown pages 404", async () => {
  const { agent } = await signup("dave")
  assert.equal((await agent.get("/users/nobody_here")).status, 404)
  assert.equal((await agent.get("/posts/999999")).status, 404)
})
