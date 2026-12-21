import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test, type Page } from "@playwright/test";

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);
const password = "uma-senha-boa-42";
let people = 0;

async function watchCsp(page: Page) {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy"))
      violations.push(message.text());
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) =>
      console.error(
        `Content Security Policy: ${event.violatedDirective} ${event.blockedURI}`,
      ),
    );
    new MutationObserver((changes) => {
      for (const change of changes) {
        const elements =
          change.type === "attributes"
            ? [change.target as Element]
            : [...change.addedNodes].flatMap((node) =>
                node instanceof Element
                  ? [node, ...node.querySelectorAll("[style]")]
                  : [],
              );
        for (const element of elements)
          if (element.hasAttribute("style"))
            console.error(
              `Content Security Policy: style attribute on <${element.tagName.toLowerCase()}>`,
            );
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["style"],
    });
  });
  return violations;
}

async function signUp(page: Page) {
  people += 1;
  await page.goto("/criar-conta");
  await page.getByLabel("Usuário").fill(`pessoa${people}${Date.now()}`);
  await page
    .getByRole("textbox", { name: "Senha", exact: true })
    .fill(password);
  await page.getByRole("textbox", { name: "Repita a senha" }).fill(password);
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Hoje" }),
  ).toBeVisible();
}

async function createList(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("link", { name: "Listas" }).first().click();
  await page.getByLabel("Nova lista").fill(name);
  await page.getByLabel("Nova lista").press("Enter");
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

async function addTask(page: Page, title: string) {
  await page.getByLabel("Nova tarefa").fill(title);
  await page.getByLabel("Nova tarefa").press("Enter");
  await expect(page.getByRole("link", { name: title })).toBeVisible();
}

async function axeViolations(page: Page) {
  await page.evaluate(() =>
    Promise.allSettled(
      document.getAnimations().map(({ finished }) => finished),
    ),
  );
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const result = await (
      window as unknown as {
        axe: {
          run: () => Promise<{
            violations: { id: string; nodes: { target: string[] }[] }[];
          }>;
        };
      }
    ).axe.run();
    return result.violations.map(
      ({ id, nodes }) =>
        `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`,
    );
  });
}

test("as páginas passam no axe, em claro e escuro", async ({ page }) => {
  await signUp(page);
  await createList(page, "Casa");
  await addTask(page, "Trocar o filtro de água");
  const listUrl = page.url();
  const taskId = (
    await page
      .getByRole("link", { name: "Trocar o filtro de água" })
      .getAttribute("href")
  )?.split("tarefa=")[1];
  const spaceLink = await page
    .getByRole("link", { name: "Parâmetros" })
    .first()
    .getAttribute("href");
  const pages = [
    "/hoje",
    "/importante",
    "/planejado",
    "/todas",
    "/todas?busca=nada-assim",
    "/calendario",
    listUrl,
    `${listUrl}?tarefa=${taskId}`,
    `${spaceLink?.replace("/parametros", "/listas")}`,
    `${spaceLink}`,
    `${spaceLink}/situacoes`,
    `${spaceLink}/campos`,
    "/aparencia",
  ];
  const found: string[] = [];
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const url of pages) {
      await page.goto(url);
      await expect(
        page.getByRole("heading", { level: 1 }).first(),
      ).toBeVisible();
      found.push(
        ...(await axeViolations(page)).map(
          (violation) => `${colorScheme} ${url} ${violation}`,
        ),
      );
    }
  }
  await page.context().clearCookies();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const url of ["/entrar", "/criar-conta"]) {
      await page.goto(url);
      found.push(
        ...(await axeViolations(page)).map(
          (violation) => `${colorScheme} ${url} ${violation}`,
        ),
      );
    }
  }
  expect(found).toEqual([]);
});

test("a CSP não registra violação no percurso completo", async ({ page }) => {
  const violations = await watchCsp(page);
  await signUp(page);
  await createList(page, "Mercado");
  await addTask(page, "Comprar pão");
  await addTask(page, "Comprar água");

  await page.getByRole("checkbox", { name: "Concluir Comprar pão" }).click();
  await page.locator("summary", { hasText: "Concluídas (1)" }).click();
  await page.getByRole("checkbox", { name: "Reabrir Comprar pão" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Concluir Comprar pão" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Comprar água" }).click();
  const sheet = page.getByRole("dialog", { name: "Tarefa" });
  await sheet
    .getByRole("textbox", { name: "Etiquetas (opcional)" })
    .fill("bebidas, Água");
  await sheet.getByLabel("Prioridade").selectOption("high");
  await sheet.getByLabel("Nova etapa").fill("Ver a marca");
  await sheet.getByLabel("Nova etapa").press("Enter");
  await expect(sheet.getByText("Ver a marca", { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Salvar tarefa" }).click();
  await expect(sheet).toBeHidden();

  await page.goto("/importante");
  await expect(page.getByRole("link", { name: /Comprar água/ })).toBeVisible();
  await page.goto("/todas?busca=agua");
  await expect(page.getByRole("link", { name: /Comprar água/ })).toBeVisible();
  await page.goto("/calendario");
  await expect(
    page.getByRole("heading", { level: 1, name: "Calendário" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Parâmetros" }).first().click();
  await page.getByRole("link", { name: "Situações" }).click();
  await page.getByLabel("Nova situação").fill("Esperando");
  await page.getByLabel("Nova situação").press("Enter");
  await expect(page.getByText("Esperando", { exact: true })).toBeVisible();
  await page.goto("/");
  await page.getByRole("link", { name: "Parâmetros" }).first().click();
  await page.getByRole("link", { name: "Campos da tarefa" }).click();
  await page.getByRole("switch", { name: "Local" }).click();
  await expect(page.getByRole("switch", { name: "Local" })).not.toBeChecked();

  await page.goto("/aparencia");
  await page.getByRole("radio", { name: "Escuro" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("/hoje");
  expect(violations).toEqual([]);
});

test("tarefa sem título é recusada e o digitado permanece", async ({
  page,
}) => {
  await signUp(page);
  await createList(page, "Trabalho");
  await addTask(page, "Enviar o relatório");
  await page.getByRole("link", { name: "Enviar o relatório" }).click();
  const sheet = page.getByRole("dialog", { name: "Tarefa" });
  await sheet.getByLabel("Título").fill("");
  await sheet.getByLabel("Anotações").fill("Mandar até sexta");
  await sheet.getByRole("button", { name: "Salvar tarefa" }).click();
  await expect(sheet.getByText("Informe um título.").first()).toBeVisible();
  await expect(sheet.getByLabel("Anotações")).toHaveValue("Mandar até sexta");
  await expect(page.locator("#new-task")).not.toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(page.locator("#new-task-error")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Enviar o relatório" }),
  ).toBeVisible();
});

async function tabTo(
  page: Page,
  name: string,
  role: "checkbox" | "link" | "button" | "textbox",
  scope = page.locator("body"),
) {
  const target = scope.getByRole(role, { name, exact: true });
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 60; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement))
      return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab não chegou a ${role} "${name}"`);
}

test("dá para adicionar, concluir, editar e excluir uma tarefa só pelo teclado", async ({
  page,
}) => {
  await signUp(page);
  await createList(page, "Teclado");
  await tabTo(page, "Nova tarefa", "textbox");
  await page.keyboard.type("Ligar para o banco");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("link", { name: "Ligar para o banco" }),
  ).toBeVisible();
  await page.keyboard.type("Pagar a conta");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Pagar a conta" })).toBeVisible();

  await tabTo(page, "Concluir Pagar a conta", "checkbox");
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("checkbox", { name: "Concluir Ligar para o banco" }),
  ).toBeFocused();
  await page.keyboard.press("Space");
  const completed = page.locator("summary", { hasText: "Concluídas (2)" });
  await expect(completed).toBeFocused();
  await page.keyboard.press("Enter");
  await tabTo(page, "Reabrir Ligar para o banco", "checkbox");
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("checkbox", { name: "Reabrir Pagar a conta" }),
  ).toBeFocused();

  await tabTo(page, "Ligar para o banco", "link");
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Tarefa" });
  await expect(sheet.getByLabel("Título")).toBeFocused();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Ligar para o banco às 10h");
  await tabTo(page, "Salvar tarefa", "button", sheet);
  await page.keyboard.press("Enter");
  await expect(sheet).toBeHidden();
  await expect(
    page.getByRole("link", { name: "Ligar para o banco às 10h" }),
  ).toBeVisible();

  await tabTo(page, "Ligar para o banco às 10h", "link");
  await page.keyboard.press("Enter");
  await expect(sheet.getByLabel("Título")).toBeFocused();
  await tabTo(page, "Excluir tarefa", "button", sheet);
  await page.keyboard.press("Enter");
  await expect(
    sheet.getByText(/^Excluir “Ligar para o banco às 10h”/),
  ).toBeFocused();
  await tabTo(page, "Excluir tarefa", "button", sheet);
  await page.keyboard.press("Enter");
  await expect(sheet).toBeHidden();
  await expect(
    page.getByRole("link", { name: "Ligar para o banco às 10h" }),
  ).toHaveCount(0);
});

test("dá para concluir e excluir uma etapa só pelo teclado, e a caixa volta se o servidor recusa", async ({
  page,
}) => {
  await signUp(page);
  await createList(page, "Etapas");
  await addTask(page, "Arrumar a casa");
  await tabTo(page, "Arrumar a casa", "link");
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Tarefa" });
  await tabTo(page, "Nova etapa", "textbox", sheet);
  await page.keyboard.type("Varrer");
  await page.keyboard.press("Enter");
  await expect(sheet.getByText("Varrer", { exact: true })).toBeVisible();
  await page.keyboard.type("Lavar");
  await page.keyboard.press("Enter");
  await expect(sheet.getByText("Lavar", { exact: true })).toBeVisible();

  await tabTo(page, "Concluir Varrer", "checkbox", sheet);
  await page.keyboard.press("Space");
  await expect(
    sheet.getByRole("checkbox", { name: "Reabrir Varrer" }),
  ).toBeFocused();

  await tabTo(page, "Excluir Varrer", "button", sheet);
  await page.keyboard.press("Enter");
  await expect(
    sheet.getByRole("checkbox", { name: "Concluir Lavar" }),
  ).toBeFocused();

  await page.route("**/etapas/*/concluir", (route) => route.abort());
  await page.keyboard.press("Space");
  await expect(sheet.getByText("A etapa não mudou")).toBeVisible();
  await expect(
    sheet.getByRole("checkbox", { name: "Concluir Lavar" }),
  ).not.toBeChecked();
  await page.unroute("**/etapas/*/concluir");

  await tabTo(page, "Excluir Lavar", "button", sheet);
  await page.keyboard.press("Enter");
  await expect(sheet.getByLabel("Nova etapa")).toBeFocused();
});

test("a situação com tarefas não oferece excluir, e a sem tarefas oferece", async ({
  page,
}) => {
  await signUp(page);
  await createList(page, "Contas");
  await addTask(page, "Pagar a conta");
  await page.goto("/");
  await page.getByRole("link", { name: "Parâmetros" }).first().click();
  await page.getByRole("link", { name: "Situações" }).click();

  await page.getByRole("button", { name: "Ações de A fazer" }).click();
  await expect(
    page.getByRole("button", { name: "Editar situação" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Excluir situação" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByLabel("Nova situação").fill("Esperando");
  await page.getByLabel("Nova situação").press("Enter");
  await page.getByRole("button", { name: "Ações de Esperando" }).click();
  await expect(
    page.getByRole("button", { name: "Excluir situação" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Ações de Feito" }).click();
  await expect(
    page.getByRole("button", { name: "Editar situação" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Excluir situação" }),
  ).toHaveCount(0);
});
