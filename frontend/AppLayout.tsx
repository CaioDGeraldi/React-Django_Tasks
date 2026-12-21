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

const home: NavigationItem = { label: "Hoje", href: "/hoje", icon: "home" };

const views: NavigationSection = {
  label: "Tarefas",
  icon: "pending",
  items: [
    { label: "Importante", href: "/importante", icon: "info" },
    { label: "Planejado", href: "/planejado", icon: "busy" },
    { label: "Todas", href: "/todas", icon: "selected" },
    { label: "Calendário", href: "/calendario", icon: "calendar" },
  ],
};

const shortcuts: NavigationItem[] = [home, views.items[2], views.items[3]];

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
  const flashMessages = (page.flash as { messages?: { message: string }[] })
    .messages;

  useEffect(() => applyAppearance(preferences), [preferences]);

  useEffect(() => {
    if (flashMessages?.length)
      setToast({ message: flashMessages[flashMessages.length - 1].message });
  }, [flashMessages]);

  const sections: NavigationSection[] = [
    views,
    ...spaces.map((space) => ({
      label: space.name,
      icon: "activeContext" as const,
      items: [
        ...space.lists.map((list) => ({
          label: list.name,
          href: `/listas/${list.id}`,
          icon: "list" as const,
        })),
        {
          label: "Listas",
          href: `/espacos/${space.id}/listas`,
          icon: "document" as const,
        },
        ...(space.isOwner
          ? [
              {
                label: "Parâmetros",
                href: `/espacos/${space.id}/parametros`,
                icon: "preferences" as const,
              },
            ]
          : []),
      ],
    })),
  ];

  const currentList = spaces
    .flatMap((space) => space.lists)
    .find((list) => page.url.startsWith(`/listas/${list.id}`));

  return (
    <div className={`context-${currentList?.color ?? "amber"}`}>
      <Shell
        brand={brand}
        home={home}
        sections={sections}
        shortcuts={shortcuts}
        currentHref={page.url}
        linkComponent={Link as LinkComponent}
        defaultCollapsed={preferences.menuCollapsed}
        defaultOpenSections={sections.map(({ label }) => label)}
        onCollapsedChange={(collapsed) =>
          void post("/preferencias", { menu_collapsed: collapsed }).catch(
            () => {},
          )
        }
        help={<p>Digite a tarefa na lista e pressione Enter.</p>}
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
    </div>
  );
}

export const withAppLayout = (page: ReactNode) => <AppLayout>{page}</AppLayout>;
