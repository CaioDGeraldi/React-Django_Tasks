import {
  Shell,
  Toast,
  type LinkComponent,
  type NavigationItem,
  type NavigationSection,
  type ToastMessage,
} from "@caiodgeraldi/goose";
import { Link, router, usePage } from "@inertiajs/react";
import { useEffect, useState, type ReactNode } from "react";
import { post } from "./post";
import type { SharedProps } from "./types";

const home: NavigationItem = { label: "Início", href: "/inicio", icon: "home" };
const tasks: NavigationItem = {
  label: "Tarefas",
  href: "/tarefas",
  icon: "list",
};

export const brand = {
  name: "Tarefas",
  mark: (
    <svg
      viewBox="0 0 32 32"
      width="32"
      height="32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      aria-hidden="true"
    >
      <rect x="4" y="4" width="24" height="24" rx="7" />
      <path
        d="M10.5 16.5l4 4 7-9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
};

function applyAppearance({
  theme,
  textSize,
  colorVision,
}: SharedProps["preferences"]) {
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
  root.setAttribute("data-text-size", textSize);
  root.setAttribute("data-color-vision", colorVision);
}

export function AppLayout({ children }: { children: ReactNode }) {
  const page = usePage<SharedProps>();
  const { spaces, preferences, user } = page.props;
  const [toast, setToast] = useState<ToastMessage>();
  const [shortcutHrefs, setShortcutHrefs] = useState(
    preferences.shortcuts.length
      ? preferences.shortcuts
      : [home.href, tasks.href],
  );
  const flashMessages = (page.flash as { messages?: { message: string }[] })
    .messages;

  useEffect(() => applyAppearance(preferences), [preferences]);

  useEffect(() => {
    if (flashMessages?.length)
      setToast({ message: flashMessages[flashMessages.length - 1].message });
  }, [flashMessages]);

  const space = spaces.find(({ active }) => active) ?? spaces[0];
  const parameters: NavigationItem = {
    label: "Parâmetros",
    href: `/espacos/${space.id}/parametros`,
    icon: "preferences",
  };
  const sections: NavigationSection[] = [
    { label: "Ferramentas", icon: "document", items: [tasks] },
    ...(space.isOwner
      ? [{ label: "Gestão", icon: "archive" as const, items: [parameters] }]
      : []),
  ];
  const shortcutOptions = [home, tasks, ...(space.isOwner ? [parameters] : [])];

  return (
    <>
      <Shell
        brand={brand}
        context={{
          label: "Espaço ativo",
          value: String(space.id),
          options: spaces.map(({ id, name }) => ({
            value: String(id),
            label: name,
          })),
          onChange: () => {},
        }}
        home={home}
        sections={sections}
        shortcuts={shortcutOptions.filter(({ href }) =>
          shortcutHrefs.includes(href),
        )}
        shortcutOptions={shortcutOptions}
        onShortcutsChange={(hrefs) => {
          setShortcutHrefs(hrefs);
          void post("/preferencias", { shortcuts: hrefs }).catch(() => {});
        }}
        currentHref={
          /^\/(listas|situacoes)\//.test(page.url) ? parameters.href : page.url
        }
        linkComponent={Link as LinkComponent}
        defaultCollapsed={preferences.menuCollapsed}
        defaultOpenSections={sections.map(({ label }) => label)}
        onCollapsedChange={(collapsed) =>
          void post("/preferencias", { menu_collapsed: collapsed }).catch(
            () => {},
          )
        }
        account={{
          name: user?.name ?? "",
          actions: [
            { label: "Aparência", href: "/aparencia" },
            { label: "Sair", onClick: () => router.post("/sair") },
          ],
        }}
      >
        {children}
      </Shell>
      <Toast toast={toast} onDismiss={() => setToast(undefined)} />
    </>
  );
}

export const withAppLayout = (page: ReactNode) => <AppLayout>{page}</AppLayout>;
