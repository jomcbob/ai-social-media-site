// Shared Prisma include + shaping for posts so every post view shows
// content, author, comments and likes consistently.
const postInclude = (viewerId) => ({
  author: true,
  comments: {
    include: { author: true },
    orderBy: { createdAt: "asc" },
  },
  likes: { where: { userId: viewerId }, select: { userId: true } },
  _count: { select: { likes: true, comments: true } },
})

function shapePost(post) {
  const { likes, _count, ...rest } = post
  return {
    ...rest,
    likeCount: _count.likes,
    commentCount: _count.comments,
    likedByViewer: likes.length > 0,
  }
}

module.exports = { postInclude, shapePost }
