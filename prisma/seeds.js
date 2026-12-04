require("dotenv").config({ quiet: true })
const { faker } = require("@faker-js/faker")
const bcrypt = require("bcryptjs")
const { PrismaClient } = require("@prisma/client")

const prisma = new PrismaClient()

const USER_COUNT = 30
const DEMO_PASSWORD = "password123"

function pick(arr, n) {
  return faker.helpers.arrayElements(arr, n)
}

async function main() {
  console.log("Clearing existing data…")
  await prisma.like.deleteMany()
  await prisma.comment.deleteMany()
  await prisma.post.deleteMany()
  await prisma.follow.deleteMany()
  await prisma.user.deleteMany()

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10)

  console.log(`Creating ${USER_COUNT} users…`)
  const users = []
  // A predictable demo account plus random users.
  users.push(
    await prisma.user.create({
      data: {
        username: "demo",
        displayName: "Demo User",
        email: "demo@example.com",
        bio: "The account you can log in with. Password: password123",
        passwordHash,
      },
    })
  )
  const usedNames = new Set(["demo"])
  while (users.length < USER_COUNT) {
    const first = faker.person.firstName()
    const last = faker.person.lastName()
    const username = faker.internet
      .username({ firstName: first, lastName: last })
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_")
      .slice(0, 30)
    if (usedNames.has(username) || username.length < 3) continue
    usedNames.add(username)
    users.push(
      await prisma.user.create({
        data: {
          username,
          displayName: `${first} ${last}`,
          email: faker.internet.email({ firstName: first, lastName: last, provider: "example.com" }).toLowerCase(),
          bio: faker.person.bio(),
          // Faker's own made-up portraits (not real people's accounts);
          // the rest fall back to Gravatar identicons.
          avatarUrl: faker.datatype.boolean(0.7) ? faker.image.personPortrait() : null,
          passwordHash,
        },
      })
    )
  }

  console.log("Creating follows…")
  const follows = []
  for (const user of users) {
    const others = users.filter((u) => u.id !== user.id)
    for (const target of pick(others, faker.number.int({ min: 4, max: 12 }))) {
      follows.push({
        followerId: user.id,
        followingId: target.id,
        status: faker.datatype.boolean(0.85) ? "ACCEPTED" : "PENDING",
        createdAt: faker.date.recent({ days: 60 }),
      })
    }
  }
  await prisma.follow.createMany({ data: follows, skipDuplicates: true })

  console.log("Creating posts…")
  const posts = []
  for (const user of users) {
    const n = faker.number.int({ min: 2, max: 8 })
    for (let i = 0; i < n; i++) {
      const withImage = faker.datatype.boolean(0.25)
      posts.push(
        await prisma.post.create({
          data: {
            authorId: user.id,
            content: faker.helpers.arrayElement([
              faker.lorem.sentence({ min: 6, max: 18 }),
              faker.lorem.paragraph({ min: 1, max: 3 }),
              `${faker.hacker.phrase()} ${faker.helpers.arrayElement(["🚀", "😅", "🔥", "💡", ""])}`,
              faker.company.catchPhrase() + ".",
            ]),
            imageUrl: withImage
              ? `https://picsum.photos/seed/${faker.string.alphanumeric(8)}/800/500`
              : null,
            createdAt: faker.date.recent({ days: 30 }),
          },
        })
      )
    }
  }

  console.log("Creating comments and likes…")
  const comments = []
  const likes = []
  for (const post of posts) {
    for (const commenter of pick(users, faker.number.int({ min: 0, max: 4 }))) {
      comments.push({
        postId: post.id,
        authorId: commenter.id,
        content: faker.lorem.sentence({ min: 3, max: 14 }),
        createdAt: faker.date.between({ from: post.createdAt, to: new Date() }),
      })
    }
    for (const liker of pick(users, faker.number.int({ min: 0, max: 15 }))) {
      likes.push({ postId: post.id, userId: liker.id })
    }
  }
  await prisma.comment.createMany({ data: comments })
  await prisma.like.createMany({ data: likes, skipDuplicates: true })

  console.log(
    `Done: ${users.length} users, ${follows.length} follows, ${posts.length} posts, ${comments.length} comments, ${likes.length} likes.`
  )
  console.log(`Log in as "demo" / "${DEMO_PASSWORD}" (all seeded users share this password).`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
