import { mkdir, cp } from "node:fs/promises";
// Publish only presentation deliverables, never working notes, credentials or logs.
await mkdir("web/show", { recursive: true });
for (const name of [
  "index.html",
  "slides",
  "pdf/Mealtime.pdf",
  "Mealtime-demo.mp4",
  "Mealtime-pitch.pdf",
]) {
  await cp("output/" + name, "web/show/" + name, { recursive: true });
}
