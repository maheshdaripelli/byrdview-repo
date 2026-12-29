/* global document, FormData, location */
if (location.pathname === "/access") {
  document.title = "Access — FreeByrd";
  const kicker = document.querySelector(".kicker");
  if (kicker) kicker.textContent = "Access";
}
const form = document.querySelector("form");
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = new FormData(form).get("store");
  const slug = String(name ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
  if (!slug) return;
  const root = location.pathname === "/access" ? "/access" : "/s";
  location.assign(`${root}/${slug}`);
});
