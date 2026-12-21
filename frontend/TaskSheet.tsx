import {
  Banner,
  Button,
  DateField,
  ErrorSummary,
  FieldGroup,
  Form,
  NumberField,
  QuickEntry,
  Section,
  SelectField,
  Sheet,
  TextAreaField,
  TextField,
} from "@caiodgeraldi/goose";
import { router, usePage } from "@inertiajs/react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { post } from "./post";
import { withTask } from "./TaskRows";
import type { SharedProps, TaskDetail } from "./types";

const priorities = [
  { value: "none", label: "Nenhuma" },
  { value: "low", label: "Baixa" },
  { value: "medium", label: "Média" },
  { value: "high", label: "Alta" },
];

const errorLabels: Record<string, string> = {
  title: "Título",
  status: "Situação",
  priority: "Prioridade",
  due_date: "Vencimento",
  due_time: "Horário",
  start_date: "Início",
  location: "Local",
  duration_minutes: "Duração",
  tags: "Etiquetas",
  notes: "Anotações",
};

function initialValues(task: TaskDetail) {
  return {
    title: task.title,
    status: String(task.statusId),
    priority: task.priority,
    due_date: task.dueDate ?? "",
    due_time: task.dueTime ?? "",
    start_date: task.startDate ?? "",
    notes: task.notes,
    location: task.location,
    hours: task.duration ? String(task.duration.hours) : undefined,
    minutes: task.duration ? String(task.duration.minutes) : undefined,
    tags: task.tags,
  };
}

export function TaskSheet({ task }: { task: TaskDetail | null }) {
  const { url } = usePage();
  const [dirty, setDirty] = useState(false);
  const close = () => {
    setDirty(false);
    router.get(
      withTask(url),
      {},
      { preserveScroll: true, preserveState: true },
    );
  };
  return (
    <Sheet
      title="Tarefa"
      open={Boolean(task)}
      onClose={close}
      primaryAction={
        task
          ? { label: "Salvar tarefa", type: "submit", form: "task-form" }
          : undefined
      }
      unsavedChanges={dirty}
    >
      {task && (
        <TaskForm
          key={task.id}
          task={task}
          onSaved={close}
          onDirtyChange={setDirty}
        />
      )}
    </Sheet>
  );
}

function TaskForm({
  task,
  onSaved,
  onDirtyChange,
}: {
  task: TaskDetail;
  onSaved: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { errors, today } = usePage<SharedProps>().props;
  const [values, setValues] = useState(() => initialValues(task));
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const askedToDelete = useRef(false);
  const deleteQuestion = useRef<HTMLParagraphElement>(null);
  const deleteButton = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirmingDelete) {
      askedToDelete.current = true;
      deleteQuestion.current?.focus({ preventScroll: true });
      deleteQuestion.current?.parentElement?.scrollIntoView({
        block: "nearest",
      });
    } else if (askedToDelete.current)
      deleteButton.current?.querySelector("button")?.focus();
  }, [confirmingDelete]);
  const set = (field: keyof typeof values) => (value: string) => {
    setValues({ ...values, [field]: value });
    onDirtyChange(true);
  };
  const onText =
    (field: keyof typeof values) => (event: { target: { value: string } }) =>
      set(field)(event.target.value);
  const fieldErrors = Object.entries(errors).filter(
    ([field]) => field in errorLabels,
  );

  function save(event: { preventDefault: () => void }) {
    event.preventDefault();
    const { hours, minutes, ...rest } = values;
    const data = task.duration
      ? { ...rest, duration_minutes: { hours, minutes } }
      : rest;
    post(`/tarefas/${task.id}/salvar`, data).then(onSaved, () => {});
  }

  return (
    <div className="stack">
      <Form id="task-form" onSubmit={save} noValidate>
        <ErrorSummary
          errors={fieldErrors.map(([field, message]) => ({
            message: `${errorLabels[field]}: ${message}`,
            fieldId: `task-${field}`,
          }))}
        />
        <TextField
          id="task-title"
          label="Título"
          value={values.title}
          onChange={onText("title")}
          error={errors.title}
        />
        <SelectField
          id="task-status"
          label="Situação"
          value={values.status}
          onChange={onText("status")}
          options={task.statuses.map((status) => ({
            value: String(status.id),
            label: status.name,
          }))}
          error={errors.status}
        />
        <SelectField
          id="task-priority"
          label="Prioridade"
          value={values.priority}
          onChange={onText("priority")}
          options={priorities}
          error={errors.priority}
        />
        <Section title="Prazo">
          <DateField
            id="task-due_date"
            label="Vencimento"
            optional
            today={today}
            value={values.due_date}
            onValueChange={set("due_date")}
            error={errors.due_date}
          />
          <TextField
            id="task-due_time"
            label="Horário"
            optional
            inputMode="numeric"
            help="Como 14:30."
            value={values.due_time}
            onChange={onText("due_time")}
            error={errors.due_time}
          />
          <DateField
            id="task-start_date"
            label="Início"
            optional
            today={today}
            value={values.start_date}
            onValueChange={set("start_date")}
            error={errors.start_date}
          />
        </Section>
        {(task.location !== undefined ||
          task.duration ||
          task.tags !== undefined) && (
          <Section title="Local, duração e etiquetas">
            {task.location !== undefined && (
              <TextField
                id="task-location"
                label="Local"
                optional
                value={values.location}
                onChange={onText("location")}
                error={errors.location}
              />
            )}
            {task.duration && (
              <FieldGroup>
                <NumberField
                  id="task-duration_minutes"
                  label="Horas"
                  optional
                  width="half"
                  value={values.hours}
                  onChange={onText("hours")}
                  error={errors.duration_minutes}
                />
                <NumberField
                  id="task-minutes"
                  label="Minutos"
                  optional
                  width="half"
                  value={values.minutes}
                  onChange={onText("minutes")}
                />
              </FieldGroup>
            )}
            {task.tags !== undefined && (
              <TextField
                id="task-tags"
                label="Etiquetas"
                optional
                help="Separe com vírgulas."
                value={values.tags}
                onChange={onText("tags")}
                error={errors.tags}
              />
            )}
          </Section>
        )}
        <TextAreaField
          id="task-notes"
          label="Anotações"
          optional
          value={values.notes}
          onChange={onText("notes")}
          error={errors.notes}
        />
      </Form>
      <Steps task={task} />
      {confirmingDelete ? (
        <div
          className="inline-confirm"
          role="group"
          aria-labelledby="delete-question"
        >
          <p id="delete-question" ref={deleteQuestion} tabIndex={-1}>
            Excluir “{task.title}”? As etapas e anotações se perdem.
          </p>
          <div className="row-actions">
            <Button
              label="Excluir tarefa"
              variant="danger"
              onClick={() => router.post(`/tarefas/${task.id}/excluir`)}
            />
            <Button
              label="Manter tarefa"
              variant="secondary"
              onClick={() => setConfirmingDelete(false)}
            />
          </div>
        </div>
      ) : (
        <div ref={deleteButton}>
          <Button
            label="Excluir tarefa"
            icon="delete"
            variant="danger"
            onClick={() => setConfirmingDelete(true)}
          />
        </div>
      )}
    </div>
  );
}

function focusWhereTheStepWas(index: number) {
  const boxes = document.querySelectorAll<HTMLElement>(
    ".task-steps input[type='checkbox']",
  );
  const target =
    boxes[Math.min(index, boxes.length - 1)] ??
    document.getElementById("new-step");
  target?.focus();
}

function Steps({ task }: { task: TaskDetail }) {
  const { errors } = usePage<SharedProps>().props;
  const [failed, setFailed] = useState(false);

  function toggle(step: TaskDetail["steps"][number]) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const box = event.currentTarget;
      setFailed(false);
      post(`/etapas/${step.id}/concluir`).catch(() => {
        box.checked = step.done;
        setFailed(true);
      });
    };
  }

  function remove(step: TaskDetail["steps"][number], index: number) {
    setFailed(false);
    post(`/etapas/${step.id}/excluir`).then(
      () => focusWhereTheStepWas(index),
      () => setFailed(true),
    );
  }

  return (
    <Section title="Etapas">
      {failed && (
        <Banner
          tone="danger"
          title="A etapa não mudou"
          onDismiss={() => setFailed(false)}
        >
          <p>Confira a conexão e tente de novo.</p>
        </Banner>
      )}
      {task.steps.length > 0 && (
        <ul className="task-list task-steps">
          {task.steps.map((step, index) => (
            <li
              key={step.id}
              className={step.done ? "task-row is-done" : "task-row"}
            >
              <span className="task-check">
                <input
                  type="checkbox"
                  defaultChecked={step.done}
                  aria-label={
                    step.done
                      ? `Reabrir ${step.title}`
                      : `Concluir ${step.title}`
                  }
                  onChange={toggle(step)}
                />
              </span>
              <span className="task-title task-link">{step.title}</span>
              <Button
                label="Excluir"
                aria-label={`Excluir ${step.title}`}
                variant="tertiary"
                onClick={() => remove(step, index)}
              />
            </li>
          ))}
        </ul>
      )}
      <QuickEntry
        id="new-step"
        label="Nova etapa"
        help="Pressione Enter para adicionar."
        error={errors.step}
        onSubmit={(title) => post(`/tarefas/${task.id}/etapas`, { title })}
      />
    </Section>
  );
}
