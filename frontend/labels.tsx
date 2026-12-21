import { Button } from "@caiodgeraldi/goose";
import { router } from "@inertiajs/react";
import type { MouseEvent } from "react";
import type { ListColor, Priority } from "./types";

export const priorityNames: Record<Priority, string> = {
  high: "Alta",
  medium: "Média",
  low: "Baixa",
  none: "Nenhuma",
};

export const priorityOptions = (["none", "low", "medium", "high"] as const).map(
  (value) => ({ value, label: priorityNames[value] }),
);

export const shownDate = (date: string) => date.split("-").reverse().join("/");

export const dueText = (date: string | null, time: string | null) =>
  date ? `${shownDate(date)}${time ? `, às ${time}` : ""}` : "Sem vencimento";

export const countText = (count: number) =>
  count === 1 ? "1 tarefa" : `${count} tarefas`;

export function ListName({ name, color }: { name: string; color: ListColor }) {
  return (
    <span className={`list-name list-${color}`}>
      <span className="color-dot" aria-hidden="true" />
      {name}
    </span>
  );
}

export function EditButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <div className="card-action">
      <Button
        label="Editar"
        aria-label={label}
        variant="secondary"
        onClick={onClick}
      />
    </div>
  );
}

export function visit(href: string) {
  return {
    href,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.button)
        return;
      event.preventDefault();
      router.visit(href);
    },
  };
}
