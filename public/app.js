// Toggle likes in place so the page doesn't reload and jump.
// Without JS, the form still submits normally.
document.addEventListener("submit", async (event) => {
  const form = event.target.closest(".like-form")
  if (!form) return
  event.preventDefault()

  const button = form.querySelector(".like-btn")
  if (button.disabled) return
  button.disabled = true

  try {
    const res = await fetch(form.action, {
      method: "POST",
      headers: { "X-Requested-With": "fetch", Accept: "application/json" },
    })
    if (!res.ok || !res.headers.get("content-type")?.includes("json")) {
      throw new Error(`Unexpected response ${res.status}`)
    }
    const { liked, likeCount } = await res.json()
    button.classList.toggle("liked", liked)
    button.setAttribute("aria-pressed", String(liked))
    button.innerHTML = ""
    const heart = document.createElement("span")
    heart.className = "heart"
    heart.textContent = liked ? "♥" : "♡"
    button.append(heart, ` ${likeCount} ${likeCount === 1 ? "like" : "likes"}`)
  } catch {
    // Session expired or network error: fall back to a normal submit.
    form.submit()
  } finally {
    button.disabled = false
  }
})
