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
  await page.getByRole("textbox", { name: "Senha" }).fill(password);
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Início" }),
  ).toBeVisible();
}

async function createTask(page: Page, title: string) {
  await page.goto("/tarefas");
  await page.getByRole("button", { name: "Criar tarefa" }).click();
  const modal = page.getByRole("dialog", { name: "Criar tarefa" });
  await modal.getByLabel("Título").fill(title);
  await modal.getByRole("button", { name: "Criar tarefa" }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
}

async function parametersUrl(page: Page) {
  await page.goto("/inicio");
  return page
    .getByRole("link", { name: "Parâmetros" })
    .first()
    .getAttribute("href");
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
  await createTask(page, "Trocar o filtro de água");
  await page.getByRole("link", { name: "Trocar o filtro de água" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Trocar o filtro de água" }),
  ).toBeVisible();
  const taskUrl = new URL(page.url()).pathname;
  const parameters = await parametersUrl(page);
  await page.goto(`${parameters}/situacoes`);
  const statusUrl = await page
    .getByRole("link", { name: "A fazer" })
    .getAttribute("href");
  await page.goto(`${parameters}/listas`);
  const listUrl = await page
    .getByRole("link", { name: "Minhas tarefas" })
    .getAttribute("href");
  const pages = [
    "/inicio",
    "/tarefas",
    "/tarefas?busca=nada-assim",
    "/tarefas?visao=calendario",
    taskUrl,
    `${parameters}`,
    `${parameters}/situacoes`,
    `${statusUrl}`,
    `${parameters}/listas`,
    `${listUrl}`,
    `${parameters}/campos`,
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
    await page.goto("/tarefas");
    await page.getByRole("button", { name: "Criar tarefa" }).click();
    await expect(
      page.getByRole("dialog", { name: "Criar tarefa" }),
    ).toBeVisible();
    found.push(
      ...(await axeViolations(page)).map(
        (violation) => `${colorScheme} modal ${violation}`,
      ),
    );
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
  await createTask(page, "Comprar pão");
  await createTask(page, "Comprar água");

  await page.getByRole("link", { name: "Comprar água" }).click();
  await page.getByRole("button", { name: "Editar detalhes" }).click();
  const details = page.getByRole("dialog", { name: "Editar detalhes" });
  await details.getByLabel("Prioridade").selectOption("high");
  await details.getByRole("button", { name: "Salvar detalhes" }).click();
  await expect(details).toBeHidden();
  await page.getByRole("button", { name: "Editar mais campos" }).click();
  const more = page.getByRole("dialog", { name: "Editar mais campos" });
  await more.getByLabel("Etiquetas").fill("bebidas, Água");
  await more.getByRole("button", { name: "Salvar campos" }).click();
  await expect(more).toBeHidden();
  await expect(page.getByText("bebidas, Água")).toBeVisible();
  await page.getByRole("button", { name: "Adicionar etapa" }).click();
  const step = page.getByRole("dialog", { name: "Adicionar etapa" });
  await step.getByLabel("Etapa").fill("Ver a marca");
  await step.getByRole("button", { name: "Adicionar etapa" }).click();
  await expect(step).toBeHidden();
  await page.getByRole("checkbox", { name: "Ver a marca" }).check();
  await expect(
    page.getByRole("checkbox", { name: "Ver a marca" }),
  ).toBeChecked();

  await page.goto("/tarefas?busca=agua");
  await expect(page.getByRole("link", { name: "Comprar água" })).toBeVisible();
  await page.goto("/tarefas");
  await page.getByRole("checkbox", { name: "Selecionar Comprar pão" }).check();
  await page.getByRole("button", { name: "Agir na seleção" }).click();
  await page.getByRole("button", { name: "Concluir", exact: true }).click();
  await expect(page.getByRole("link", { name: "Comprar pão" })).toHaveCount(0);
  await page.getByRole("link", { name: "Calendário" }).click();
  await expect(page.getByRole("link", { name: "Calendário" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  const parameters = await parametersUrl(page);
  await page.goto(`${parameters}/situacoes`);
  await page.getByRole("button", { name: "Criar situação" }).click();
  const status = page.getByRole("dialog", { name: "Criar situação" });
  await status.getByLabel("Nome").fill("Esperando");
  await status.getByRole("button", { name: "Criar situação" }).click();
  await page.getByRole("link", { name: "Esperando" }).click();
  await page.getByRole("button", { name: "Editar situação" }).click();
  const editStatus = page.getByRole("dialog", { name: "Editar situação" });
  await editStatus
    .getByLabel("Vem depois de")
    .selectOption({ label: "A fazer" });
  await editStatus.getByRole("button", { name: "Salvar situação" }).click();
  await expect(editStatus).toBeHidden();

  await page.goto(`${parameters}/listas`);
  await page.getByRole("button", { name: "Criar lista" }).click();
  const list = page.getByRole("dialog", { name: "Criar lista" });
  await list.getByLabel("Nome").fill("Mercado");
  await list.getByRole("radio", { name: "Verde" }).check();
  await list.getByRole("button", { name: "Criar lista" }).click();
  await expect(page.getByRole("link", { name: "Mercado" })).toBeVisible();

  await page.goto(`${parameters}/campos`);
  await page.getByRole("switch", { name: "Local" }).click();
  await expect(page.getByRole("switch", { name: "Local" })).not.toBeChecked();

  await page.goto("/aparencia");
  await page.getByRole("radio", { name: "Escuro" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("/inicio");
  expect(violations).toEqual([]);
});

test("tarefa sem título é recusada e o digitado permanece", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/tarefas");
  await page.getByRole("button", { name: "Criar tarefa" }).click();
  const modal = page.getByRole("dialog", { name: "Criar tarefa" });
  await modal.getByLabel("Prioridade").selectOption("high");
  await modal.getByRole("button", { name: "Criar tarefa" }).click();
  await expect(modal.getByText("Informe um título.")).toBeVisible();
  await expect(modal.getByLabel("Prioridade")).toHaveValue("high");
  await modal.getByLabel("Título").fill("Enviar o relatório");
  await modal.getByRole("button", { name: "Criar tarefa" }).click();
  await expect(modal).toBeHidden();
  await expect(
    page.getByRole("link", { name: "Enviar o relatório" }),
  ).toBeVisible();
});

test("a Aparência escolhida vale em todas as páginas da pessoa", async ({
  page,
}) => {
  await signUp(page);
  await createTask(page, "Regar as plantas");
  await page.getByRole("link", { name: "Regar as plantas" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Regar as plantas" }),
  ).toBeVisible();
  const taskUrl = new URL(page.url()).pathname;
  await page.goto("/aparencia");
  await page.getByRole("radio", { name: "Escuro" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const parameters = await parametersUrl(page);
  for (const url of [
    "/inicio",
    "/tarefas",
    "/tarefas?visao=calendario",
    taskUrl,
    `${parameters}`,
    `${parameters}/situacoes`,
    `${parameters}/listas`,
    `${parameters}/campos`,
  ]) {
    await page.goto(url);
    await expect(page.locator("html"), url).toHaveAttribute(
      "data-theme",
      "dark",
    );
  }
});

async function tabTo(
  page: Page,
  name: string,
  role: "checkbox" | "link" | "button" | "textbox" | "combobox",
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

test("dá para criar, concluir, editar e excluir uma tarefa só pelo teclado", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/tarefas");
  await tabTo(page, "Criar tarefa", "button");
  await page.keyboard.press("Enter");
  const modal = page.getByRole("dialog", { name: "Criar tarefa" });
  await expect(modal.getByLabel("Título")).toBeFocused();
  await page.keyboard.type("Ligar para o banco");
  await page.keyboard.press("Enter");
  await expect(modal).toBeHidden();

  await tabTo(page, "Ligar para o banco", "link");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Ligar para o banco" }),
  ).toBeVisible();
  await tabTo(page, "Concluir", "button");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Reabrir" })).toBeVisible();

  await tabTo(page, "Editar detalhes", "button");
  await page.keyboard.press("Enter");
  const details = page.getByRole("dialog", { name: "Editar detalhes" });
  await expect(details.getByLabel("Título")).toBeFocused();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Ligar para o banco às 10h");
  await tabTo(page, "Salvar detalhes", "button", details);
  await page.keyboard.press("Enter");
  await expect(details).toBeHidden();
  await expect(
    page.getByRole("heading", { level: 1, name: "Ligar para o banco às 10h" }),
  ).toBeVisible();

  await tabTo(page, "Excluir tarefa", "button");
  await page.keyboard.press("Enter");
  const confirm = page.getByRole("alertdialog", { name: "Excluir tarefa?" });
  await tabTo(page, "Excluir tarefa", "button", confirm);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Tarefas" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ligar para o banco às 10h" }),
  ).toHaveCount(0);
});

test("Parâmetros fica marcado no menu na página de uma lista e de uma situação", async ({
  page,
}) => {
  await signUp(page);
  const parameters = await parametersUrl(page);
  for (const [section, name] of [
    ["listas", "Minhas tarefas"],
    ["situacoes", "A fazer"],
  ]) {
    await page.goto(`${parameters}/${section}`);
    await page.getByRole("link", { name }).click();
    await expect(page).toHaveURL(new RegExp(`/${section}/\\d+$`));
    await expect(
      page.getByRole("link", { name: "Parâmetros", exact: true }).first(),
    ).toHaveAttribute("aria-current", "page");
  }
});

test("links soltos, como Ver todas, não têm sublinhado em repouso", async ({
  page,
}) => {
  await signUp(page);
  await expect(
    page.getByRole("link", { name: /Ver todas/ }).first(),
  ).toHaveCSS("text-decoration-line", "none");
});
