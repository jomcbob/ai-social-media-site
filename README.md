# Odin-Book
My first time ever using an AI agent to make a project with me

A social media site (The Odin Project's final Node project): users, profiles, posts, follow requests, likes and comments.

**Stack:** Express · EJS · PostgreSQL · Prisma · Passport (local strategy) · express-session (stored in Postgres) · Gravatar · Faker

## Features

- Sign up / sign in with username + password (bcrypt-hashed). Every page except sign-in/sign-up requires authentication.
- **Guest sign-in**: one click creates a throwaway account that already follows a few active users.
- **Posts**: text plus an optional image URL. Every post shows content, author, likes and comments. Authors can delete their own posts.
- **Likes** (toggle) and **comments**. A comment can be deleted by its author or by the post's author.
- **Follow requests**: send, cancel, accept or decline. Only accepted follows put posts in your feed. Requests to guest accounts are accepted automatically, since guests can't sign back in to approve them.
- **Feed** (`/`): your posts plus posts from people you follow, newest first, paginated, with "people you may know" suggestions.
- **Users index** (`/users`): everyone, with search and Follow / Requested / Following buttons.
- **Profiles** (`/users/:username`): photo, bio, counts, follower/following lists, posts.
- **Edit profile** (`/settings`): display name, bio, email, profile photo URL. With no photo URL set, the avatar comes from Gravatar (using your email, or an identicon).

## Data model

```
User ─┬─< Post ─┬─< Comment >── User
      │         └─< Like    >── User
      └─< Follow (followerId, followingId, status PENDING|ACCEPTED) >── User
```

See `prisma/schema.prisma`.

## Running locally

```bash
npm install
cp .env.example .env         # set DATABASE_URL and SESSION_SECRET
npx prisma migrate dev       # create the tables
npm run seed                 # 30 fake users with posts, follows, comments, likes
npm run dev                  # http://localhost:3000
```

Every seeded account uses the password `password123`. Sign in as **`demo`**, or click "Continue as guest".

### Tests

The integration tests (`node:test` + supertest) **wipe** the database they're pointed at, so give them a separate one:

```bash
createdb odin_book_test
DATABASE_URL=postgresql://localhost/odin_book_test npx prisma migrate deploy
TEST_DATABASE_URL=postgresql://localhost/odin_book_test npm test
```

## Deploying (e.g. Render, Railway, Fly)

1. Provision a PostgreSQL database and set the `DATABASE_URL`, `SESSION_SECRET` (a long random string) and `NODE_ENV=production` env vars.
2. Build command: `npm install && npm run build` (runs `prisma generate` and `prisma migrate deploy`).
3. Start command: `npm start`.
4. Optional: run `npm run seed` once against the production DB to load demo data.

With `NODE_ENV=production`, session cookies are set to `secure` and Express trusts the proxy, which is what these hosts need.
