import {
  Shell,
  TextField,
  Toast,
  type LinkComponent,
  type NavigationItem,
  type NavigationSection,
  type ToastMessage,
} from "@caiodgeraldi/goose";
import { Link, router, usePage } from "@inertiajs/react";
import { useEffect, useState, type ReactNode } from "react";
import { FormModal, useErrors, useFormValues } from "./FormModal";
import { post } from "./post";
import type { SharedProps } from "./types";

const home: NavigationItem = { label: "Início", href: "/inicio", icon: "home" };
const tasks: NavigationItem = {
  label: "Tarefas",
  href: "/tarefas",
  icon: "list",
};
const entry: NavigationItem = {
  label: "Central de Entrada",
  href: "/central",
  icon: "send",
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
  const [creatingSpace, setCreatingSpace] = useState(false);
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

  function closeMobileMenuThenCreateSpace() {
    document.querySelector("dialog:modal")?.dispatchEvent(new Event("cancel"));
    setCreatingSpace(true);
  }

  const space = spaces.find(({ active }) => active) ?? spaces[0];
  const parameters: NavigationItem = {
    label: "Parâmetros",
    href: `/espacos/${space.id}/parametros`,
    icon: "preferences",
  };
  const team: NavigationItem = {
    label: "Equipe",
    href: `/espacos/${space.id}/equipe`,
    icon: "people",
  };
  const tools = space.role === "reader" ? [tasks] : [tasks, entry];
  const management = [
    ...(space.role === "reader" ? [] : [parameters]),
    ...(space.personal ? [] : [team]),
  ];
  const sections: NavigationSection[] = [
    { label: "Ferramentas", icon: "document", items: tools },
    ...(management.length
      ? [{ label: "Gestão", icon: "archive" as const, items: management }]
      : []),
  ];
  const shortcutOptions = [home, ...tools, ...management];

  return (
    <>
      <Shell
        brand={brand}
        context={{
          label: "Espaço ativo",
          value: String(space.id),
          options: [
            ...spaces.map(({ id, name }) => ({
              value: String(id),
              label: name,
            })),
            { value: "criar", label: "Criar espaço" },
          ],
          onChange: (value) =>
            value === "criar"
              ? closeMobileMenuThenCreateSpace()
              : router.post("/espacos/ativo", { space: value }),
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
      {creatingSpace && (
        <SpaceModal
          title="Criar espaço"
          url="/espacos/criar"
          name=""
          onClose={() => setCreatingSpace(false)}
        />
      )}
    </>
  );
}

export function SpaceModal({
  title,
  url,
  name,
  onClose,
}: {
  title: string;
  url: string;
  name: string;
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text } = useFormValues({ name });
  return (
    <FormModal
      id="space-form"
      title={title}
      submitLabel={title}
      url={url}
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <TextField
        id="space-name"
        label="Nome"
        maxLength={80}
        value={values.name}
        onChange={text("name")}
        error={errors.space_name}
      />
    </FormModal>
  );
}

export const withAppLayout = (page: ReactNode) => <AppLayout>{page}</AppLayout>;
