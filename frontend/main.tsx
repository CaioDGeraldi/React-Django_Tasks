import "@caiodgeraldi/goose/goose.css";
import "./app.css";
import { createInertiaApp, type ResolvedComponent } from "@inertiajs/react";

const pages = import.meta.glob<{ default: ResolvedComponent }>(
  "./pages/*.tsx",
  { eager: true },
);

void createInertiaApp({
  progress: false,
  title: (title) => (title ? `${title} · Tarefas` : "Tarefas"),
  resolve: (name) => pages[`./pages/${name}.tsx`].default,
});
