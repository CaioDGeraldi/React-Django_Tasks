import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  AllCaughtUpIllustration,
  EmptyCalendarIllustration,
  EmptyConversationIllustration,
  EmptyListIllustration,
  ExplainIllustration,
  InviteExpiredIllustration,
  SignInIllustration,
  WelcomeIllustration,
} from "@caiodgeraldi/goose";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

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
  await page
    .getByLabel("Usuário")
    .fill(`pessoa${String(people).padStart(3, "0")}${Date.now()}`);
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

async function createSpace(page: Page, name: string) {
  await page.goto("/inicio");
  await page.getByRole("button", { name: /^Espaço ativo/ }).click();
  await page.getByRole("button", { name: "Criar espaço" }).click();
  const modal = page.getByRole("dialog", { name: "Criar espaço" });
  await modal.getByLabel("Nome").fill(name);
  await modal.getByRole("button", { name: "Criar espaço" }).click();
  await expect(modal).toBeHidden();
  await expect(
    page.getByRole("button", { name: /^Espaço ativo/ }),
  ).toContainText(name);
}

async function teamUrl(page: Page) {
  await page.goto("/inicio");
  return (await page
    .getByRole("link", { name: "Equipe" })
    .first()
    .getAttribute("href")) as string;
}

async function invite(page: Page, role: "Dono" | "Membro" | "Leitor") {
  await page.goto(await teamUrl(page));
  await page.getByRole("button", { name: "Convidar pessoa" }).click();
  const modal = page.getByRole("dialog", { name: "Convidar pessoa" });
  await modal.getByRole("radio", { name: role }).check();
  await modal.getByRole("button", { name: "Gerar convite" }).click();
  await expect(modal).toBeHidden();
  const linkModal = page.getByRole("dialog", { name: "Link do convite" });
  const link = await linkModal.getByLabel("Link do convite").inputValue();
  await page.keyboard.press("Escape");
  await expect(linkModal).toBeHidden();
  return link;
}

async function joinAs(browser: Browser, link: string) {
  const page = await (await browser.newContext()).newPage();
  await signUp(page);
  await page.goto(link);
  await page.getByRole("button", { name: "Entrar no espaço" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Início" }),
  ).toBeVisible();
  return page;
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

test("as páginas passam no axe, em claro e escuro", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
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
    "/tarefas?visao=quadro",
    taskUrl,
    `${parameters}`,
    `${parameters}/situacoes`,
    `${statusUrl}`,
    `${parameters}/listas`,
    `${listUrl}`,
    `${parameters}/campos`,
    "/aparencia",
    "/central",
  ];
  await createSpace(page, "Reforma");
  const link = await invite(page, "Membro");
  const guest = await joinAs(browser, link);
  await guest.close();
  await createTask(page, "Comprar a tinta");
  await page.getByRole("link", { name: "Comprar a tinta" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Comprar a tinta" }),
  ).toBeVisible();
  const teamTaskUrl = new URL(page.url()).pathname;
  await page.getByRole("button", { name: "Comentar" }).click();
  const comment = page.getByRole("dialog", { name: "Novo comentário" });
  await comment.getByLabel("Comentário").fill("Vou na loja amanhã");
  await comment.getByRole("button", { name: "Enviar comentário" }).click();
  await expect(comment).toBeHidden();
  const team = await teamUrl(page);
  const pendingLink = await invite(page, "Leitor");
  await page.goto(team);
  const memberUrl = await page
    .getByRole("link", { name: /^pessoa/ })
    .last()
    .getAttribute("href");
  pages.push(
    teamTaskUrl,
    team,
    `${memberUrl}`,
    new URL(pendingLink).pathname,
    "/tarefas?visao=quadro&busca=tinta",
  );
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
    await page.goto(team);
    await page.getByRole("button", { name: "Convidar pessoa" }).click();
    await expect(
      page.getByRole("dialog", { name: "Convidar pessoa" }),
    ).toBeVisible();
    found.push(
      ...(await axeViolations(page)).map(
        (violation) => `${colorScheme} convite ${violation}`,
      ),
    );
    await page.getByRole("button", { name: "Gerar convite" }).click();
    await expect(
      page.getByRole("dialog", { name: "Link do convite" }),
    ).toBeVisible();
    found.push(
      ...(await axeViolations(page)).map(
        (violation) => `${colorScheme} link do convite ${violation}`,
      ),
    );
    await page.goto(teamTaskUrl);
    await page.getByRole("button", { name: "Editar detalhes" }).click();
    await expect(
      page.getByRole("dialog", { name: "Editar detalhes" }),
    ).toBeVisible();
    found.push(
      ...(await axeViolations(page)).map(
        (violation) => `${colorScheme} responsáveis ${violation}`,
      ),
    );
    await page.goto("/central");
    await page.locator("#entry-text").fill("Pintar a sala amanhã #garagem");
    await expect(
      page.getByText("Não há lista garagem neste espaço."),
    ).toBeVisible();
    found.push(
      ...(await axeViolations(page)).map(
        (violation) => `${colorScheme} central com prévia ${violation}`,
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
  await expect(page.getByText("bebidas, Água", { exact: true })).toBeVisible();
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
    "/tarefas?visao=quadro",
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
  await expect(page.getByRole("link", { name: /Ver todas/ }).first()).toHaveCSS(
    "text-decoration-line",
    "none",
  );
});

test("a CSP não registra violação no percurso do espaço de equipe", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const violations = await watchCsp(page);
  await signUp(page);
  await createSpace(page, "Reforma");
  const guest = await joinAs(browser, await invite(page, "Membro"));
  const guestViolations = await watchCsp(guest);
  await guest.goto("/inicio");
  await createTask(page, "Medir as janelas");
  await page.getByRole("link", { name: "Medir as janelas" }).click();
  await page.getByRole("button", { name: "Editar detalhes" }).click();
  const details = page.getByRole("dialog", { name: "Editar detalhes" });
  await details.getByRole("checkbox").last().check();
  await details.getByRole("button", { name: "Salvar detalhes" }).click();
  await expect(details).toBeHidden();
  await expect(page.getByText("pôs pessoa")).toBeVisible();
  await page.getByRole("button", { name: "Comentar" }).click();
  const comment = page.getByRole("dialog", { name: "Novo comentário" });
  await comment.getByLabel("Comentário").fill("Trena na gaveta");
  await comment.getByRole("button", { name: "Enviar comentário" }).click();
  await expect(page.getByText("Trena na gaveta")).toBeVisible();
  await page.getByRole("button", { name: /^Excluir comentário/ }).click();
  await page
    .getByRole("alertdialog", { name: "Excluir comentário?" })
    .getByRole("button", { name: "Excluir comentário" })
    .click();
  await expect(page.getByText("Trena na gaveta")).toHaveCount(0);

  await guest.goto("/inicio");
  await expect(
    guest.getByRole("heading", { name: "Atribuídas a mim" }),
  ).toBeVisible();
  await expect(
    guest.getByRole("link", { name: "Medir as janelas" }),
  ).toHaveCount(1);

  await page.goto(await teamUrl(page));
  await page
    .getByRole("link", { name: /^pessoa/ })
    .last()
    .click();
  await page.getByRole("button", { name: "Editar papel" }).click();
  const role = page.getByRole("dialog", { name: "Editar papel" });
  await role.getByRole("radio", { name: "Leitor" }).check();
  await role.getByRole("button", { name: "Salvar papel" }).click();
  await expect(role).toBeHidden();
  await page.getByRole("button", { name: "Remover pessoa" }).click();
  await page
    .getByRole("alertdialog", { name: "Remover pessoa?" })
    .getByRole("button", { name: "Remover pessoa" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Equipe" }),
  ).toBeVisible();
  await expect(page.getByText("removeu pessoa")).toBeVisible();
  await page.getByRole("button", { name: "Mais ações" }).click();
  await page.getByRole("button", { name: "Excluir espaço" }).click();
  await page
    .getByRole("alertdialog", { name: "Excluir espaço?" })
    .getByRole("button", { name: "Excluir espaço" })
    .click();
  await expect(
    page.getByRole("button", { name: /^Espaço ativo/ }),
  ).toContainText("Pessoal");
  expect([...violations, ...guestViolations]).toEqual([]);
});

test("o Leitor vê as telas sem botão de criar, editar, concluir ou comentar", async ({
  page,
  browser,
}) => {
  await signUp(page);
  await createSpace(page, "Reforma");
  await createTask(page, "Medir as janelas");
  const reader = await joinAs(browser, await invite(page, "Leitor"));
  await reader.goto("/tarefas");
  await expect(
    reader.getByRole("heading", { level: 1, name: "Tarefas" }),
  ).toBeVisible();
  await expect(
    reader.getByRole("button", { name: "Criar tarefa" }),
  ).toHaveCount(0);
  await expect(reader.getByRole("checkbox")).toHaveCount(0);
  await reader.getByRole("link", { name: "Medir as janelas" }).click();
  await expect(
    reader.getByRole("heading", { level: 1, name: "Medir as janelas" }),
  ).toBeVisible();
  for (const name of [
    "Concluir",
    "Excluir tarefa",
    "Editar detalhes",
    "Editar datas",
    "Adicionar etapa",
    "Comentar",
  ])
    await expect(reader.getByRole("button", { name })).toHaveCount(0);
  await reader.goto(await teamUrl(reader));
  await expect(
    reader.getByRole("button", { name: "Convidar pessoa" }),
  ).toHaveCount(0);
  await expect(reader.getByText("Registro do espaço")).toHaveCount(0);
  await expect(reader.getByRole("link", { name: "Parâmetros" })).toHaveCount(0);
  await expect(
    reader.getByRole("link", { name: "Central de Entrada" }),
  ).toHaveCount(0);
  expect((await reader.goto("/central"))?.status()).toBe(403);
});

test("criar espaço pelo menu do celular abre a janela", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await signUp(page);
  await page.getByRole("button", { name: "Menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await menu.getByRole("button", { name: /^Espaço ativo/ }).click();
  await page.getByRole("button", { name: "Criar espaço" }).click();
  const modal = page.getByRole("dialog", { name: "Criar espaço" });
  await expect(modal.getByLabel("Nome")).toBeFocused();
  await expect(menu).toBeHidden();
});

test("excluir um comentário pede confirmação e tira o comentário da tarefa", async ({
  page,
  browser,
}) => {
  await signUp(page);
  await createSpace(page, "Reforma");
  const guest = await joinAs(browser, await invite(page, "Membro"));
  await createTask(page, "Pintar a sala");
  await page.getByRole("link", { name: "Pintar a sala" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Pintar a sala" }),
  ).toBeVisible();
  await guest.goto(page.url());
  await guest.getByRole("button", { name: "Comentar" }).click();
  const guestComment = guest.getByRole("dialog", { name: "Novo comentário" });
  await guestComment.getByLabel("Comentário").fill("Comprei o rolo");
  await guestComment.getByRole("button", { name: "Enviar comentário" }).click();
  await expect(guestComment).toBeHidden();
  await expect(guest.getByText("Comprei o rolo")).toHaveCount(1);

  await page.reload();
  await page.getByRole("button", { name: "Comentar" }).click();
  const comment = page.getByRole("dialog", { name: "Novo comentário" });
  await comment.getByLabel("Comentário").fill("Já tenho a tinta");
  await comment.getByRole("button", { name: "Enviar comentário" }).click();
  await expect(comment).toBeHidden();
  const log = page.getByRole("log", { name: "Comentários da tarefa" });
  await expect(log.getByText("Já tenho a tinta")).toHaveCount(1);
  await expect(log.getByText("Comprei o rolo")).toHaveCount(1);
  await expect(
    log.getByRole("button", { name: /^Excluir comentário/ }),
  ).toHaveCount(2);

  await log
    .getByRole("button", { name: "Excluir comentário: Já tenho a tinta" })
    .click();
  const confirm = page.getByRole("alertdialog", {
    name: "Excluir comentário?",
  });
  await expect(
    confirm.getByText("O comentário some para todos e não volta."),
  ).toBeVisible();
  await expect(log.getByText("Já tenho a tinta")).toHaveCount(1);
  await confirm.getByRole("button", { name: "Excluir comentário" }).click();
  await expect(log.getByText("Já tenho a tinta")).toHaveCount(0);
  await expect(log.getByText("Comprei o rolo")).toHaveCount(1);
  await guest.reload();
  await expect(guest.getByText("Comprei o rolo")).toHaveCount(1);
  await expect(guest.getByText("Já tenho a tinta")).toHaveCount(0);
  await guest.close();
});

async function sendComment(page: Page, text: string) {
  await page.getByRole("button", { name: "Comentar" }).click();
  const modal = page.getByRole("dialog", { name: "Novo comentário" });
  await modal.getByLabel("Comentário").fill(text);
  await modal.getByRole("button", { name: "Enviar comentário" }).click();
  await expect(modal).toBeHidden();
}

test("o dono exclui o comentário de outra pessoa", async ({
  page,
  browser,
}) => {
  await signUp(page);
  await createSpace(page, "Reforma");
  const guest = await joinAs(browser, await invite(page, "Membro"));
  await createTask(page, "Trocar o piso");
  await page.getByRole("link", { name: "Trocar o piso" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Trocar o piso" }),
  ).toBeVisible();
  await sendComment(page, "Escolhi o porcelanato");
  await guest.goto(page.url());
  await sendComment(guest, "Medi a cozinha");
  const guestLog = guest.getByRole("log", { name: "Comentários da tarefa" });
  await expect(guestLog.getByText("Escolhi o porcelanato")).toHaveCount(1);
  await expect(
    guestLog.getByRole("button", { name: /^Excluir comentário/ }),
  ).toHaveCount(1);
  await expect(
    guestLog.getByRole("button", {
      name: "Excluir comentário: Escolhi o porcelanato",
    }),
  ).toHaveCount(0);

  await page.reload();
  const log = page.getByRole("log", { name: "Comentários da tarefa" });
  await log
    .getByRole("button", { name: "Excluir comentário: Medi a cozinha" })
    .click();
  await page
    .getByRole("alertdialog", { name: "Excluir comentário?" })
    .getByRole("button", { name: "Excluir comentário" })
    .click();
  await expect(log.getByText("Medi a cozinha")).toHaveCount(0);
  await guest.reload();
  await expect(guestLog.getByText("Medi a cozinha")).toHaveCount(0);
  await expect(guestLog.getByText("Escolhi o porcelanato")).toHaveCount(1);
  await guest.close();
});

test("o leitor vê os comentários sem poder comentar", async ({
  page,
  browser,
}) => {
  await signUp(page);
  await createSpace(page, "Reforma");
  const reader = await joinAs(browser, await invite(page, "Leitor"));
  await createTask(page, "Lixar a porta");
  await page.getByRole("link", { name: "Lixar a porta" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Lixar a porta" }),
  ).toBeVisible();
  await sendComment(page, "Lixa 120 na gaveta");
  await reader.goto(page.url());
  const log = reader.getByRole("log", { name: "Comentários da tarefa" });
  await expect(log.getByText("Lixa 120 na gaveta")).toHaveCount(1);
  await expect(reader.getByRole("button", { name: "Comentar" })).toHaveCount(0);
  await expect(
    log.getByRole("button", { name: /^Excluir comentário/ }),
  ).toHaveCount(0);
  await reader.close();
});

test("a recusa do comentário mostra o motivo na mensagem", async ({ page }) => {
  await signUp(page);
  await createSpace(page, "Reforma");
  await createTask(page, "Rebocar o muro");
  await page.getByRole("link", { name: "Rebocar o muro" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Rebocar o muro" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Comentar" }).click();
  const modal = page.getByRole("dialog", { name: "Novo comentário" });
  const field = modal.getByLabel("Comentário");
  await field.fill("Areia fina");
  await expect(modal.getByText("10 de 2000")).toBeVisible();
  await field.fill(`Areia fina${"a".repeat(1991)}`);
  await expect(field).toHaveValue(`Areia fina${"a".repeat(1990)}`);
  await expect(modal.getByText("2000 de 2000")).toBeVisible();

  await page.route("**/comentarios", (route) =>
    route.continue({ postData: JSON.stringify({ text: "a".repeat(2001) }) }),
  );
  await modal.getByRole("button", { name: "Enviar comentário" }).click();
  await expect(modal).toBeHidden();
  const log = page.getByRole("log", { name: "Comentários da tarefa" });
  await expect(log.getByText("Use até 2000 caracteres.")).toBeVisible();
  await expect(
    log.getByText("Não foi enviada. Confira a conexão e tente de novo."),
  ).toHaveCount(0);
});

test("a falha de rede depois de uma recusa mostra confira a conexão", async ({
  page,
}) => {
  await signUp(page);
  const lists = `${await parametersUrl(page)}/listas`;
  await page.goto(lists);
  await page.getByRole("button", { name: "Criar lista" }).click();
  const newList = page.getByRole("dialog", { name: "Criar lista" });
  await newList.getByLabel("Nome").fill("Obra");
  await newList.getByRole("button", { name: "Criar lista" }).click();
  await expect(page.getByRole("link", { name: "Obra" })).toBeVisible();

  await page.goto("/central");
  const other = await page.context().newPage();
  await other.goto(lists);
  await other.getByRole("link", { name: "Obra" }).click();
  await other.getByRole("button", { name: "Excluir lista" }).click();
  await other
    .getByRole("alertdialog", { name: "Excluir lista?" })
    .getByRole("button", { name: "Excluir lista" })
    .click();
  await expect(other.getByRole("link", { name: "Obra" })).toHaveCount(0);
  await other.close();

  const field = page.getByRole("textbox", { name: "Nova tarefa" });
  const failures = page.getByRole("alert");
  await field.fill("Comprar areia #obra");
  await field.press("Enter");
  await expect(
    failures.getByText("Não há lista obra neste espaço."),
  ).toBeVisible();

  await page.route("**/central/criar", (route) => route.abort());
  await field.fill("Comprar cimento");
  await field.press("Enter");
  await expect(
    failures.getByText(
      "A tarefa não foi criada. Confira a conexão e tente de novo.",
    ),
  ).toBeVisible();
  await expect(
    failures.getByText("Não há lista obra neste espaço."),
  ).toHaveCount(1);
});

test("se o link do convite não puder ser copiado, o link fica selecionado no campo", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("negado")) },
    });
  });
  await signUp(page);
  await createSpace(page, "Reforma");
  await page.goto(await teamUrl(page));
  await page.getByRole("button", { name: "Convidar pessoa" }).click();
  await page
    .getByRole("dialog", { name: "Convidar pessoa" })
    .getByRole("button", { name: "Gerar convite" })
    .click();
  const linkModal = page.getByRole("dialog", { name: "Link do convite" });
  await expect(
    linkModal.getByText("O link não aparece de novo."),
  ).toBeVisible();
  await linkModal.getByRole("button", { name: "Copiar" }).click();
  const field = linkModal.getByLabel("Link do convite");
  await expect(field).toHaveAccessibleDescription(
    /Não deu para copiar\. Pressione Ctrl\+C\./,
  );
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(/\/convites\//);
  expect(
    await field.evaluate(
      (input: HTMLInputElement) =>
        input.selectionStart === 0 && input.selectionEnd === input.value.length,
    ),
  ).toBe(true);
});

test("no espaço pessoal não aparecem Atribuídas a mim, o filtro Responsável nem Equipe", async ({
  page,
}) => {
  await signUp(page);
  await createTask(page, "Regar as plantas");
  await page.goto("/inicio");
  await expect(page.getByRole("heading", { name: "Atrasadas" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Atribuídas a mim" }),
  ).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Equipe" })).toHaveCount(0);
  await page.goto("/tarefas");
  await page.getByRole("button", { name: "Filtros" }).click();
  await expect(page.getByLabel("Lista")).toBeVisible();
  await expect(page.getByLabel("Responsável")).toHaveCount(0);
  await expect(
    page.getByRole("columnheader", { name: "Responsáveis" }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Regar as plantas" }).click();
  await expect(page.getByRole("heading", { name: "Histórico" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Comentários" })).toHaveCount(
    0,
  );
});

test("dá para criar um espaço, convidar e comentar só pelo teclado", async ({
  page,
}) => {
  await signUp(page);
  await page.goto("/inicio");
  await tabTo(page, "Espaço ativo Pessoal", "button");
  await page.keyboard.press("Enter");
  await tabTo(page, "Criar espaço", "button");
  await page.keyboard.press("Enter");
  const space = page.getByRole("dialog", { name: "Criar espaço" });
  await expect(space.getByLabel("Nome")).toBeFocused();
  await page.keyboard.type("Reforma");
  await page.keyboard.press("Enter");
  await expect(space).toBeHidden();

  await tabTo(page, "Equipe", "link");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Equipe" }),
  ).toBeVisible();
  await tabTo(page, "Convidar pessoa", "button");
  await page.keyboard.press("Enter");
  const modal = page.getByRole("dialog", { name: "Convidar pessoa" });
  await tabTo(page, "Gerar convite", "button", modal);
  await page.keyboard.press("Enter");
  await expect(modal).toBeHidden();
  const linkModal = page.getByRole("dialog", { name: "Link do convite" });
  await expect(linkModal.getByLabel("Link do convite")).toBeFocused();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await tabTo(page, "Copiar", "button", linkModal);
  await page.keyboard.press("Enter");
  await expect(
    linkModal.getByRole("status").filter({ hasText: "Copiado" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(linkModal).toBeHidden();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "/convites/",
  );

  await createTask(page, "Pedir orçamento");
  await tabTo(page, "Pedir orçamento", "link");
  await page.keyboard.press("Enter");
  await tabTo(page, "Comentar", "button");
  await page.keyboard.press("Enter");
  const comment = page.getByRole("dialog", { name: "Novo comentário" });
  await expect(comment.getByLabel("Comentário")).toBeFocused();
  await page.keyboard.type("Ligar para três lojas");
  await tabTo(page, "Enviar comentário", "button", comment);
  await page.keyboard.press("Enter");
  await expect(comment).toBeHidden();
  await expect(page.getByText("Ligar para três lojas")).toBeVisible();
});

function boardColumn(page: Page, name: string) {
  return page
    .getByRole("group", { name: "Tarefas por situação" })
    .getByRole("list", { name });
}

async function pressOn(page: Page, locator: ReturnType<Page["getByRole"]>) {
  await locator.focus();
  await page.keyboard.press("Enter");
}

test("no quadro, dá para mover cartão e coluna só pelo teclado, e cada movimento é anunciado", async ({
  page,
}) => {
  const violations = await watchCsp(page);
  await signUp(page);
  await createTask(page, "Comprar pão");
  await createTask(page, "Comprar água");
  await page.getByRole("link", { name: "Quadro" }).click();
  const todo = boardColumn(page, "A fazer");
  await expect(todo.getByRole("listitem")).toHaveText([
    /Comprar pão/,
    /Comprar água/,
  ]);
  await pressOn(
    page,
    todo.getByRole("button", { name: "Mover Comprar água para cima" }),
  );
  await expect(
    page.getByText("Movido para A fazer, posição 1 de 2"),
  ).toBeAttached();
  await expect(todo.getByRole("listitem")).toHaveText([
    /Comprar água/,
    /Comprar pão/,
  ]);
  await pressOn(
    page,
    todo
      .getByRole("listitem")
      .filter({ hasText: "Comprar pão" })
      .getByRole("button", { name: "Mover para" }),
  );
  await pressOn(page, page.getByRole("button", { name: "Feito", exact: true }));
  await expect(
    page.getByText("Movido para Feito, posição 1 de 1"),
  ).toBeAttached();
  await expect(boardColumn(page, "Feito").getByRole("listitem")).toHaveText([
    /Comprar pão/,
  ]);
  await pressOn(page, page.getByRole("button", { name: "Mover coluna Feito" }));
  await pressOn(page, page.getByRole("button", { name: "Para a esquerda" }));
  await expect(page.getByText("Coluna Feito na posição 1 de 2")).toBeAttached();
  await page.reload();
  await expect(
    page
      .getByRole("group", { name: "Tarefas por situação" })
      .getByRole("heading", { level: 2 }),
  ).toHaveText([/^Feito/, /^A fazer/]);
  await expect(todo.getByRole("listitem")).toHaveText([/Comprar água/]);
  await page.getByRole("link", { name: "Comprar pão" }).click();
  await expect(page.getByText("mudou a situação de")).toBeVisible();
  expect(violations).toEqual([]);
});

test("no quadro, dá para mover o cartão arrastando com o mouse e com o toque", async ({
  browser,
}) => {
  const context = await browser.newContext({ hasTouch: true });
  const page = await context.newPage();
  await signUp(page);
  await createTask(page, "Comprar pão");
  await createTask(page, "Comprar água");
  await page.goto("/tarefas?visao=quadro");
  const todo = boardColumn(page, "A fazer");
  const done = boardColumn(page, "Feito");
  const water = todo.getByRole("listitem").filter({ hasText: "Comprar água" });
  const from = (await water.getByText("Minhas tarefas").boundingBox())!;
  const to = (await done.boundingBox())!;
  await page.mouse.move(from.x + 8, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 30, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + 20, { steps: 10 });
  await page.mouse.up();
  await expect(done.getByRole("listitem")).toHaveText([/Comprar água/]);

  const bread = todo.getByRole("listitem").filter({ hasText: "Comprar pão" });
  const start = (await bread.getByText("Minhas tarefas").boundingBox())!;
  const target = (await done.boundingBox())!;
  const touch = await page.context().newCDPSession(page);
  const point = (x: number, y: number) => [{ x, y, id: 1 }];
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: point(start.x + 8, start.y + 8),
  });
  await page.waitForTimeout(700);
  for (let step = 1; step <= 10; step += 1)
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: point(
        start.x + 8 + ((target.x + target.width / 2 - start.x - 8) * step) / 10,
        start.y +
          8 +
          ((target.y + target.height - 10 - start.y - 8) * step) / 10,
      ),
    });
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(done.getByRole("listitem")).toHaveCount(2);
  await context.close();
});

test("no quadro, o Membro move cartões mas não colunas, e o Leitor não move nada", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await signUp(page);
  await createSpace(page, "Reforma");
  await createTask(page, "Medir as janelas");
  await page.goto("/tarefas?visao=quadro");
  await expect(
    page.getByRole("button", { name: "Mover coluna A fazer" }),
  ).toBeVisible();
  const member = await joinAs(browser, await invite(page, "Membro"));
  const reader = await joinAs(browser, await invite(page, "Leitor"));
  await member.goto("/tarefas?visao=quadro");
  await expect(
    member.getByRole("button", { name: "Mover para" }),
  ).toBeVisible();
  await expect(
    member.getByRole("button", { name: /^Mover coluna/ }),
  ).toHaveCount(0);
  await reader.goto("/tarefas?visao=quadro");
  await expect(
    reader.getByRole("link", { name: "Medir as janelas" }),
  ).toBeVisible();
  await expect(reader.getByRole("button", { name: /^Mover/ })).toHaveCount(0);
  await expect(
    reader.getByRole("button", { name: "Criar tarefa" }),
  ).toHaveCount(0);
  await expect(reader.getByLabel("Situação", { exact: true })).toHaveCount(0);
});

test("no quadro, o movimento recusado pelo servidor deixa o cartão no lugar e avisa", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await signUp(page);
  await createSpace(page, "Reforma");
  await createTask(page, "Medir as janelas");
  await createTask(page, "Comprar a tinta");
  const member = await joinAs(browser, await invite(page, "Membro"));
  await member.goto("/tarefas?visao=quadro");
  const todo = boardColumn(member, "A fazer");
  await expect(todo.getByRole("listitem")).toHaveText([
    /Medir as janelas/,
    /Comprar a tinta/,
  ]);
  await page.goto(await teamUrl(page));
  await page
    .getByRole("link", { name: /^pessoa/ })
    .last()
    .click();
  await page.getByRole("button", { name: "Editar papel" }).click();
  const role = page.getByRole("dialog", { name: "Editar papel" });
  await role.getByRole("radio", { name: "Leitor" }).check();
  await role.getByRole("button", { name: "Salvar papel" }).click();
  await expect(role).toBeHidden();
  await member
    .getByRole("button", { name: "Mover Comprar a tinta para cima" })
    .click();
  await expect(member.getByText("A tarefa não foi movida.")).toBeVisible();
  await expect(todo.getByRole("listitem")).toHaveText([
    /Medir as janelas/,
    /Comprar a tinta/,
  ]);
});

test("na Central de Entrada, dá para criar tarefas em sequência só pelo teclado, vendo a prévia e o motivo do bloqueio", async ({
  page,
}) => {
  const violations = await watchCsp(page);
  await signUp(page);
  await page.goto(`${await parametersUrl(page)}/listas`);
  await page.getByRole("button", { name: "Criar lista" }).click();
  const newList = page.getByRole("dialog", { name: "Criar lista" });
  await newList.getByLabel("Nome").fill("Casa Nova");
  await newList.getByRole("button", { name: "Criar lista" }).click();
  await expect(page.getByRole("link", { name: "Casa Nova" })).toBeVisible();

  await page.goto("/inicio");
  await tabTo(page, "Central de Entrada", "link");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Central de Entrada" }),
  ).toBeVisible();
  const guide = page.getByRole("complementary", { name: "Como escrever" });
  await expect(guide).toBeVisible();
  await expect(guide.getByText("Responsável", { exact: true })).toHaveCount(0);
  const field = page.getByRole("textbox", { name: "Nova tarefa" });
  await tabTo(page, "Nova tarefa", "textbox");
  await page.keyboard.type("Revisar contrato amanhã 14h !alta #casanova");
  await expect(field).toHaveAccessibleDescription(
    /Revisar contrato.*Casa Nova.*#casanova.*amanhã.*14:00.*14h.*Alta.*!alta/,
  );
  await expect(guide).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(
    page.getByText("Tarefa Revisar contrato criada em Casa Nova."),
  ).toBeAttached();
  const created = page.getByRole("table", { name: "Criadas agora" });
  await expect(
    created.getByRole("link", { name: "Revisar contrato" }),
  ).toBeVisible();

  await page.keyboard.type("Lavar a louça");
  await expect(field).toHaveAccessibleDescription(/Casa Nova/);
  await page.keyboard.press("Enter");
  await expect(created.getByRole("link")).toHaveText([
    "Lavar a louça",
    "Revisar contrato",
  ]);

  await page.keyboard.type("amanhã !alta");
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("amanhã !alta");
  await expect(field).toHaveAccessibleDescription(/Escreva o que é a tarefa\./);
  await expect(created.getByRole("link")).toHaveCount(2);

  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "Central de Entrada" }),
  ).toBeVisible();
  await expect(page.getByRole("table", { name: "Criadas agora" })).toHaveCount(
    0,
  );
  expect(violations).toEqual([]);
});

test("o voltar das páginas navega sem recarregar", async ({
  page,
  context,
}) => {
  await signUp(page);
  await createTask(page, "Regar as plantas");
  const taskUrl = (await page
    .getByRole("link", { name: "Regar as plantas" })
    .getAttribute("href")) as string;
  const parameters = (await parametersUrl(page)) as string;
  await page.goto(`${parameters}/situacoes`);
  const statusUrl = (await page
    .getByRole("link", { name: "A fazer" })
    .getAttribute("href")) as string;
  await page.goto(`${parameters}/listas`);
  const listUrl = (await page
    .getByRole("link", { name: "Minhas tarefas" })
    .getAttribute("href")) as string;
  await createSpace(page, "Reforma");
  const team = await teamUrl(page);
  await page.goto(team);
  const memberUrl = (await page
    .getByRole("table")
    .getByRole("link")
    .first()
    .getAttribute("href")) as string;
  const teamParameters = (await parametersUrl(page)) as string;

  for (const [url, label, destination] of [
    [`${teamParameters}/listas`, "Parâmetros", teamParameters],
    [`${teamParameters}/situacoes`, "Parâmetros", teamParameters],
    [`${teamParameters}/campos`, "Parâmetros", teamParameters],
    [memberUrl, "Equipe", team],
    [taskUrl, "Tarefas", "/tarefas"],
    [statusUrl, "Situações", `${parameters}/situacoes`],
    [listUrl, "Listas", `${parameters}/listas`],
  ]) {
    await page.goto(url);
    const back = page
      .getByRole("main")
      .getByRole("link", { name: label, exact: true });
    const opened = context.waitForEvent("page", { timeout: 10_000 });
    await back.click({ modifiers: ["ControlOrMeta"] });
    await (await opened).close();
    await expect(page).toHaveURL(url);
    await page.evaluate(() => Object.assign(window, { notReloaded: true }));
    await back.click();
    await expect(page).toHaveURL(destination);
    expect(await page.evaluate(() => "notReloaded" in window)).toBe(true);
  }
});

async function itemLinks(page: Page) {
  const title = "Regar as plantas";
  const main = page.getByRole("main");
  const item = (name: string | RegExp) =>
    main.getByRole("link", { name }).first();
  const at = (url: string, name: string | RegExp) => async () => {
    await page.goto(url);
    return item(name);
  };
  await signUp(page);
  const parameters = (await parametersUrl(page)) as string;

  return [
    [
      "Central de Entrada",
      async () => {
        await page.goto("/central");
        const field = page.getByRole("textbox", { name: "Nova tarefa" });
        await field.fill(`${title} hoje !alta`);
        await field.press("Enter");
        return item(title);
      },
    ],
    ["Início", at("/inicio", title)],
    ["Tarefas, tabela", at("/tarefas", title)],
    ["Tarefas, quadro", at("/tarefas?visao=quadro", title)],
    [
      "Tarefas, calendário",
      at("/tarefas?visao=calendario", /Regar as plantas/),
    ],
    ["Listas", at(`${parameters}/listas`, "Minhas tarefas")],
    ["Situações", at(`${parameters}/situacoes`, "A fazer")],
    [
      "Equipe",
      async () => {
        await createSpace(page, "Reforma");
        await page.goto(await teamUrl(page));
        return main.getByRole("table").getByRole("link").first();
      },
    ],
  ] as const;
}

test("abrir um item pela tabela, pelo quadro e pelo calendário navega sem recarregar", async ({
  page,
}) => {
  for (const [name, open] of await itemLinks(page)) {
    const link = await open();
    const destination = (await link.getAttribute("href")) as string;
    await page.evaluate(() => Object.assign(window, { notReloaded: true }));
    await link.click();
    await expect(page).toHaveURL(destination);
    expect
      .soft(await page.evaluate(() => "notReloaded" in window), name)
      .toBe(true);
  }
});

test("Ctrl+clique num item abre em outra aba", async ({ page, context }) => {
  for (const [name, open] of await itemLinks(page)) {
    const link = await open();
    const destination = (await link.getAttribute("href")) as string;
    const url = page.url();
    const opened = context.waitForEvent("page", { timeout: 10_000 });
    await link.click({ modifiers: ["ControlOrMeta"] });
    const tab = await opened;
    await expect(tab, name).toHaveURL(destination);
    await tab.close();
    await expect(page, name).toHaveURL(url);
  }
});

test("o mês sem tarefas mostra um só aviso", async ({ page }) => {
  await signUp(page);
  const warnings = page
    .getByRole("main")
    .getByText(/^Nenhum.* neste mês/)
    .filter({ visible: true });
  await page.goto("/tarefas?visao=calendario");
  await expect(page.getByRole("grid")).toBeVisible();
  await expect(warnings).toHaveCount(0);
  await page.getByRole("button", { name: "Ver em lista" }).click();
  await expect(warnings).toHaveText(["Nenhuma tarefa neste mês"]);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.reload();
  await expect(warnings).toHaveText(["Nenhuma tarefa neste mês"]);
});

test("os filtros de tarefas abrem pelo botão ao lado da busca", async ({
  page,
}) => {
  await signUp(page);
  await createTask(page, "Regar as plantas");
  await createTask(page, "Varrer a calçada");
  await page
    .getByRole("checkbox", { name: "Selecionar Regar as plantas" })
    .check();
  await page.getByRole("button", { name: "Agir na seleção" }).click();
  await page.getByRole("button", { name: "Concluir", exact: true }).click();
  const done = page.getByRole("link", { name: "Regar as plantas" });
  const pending = page.getByRole("link", { name: "Varrer a calçada" });
  await expect(done).toHaveCount(0);

  const table = page.getByRole("table", { name: "Tarefas" });
  const before = await table.boundingBox();
  await page.getByRole("button", { name: "Filtros" }).click();
  const panel = page.getByRole("dialog", { name: "Filtros" });
  await expect(panel).toBeVisible();
  expect((await table.boundingBox())!.y).toBe(before!.y);
  await panel.getByLabel("Situação").selectOption("concluidas");

  await expect(
    page.getByRole("button", { name: "Filtros, 1 em uso" }),
  ).toBeVisible();
  await expect(done).toBeVisible();
  await expect(pending).toHaveCount(0);
});

const scenes = (page: Page) => page.locator('svg[viewBox="0 0 320 240"]');

async function expectOnlyScene(page: Page, illustration: ComponentType) {
  await expect(scenes(page)).toHaveCount(1);
  await expect(scenes(page)).toBeVisible();
  expect(await scenes(page).evaluate((scene) => scene.outerHTML)).toBe(
    renderToStaticMarkup(createElement(illustration)),
  );
}

async function completeTask(page: Page, title: string) {
  await page.getByRole("checkbox", { name: `Selecionar ${title}` }).check();
  await page.getByRole("button", { name: "Agir na seleção" }).click();
  await page.getByRole("button", { name: "Concluir", exact: true }).click();
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
}

test("cada situação mostra a própria ilustração e passa no axe e na CSP", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const violations = await watchCsp(page);
  await signUp(page);
  const personal = await parametersUrl(page);
  await createTask(page, "Regar as plantas");
  await completeTask(page, "Regar as plantas");
  await createSpace(page, "Reforma");
  await createTask(page, "Comprar a tinta");
  const taskUrl = (await page
    .getByRole("link", { name: "Comprar a tinta" })
    .getAttribute("href")) as string;
  const link = await invite(page, "Membro");
  await (await joinAs(browser, link)).close();
  await createSpace(page, "Mudança");
  const empty = await parametersUrl(page);

  await page.goto("/aparencia");
  await Promise.all([
    page.waitForResponse("**/preferencias"),
    page.getByRole("radio", { name: "Sempre abertas" }).click(),
  ]);

  const situations: [string, ComponentType, () => Promise<unknown>][] = [
    ["Entrar", SignInIllustration, () => page.goto("/entrar")],
    ["Criar conta", WelcomeIllustration, () => page.goto("/criar-conta")],
    ["Como começar", ExplainIllustration, () => page.goto("/inicio")],
    [
      "nenhuma pendente",
      AllCaughtUpIllustration,
      async () => {
        await page.goto(`${personal}`);
        await page.goto("/tarefas");
      },
    ],
    [
      "ainda sem tarefa",
      EmptyListIllustration,
      async () => {
        await page.goto(`${empty}`);
        await page.goto("/tarefas");
      },
    ],
    [
      "mês sem tarefa",
      EmptyCalendarIllustration,
      async () => {
        await page.goto("/tarefas?visao=calendario");
        await page.getByRole("button", { name: "Ver em lista" }).click();
      },
    ],
    ["sem comentário", EmptyConversationIllustration, () => page.goto(taskUrl)],
    [
      "convite usado",
      InviteExpiredIllustration,
      () => page.goto(new URL(link).pathname),
    ],
  ];
  for (const [name, illustration, open] of situations)
    await test.step(name, async () => {
      await open();
      await expectOnlyScene(page, illustration);
    });
  expect(violations).toEqual([]);

  const found: string[] = [];
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const [name, , open] of situations) {
      await open();
      await expect(scenes(page)).toBeVisible();
      found.push(
        ...(await axeViolations(page)).map(
          (violation) => `${colorScheme} ${name} ${violation}`,
        ),
      );
    }
  }
  expect(found).toEqual([]);
});

test("o tutorial mostra a ilustração só no primeiro passo", async ({
  page,
}) => {
  const violations = await watchCsp(page);
  await signUp(page);
  await createTask(page, "Regar as plantas");
  await page.goto("/tarefas");
  await page.getByRole("button", { name: "Ver tutorial" }).click();
  await expect(page.getByText("Crie", { exact: true })).toBeVisible();
  await expectOnlyScene(page, ExplainIllustration);
  expect(violations).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole("button", { name: "Próximo" }).click();
  await expect(page.getByText("Filtre", { exact: true })).toBeVisible();
  await expect(scenes(page)).toHaveCount(0);
});

test("a 320px, o campo de usuário aparece sem rolar em Entrar e em Criar conta", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const url of ["/entrar", "/criar-conta"]) {
    await page.goto(url);
    await expect(scenes(page)).toBeVisible();
    await expect(page.getByLabel("Usuário")).toBeInViewport({ ratio: 1 });
  }
});

test("o convite indisponível diz o motivo, não oferece entrar e leva ao Início", async ({
  page,
  browser,
}) => {
  await signUp(page);
  await createSpace(page, "Reforma");
  const link = await invite(page, "Membro");
  await (await joinAs(browser, link)).close();
  await page.goto(link);
  await expect(
    page.getByText("Este convite já foi usado. Peça um novo a quem convidou."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Entrar no espaço" }),
  ).toHaveCount(0);
  await expect(page.getByText("Convidado por")).toHaveCount(0);
  await page.getByRole("link", { name: "Ir ao Início" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Início" }),
  ).toBeVisible();
});

test("abrir pelo endereço a Equipe de outro espaço mostra o nome dele no menu", async ({
  page,
}) => {
  await signUp(page);
  await createSpace(page, "Reforma");
  const team = await teamUrl(page);
  await createSpace(page, "Mudança");
  await page.goto(team);
  await expect(
    page.getByRole("button", { name: /^Espaço ativo/ }),
  ).toContainText("Reforma");
});
