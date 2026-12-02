import { invoke } from "@tauri-apps/api/core";
import type { Obj } from "./store";
const colors = ["red", "green", "blue", "yellow", "magenta", "cyan"],
  shapes = ["circle", "square", "triangle"];
function challenge() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 256, 256);
  const answer: string[] = [];
  for (let i = 0; i < 4; i++) {
    const random = crypto.getRandomValues(new Uint32Array(2)),
      color = colors[random[0] % colors.length],
      shape = shapes[random[1] % 3],
      x = 64 + (i % 2) * 128,
      y = 64 + Math.floor(i / 2) * 128;
    ctx.fillStyle = color;
    ctx.beginPath();
    if (shape === "circle") ctx.arc(x, y, 38, 0, Math.PI * 2);
    else if (shape === "square") ctx.rect(x - 38, y - 38, 76, 76);
    else {
      ctx.moveTo(x, y - 38);
      ctx.lineTo(x - 38, y + 38);
      ctx.lineTo(x + 38, y + 38);
      ctx.closePath();
    }
    ctx.fill();
    answer.push(color + " " + shape);
  }
  return { answer, image: canvas.toDataURL("image/png") };
}
export async function probe(provider: Obj, id: string, entry: Obj) {
  const settings = {
    ...provider.settings,
    ...entry.settings,
    headers: {
      ...provider.settings?.headers,
      ...provider.headers,
      ...entry.settings?.headers,
      ...entry.headers,
    },
  };
  for (let i = 0; i < 2; i++) {
    const { answer, image } = challenge();
    const response = await invoke<string>("vision_response", {
      settings,
      model: entry.modelID ?? id,
      image,
    });
    const text = response
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    const actual = JSON.parse(text);
    if (
      !Array.isArray(actual) ||
      actual.length !== 4 ||
      !answer.every((a, k) => a === String(actual[k]).trim().toLowerCase())
    )
      throw Error("Image support undetermined");
  }
}
