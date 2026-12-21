import { Banner } from "@caiodgeraldi/goose";
import { Link, usePage } from "@inertiajs/react";
import { useState, type ChangeEvent } from "react";
import { post } from "./post";
import type { TaskSummary } from "./types";

const priorityNames = {
  none: "",
  low: "Prioridade baixa",
  medium: "Prioridade média",
  high: "Prioridade alta",
};

export const shownDate = (date: string) => date.split("-").reverse().join("/");

export function withTask(url: string, taskId?: number) {
  const [path, query = ""] = url.split("?");
  const params = new URLSearchParams(query);
  if (taskId) params.set("tarefa", String(taskId));
  else params.delete("tarefa");
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

function focusWhereTheTaskWas(group: string, index: number) {
  const boxes = document.querySelectorAll<HTMLElement>(
    `[data-task-group="${group}"] input[type="checkbox"]`,
  );
  const target =
    boxes[Math.min(index, boxes.length - 1)] ??
    document.querySelector<HTMLElement>("details > summary") ??
    document.querySelector<HTMLElement>(".task-list input[type='checkbox']");
  target?.focus();
}

export function TaskRows({
  tasks,
  showList,
  tutorialTargets = false,
}: {
  tasks: TaskSummary[];
  showList: boolean;
  tutorialTargets?: boolean;
}) {
  const { url } = usePage();
  const [failed, setFailed] = useState(false);
  const group = tasks[0]?.done ? "completed" : "pending";

  function toggle(task: TaskSummary, index: number) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const box = event.currentTarget;
      const hadFocus = document.activeElement === box;
      setFailed(false);
      post(`/tarefas/${task.id}/concluir`).then(
        () => {
          if (hadFocus) focusWhereTheTaskWas(group, index);
        },
        () => {
          box.checked = task.done;
          setFailed(true);
        },
      );
    };
  }

  return (
    <>
      {failed && (
        <Banner
          tone="danger"
          title="A tarefa não mudou"
          onDismiss={() => setFailed(false)}
        >
          <p>Confira a conexão e tente de novo.</p>
        </Banner>
      )}
      <ul className="task-list" data-task-group={group}>
        {tasks.map((task, index) => (
          <li
            key={`${task.id}-${task.done}`}
            className={task.done ? "task-row is-done" : "task-row"}
          >
            <span className="task-check">
              <input
                id={tutorialTargets && index === 0 ? "first-task" : undefined}
                type="checkbox"
                defaultChecked={task.done}
                aria-label={
                  task.done ? `Reabrir ${task.title}` : `Concluir ${task.title}`
                }
                onChange={toggle(task, index)}
              />
            </span>
            <Link
              id={
                tutorialTargets && index === 0 ? "first-task-link" : undefined
              }
              href={withTask(url, task.id)}
              className="task-link"
              preserveScroll
              preserveState
            >
              <span className="task-title">{task.title}</span>
              <TaskMeta task={task} showList={showList} />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function TaskMeta({
  task,
  showList,
}: {
  task: TaskSummary;
  showList: boolean;
}) {
  const parts = [
    showList && task.listName,
    task.dueDate &&
      `Vence ${shownDate(task.dueDate)}${task.dueTime ? `, às ${task.dueTime}` : ""}`,
    priorityNames[task.priority],
  ].filter(Boolean);
  if (!parts.length && !task.overdue) return null;
  return (
    <span className="task-meta">
      {task.overdue && <span className="task-overdue">Atrasada</span>}
      {parts.map((part) => (
        <span key={String(part)}>{part}</span>
      ))}
    </span>
  );
}
