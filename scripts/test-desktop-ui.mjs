import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const p = await browser.newPage({
    viewport: { width: 700, height: 600 },
    colorScheme: "dark",
    locale: "ru",
  });
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  await p.addInitScript(() => {
    localStorage.setItem("language", "ru");
    let config = {
        providers: {
          local: {
            settings: { baseURL: "http://localhost:1234/v1" },
            models: {
              alpha: {
                name: "Alpha",
                settings: { extension: 9 },
                limit: { context: 16384, output: 512 },
              },
            },
          },
        },
        agents: {},
        shell: "zsh",
      },
      doc = {
        path: "/fixture/opencode.jsonc",
        text: "// keep\n" + JSON.stringify(config),
      };
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        switch (cmd) {
          case "document":
            return args.kind === "config"
              ? { ...doc }
              : { path: "/fixture/" + args.kind, text: "{}" };
          case "save_document":
            if (doc.text !== args.original) throw Error("Conflict");
            doc.text = args.text;
            window.saved = JSON.parse(doc.text.replace("// keep", ""));
            return { ...doc };
          case "discover":
            return {
              server: "fixture",
              models: [
                {
                  id: "alpha",
                  entry: { limit: { context: 131072, output: 8192 } },
                },
                { id: "beta", entry: {} },
              ],
            };
          case "workspaces":
            return [
              {
                id: "old",
                path: "/old",
                exists: false,
                tree: false,
                sessions: 1,
                can_remove: false,
              },
            ];
          case "connected_models":
            return ["local/alpha"];
          case "model_catalog":
            return {};
          case "release":
            return { tag: "v0.8.1", available: false };
          default:
            throw Error(cmd);
        }
      },
    };
  });
  await p.goto(server.resolvedUrls.local[0]);
  const nav = p.locator("nav");
  for (const width of [700, 820, 1080]) {
    await p.setViewportSize({ width, height: 700 });
    const values = await nav.locator("button span").evaluateAll((nodes) =>
      nodes.map((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return [
          el.textContent,
          r.getClientRects().length,
          el.getBoundingClientRect().right <=
            el.parentElement.getBoundingClientRect().right,
        ];
      }),
    );
    assert.deepEqual(
      values.map((x) => x[0]),
      ["Провайдеры", "Проекты", "Агенты", "MCP", "Настройки"],
    );
    assert.ok(values.every((x) => x[1] === 1 && x[2]));
  }
  await p.setViewportSize({ width: 700, height: 650 });
  await p.getByRole("button", { name: "Проверить сервер" }).click();
  await p.getByRole("button", { name: "Настроить модель beta" }).waitFor();
  assert.equal(
    await p.locator(".model-row").first().getByRole("button").count(),
    1,
  );
  await p.getByRole("button", { name: "Настроить модель alpha" }).click();
  const d = p.locator("dialog[open]").last();
  const checkbox = d.getByRole("checkbox", { name: "Показывать в OpenCode" });
  const action = d.getByRole("button", { name: "Узнать у сервера" });
  for (const height of [460, 650]) {
    await p.setViewportSize({ width: 700, height });
    const buttonBox = await action.boundingBox();
    const labelBox = await checkbox.locator("..").boundingBox();
    assert.ok(labelBox.y - buttonBox.y - buttonBox.height >= 12);
    assert.ok(labelBox.height >= 32);
    const footer = d.locator("footer");
    const before = await footer.boundingBox();
    await d.locator(".model-scroll").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    assert.deepEqual(await footer.boundingBox(), before);
    assert.ok(before.y >= 0 && before.y + before.height <= height);
    await d.locator(".model-scroll").evaluate((el) => {
      el.scrollTop = 0;
    });
  }
  await checkbox.locator("..").click();
  assert.equal(await checkbox.isChecked(), false);
  await checkbox.focus();
  await checkbox.press("Space");
  assert.equal(await checkbox.isChecked(), true);
  const preset = d.getByLabel("Шаблон контекста");
  assert.equal(await preset.locator("option").count(), 12);
  await preset.selectOption(String(384 * 1024));
  assert.equal(
    await d.getByLabel("Размер контекста в токенах").inputValue(),
    "393216",
  );
  await d.getByRole("button", { name: "Узнать у сервера" }).click();
  await p.waitForFunction(
    () =>
      document.querySelector("dialog input[type=number]").value === "131072",
  );
  await d.getByRole("tab", { name: "Поведение" }).click();
  await d
    .getByLabel("Шаблон поведения")
    .selectOption({ label: "Короткие ответы" });
  assert.equal(
    await d.getByLabel("Максимум токенов ответа", { exact: true }).inputValue(),
    "2048",
  );
  await d
    .getByLabel("Шаблон поведения")
    .selectOption({ label: "Код и правки" });
  assert.equal(
    await d.getByLabel("Максимум токенов ответа", { exact: true }).inputValue(),
    "",
  );
  await d.getByLabel("Температура", { exact: true }).fill("0.42");
  await d.getByRole("button", { name: "Применить" }).click();
  await p.getByRole("button", { name: "Сохранить", exact: true }).click();
  await p.waitForFunction(
    () =>
      window.saved?.providers.local.models.alpha.settings.temperature === 0.42,
  );
  assert.deepEqual(
    await p.evaluate(() => window.saved.providers.local.models.alpha.limit),
    { context: 131072, output: 512 },
  );
  assert.equal(
    await p.evaluate(
      () => window.saved.providers.local.models.alpha.settings.extension,
    ),
    9,
  );
  await nav.getByText("Настройки").click();
  await p.getByRole("searchbox").fill("shell");
  await p.getByLabel("Командная оболочка", { exact: true }).fill("fish");
  await nav.getByText("MCP").click();
  await p.getByRole("button", { name: "Каталог" }).click();
  await p.getByRole("button", { name: "Настроить…" }).first().click();
  await p.getByRole("button", { name: "Применить" }).click();
  await p.getByRole("button", { name: "Сохранить", exact: true }).click();
  await p.waitForFunction(() => window.saved.mcp?.servers?.context7);
  assert.equal(await p.evaluate(() => window.saved.shell), "zsh");
  await nav.getByText("Настройки").click();
  await p.getByRole("searchbox").fill("shell");
  assert.equal(
    await p.getByLabel("Командная оболочка", { exact: true }).inputValue(),
    "fish",
  );
  await p.getByRole("button", { name: "Сохранить", exact: true }).click();
  await p.waitForFunction(() => window.saved.shell === "fish");
  await nav.getByText("Проекты").click();
  await p.getByRole("button", { name: "В архив" }).waitFor();
  assert.ok(await p.getByRole("button", { name: "В архив" }).isDisabled());
  await nav.getByText("Агенты").click();
  await p.getByRole("button", { name: "Собрать команду" }).click();
  await p.getByRole("button", { name: "Применить" }).click();
  await p.getByRole("button", { name: "Сохранить", exact: true }).click();
  await p.waitForFunction(() => window.saved.agents.planner);
  await p.getByTitle("Проверить обновления").click();
  await p.getByText(/Установлена актуальная версия/).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS RU layout 700/820/1080, compact rows, 11 context presets, server context, behavior presets, generation overrides, isolated MCP/settings drafts, old DB action, teams, updates",
  );
} finally {
  await browser?.close();
  await server.close();
}
