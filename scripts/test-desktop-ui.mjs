import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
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
  await p.addInitScript((installedVersion) => {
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
          case "backups":
            return [
              { name: "opencode.jsonc.bak-model-sync-123", modified: 123 },
            ];
          case "backup":
            return { path: args.name, text: '// keep\n{"shell":"restored"}' };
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
            if (window.offline) throw Error("OpenCode CLI unavailable");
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
            return { tag: "v" + installedVersion, available: false };
          default:
            throw Error(cmd);
        }
      },
    };
  }, version);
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
  async function checkLayout(root) {
    const issues = await root.evaluate((el) => {
      const issues = [];
      if (el.scrollWidth > el.clientWidth + 1)
        issues.push("horizontal overflow");
      for (const group of el.querySelectorAll(
        ".actions, footer, .row, .dialog-stack, .team-worker, .entry-fields",
      )) {
        const controls = Array.from(group.children).filter(
          (child) =>
            child.matches("button, input, select, label") &&
            child.getClientRects().length,
        );
        for (const [i, control] of controls.entries()) {
          const a = control.getBoundingClientRect();
          for (const other of controls.slice(i + 1)) {
            const b = other.getBoundingClientRect();
            const gap = Math.max(
              a.left - b.right,
              b.left - a.right,
              a.top - b.bottom,
              b.top - a.bottom,
            );
            if (gap < 7.5)
              issues.push(
                control.textContent + " / " + other.textContent + ": " + gap,
              );
          }
        }
      }
      return issues;
    });
    assert.deepEqual(issues, []);
  }
  async function toggleByLabel(input) {
    const label = input.locator(".."),
      original = await input.isChecked();
    const box = await label.boundingBox();
    assert.ok(box.width >= 32 && box.height >= 32);
    await label.click();
    assert.equal(await input.isChecked(), !original);
    await input.focus();
    await input.press("Space");
    assert.equal(await input.isChecked(), original);
  }
  for (const viewport of [
    { width: 700, height: 460 },
    { width: 1080, height: 740 },
  ]) {
    await p.setViewportSize(viewport);
    const section = p.locator("section"),
      modal = p.locator("dialog[open]").last();
    for (const name of [
      "Провайдеры",
      "Проекты",
      "Агенты",
      "MCP",
      "Настройки",
    ]) {
      await nav.getByText(name, { exact: true }).click();
      await checkLayout(section);
      if (name === "Провайдеры") {
        await toggleByLabel(p.getByRole("checkbox", { name: "Выбрать alpha" }));
        await p.getByTitle("Редактировать провайдера").click();
      } else if (name === "Проекты") {
        for (const input of await section.getByRole("checkbox").all())
          await toggleByLabel(input);
        await section
          .getByRole("button", { name: "Папка", exact: true })
          .click();
      } else if (name === "Агенты") {
        await section
          .getByRole("button", { name: "Агент", exact: true })
          .click();
        await checkLayout(modal);
        await modal.getByRole("button", { name: "Отмена" }).click();
        await section.getByRole("button", { name: "Собрать команду" }).click();
        for (const input of await modal.getByRole("checkbox").all())
          await toggleByLabel(input);
        await checkLayout(modal);
        await modal
          .getByRole("button", { name: "Модель по умолчанию" })
          .first()
          .click();
        await checkLayout(modal);
        await modal.getByRole("button", { name: "Закрыть" }).click();
      } else if (name === "MCP") {
        await section.getByRole("button", { name: "Каталог" }).click();
        await modal.locator("select").selectOption("glama");
      } else {
        const detail = section
          .locator(".settings details")
          .filter({
            has: p.getByRole("button", {
              name: "Добавить",
              includeHidden: true,
              exact: true,
            }),
          })
          .first();
        await detail.locator("summary").first().click();
        await detail
          .getByRole("button", { name: "Добавить", exact: true })
          .first()
          .click();
        await checkLayout(section);
        await detail
          .getByRole("button", { name: "По умолчанию", exact: true })
          .first()
          .click();
        continue;
      }
      await checkLayout(modal);
      await p.keyboard.press("Escape");
    }
  }
  await nav.getByText("Провайдеры").click();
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
  assert.equal(await p.locator(".settings > div").count(), 6);
  assert.equal(await p.getByText("Сбросить конфигурацию").isVisible(), false);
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
  assert.equal(
    await p.getByRole("button", { name: "Сохранить", exact: true }).count(),
    0,
  );
  await p.getByRole("button", { name: "В архив" }).waitFor();
  assert.ok(await p.getByRole("button", { name: "В архив" }).isDisabled());
  await p.evaluate(() => {
    window.offline = true;
  });
  await p.getByTitle("Обновить проекты").click();
  await p
    .getByRole("alert")
    .filter({ hasText: "OpenCode CLI unavailable" })
    .waitFor();
  await p.evaluate(() => {
    window.offline = false;
  });
  await p.getByTitle("Обновить проекты").click();
  await p.getByRole("alert").waitFor({ state: "hidden" });
  await nav.getByText("Агенты").click();
  await p.getByRole("button", { name: "Собрать команду" }).click();
  await p.getByRole("button", { name: "Применить" }).click();
  await p.getByRole("button", { name: "Сохранить", exact: true }).click();
  await p.waitForFunction(() => window.saved.agents.planner);
  assert.deepEqual(
    await p.evaluate(() => window.saved.agents.planner.permissions),
    [
      { action: "edit", resource: "*", effect: "deny" },
      { action: "shell", resource: "*", effect: "deny" },
      { action: "subagent", resource: "*", effect: "deny" },
      { action: "subagent", resource: "coder", effect: "allow" },
    ],
  );
  await p.getByRole("button", { name: "Собрать команду" }).click();
  await p.getByRole("button", { name: "Применить" }).click();
  await p.getByRole("button", { name: "OK", exact: true }).click();
  await p.locator("dialog[open]").waitFor({ state: "hidden" });
  await p
    .locator(".row")
    .filter({ hasText: "coder" })
    .getByTitle("Изменить")
    .click();
  await p.getByLabel("ID", { exact: true }).fill("writer");
  await p.getByText(/Права доступа \(/).click();
  await p.getByRole("button", { name: "Добавить правило" }).click();
  await p.getByLabel("Действие", { exact: true }).fill("shell");
  await p.getByLabel("Ресурс", { exact: true }).fill("git status *");
  await p.getByLabel("Решение", { exact: true }).selectOption("allow");
  await p.getByRole("button", { name: "Применить" }).click();
  await p.getByRole("button", { name: "Сохранить", exact: true }).click();
  await p.waitForFunction(() => window.saved.agents.writer);
  assert.deepEqual(
    await p.evaluate(() => window.saved.agents.writer.permissions),
    [{ action: "shell", resource: "git status *", effect: "allow" }],
  );
  assert.equal(
    await p.evaluate(
      () => window.saved.agents.planner.permissions.at(-1).resource,
    ),
    "writer",
  );
  await nav.getByText("Настройки").click();
  await p.getByText("Резервные копии и сброс").click();
  await p.getByRole("button", { name: "Восстановить", exact: true }).click();
  await p.getByRole("button", { name: "OK", exact: true }).click();
  await p.waitForFunction(() => window.saved.shell === "restored");
  const updatesButton = p.getByTitle("Проверить обновления");
  assert.equal(await updatesButton.innerText(), "v" + version);
  await updatesButton.click();
  assert.equal(await updatesButton.innerText(), "v" + version);
  await p.getByText(/Установлена актуальная версия/).waitFor();
  await p.keyboard.press("Escape");
  assert.equal(await updatesButton.innerText(), "v" + version);
  assert.deepEqual(errors, []);
  console.log(
    "PASS RU layout 700/820/1080, model presets, isolated drafts, workspace retry, team permissions, rename, restore, updates",
  );
} finally {
  await browser?.close();
  await server.close();
}
