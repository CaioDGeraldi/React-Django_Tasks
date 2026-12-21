import {
  Banner,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  DataList,
  DateField,
  FieldGroup,
  NumberField,
  Page,
  SelectField,
  TextAreaField,
  TextField,
} from "@caiodgeraldi/goose";
import { router, usePage } from "@inertiajs/react";
import { useState } from "react";
import { withAppLayout } from "../AppLayout";
import { FormModal, useErrors, useFormValues } from "../FormModal";
import {
  EditButton,
  ListName,
  priorityNames,
  priorityOptions,
  shownDate,
  visit,
} from "../labels";
import { post } from "../post";
import type { Option, SharedProps, TaskDetail } from "../types";

type Props = SharedProps & {
  task: TaskDetail;
  lists: Option[];
  statuses: Option[];
};

type Step = TaskDetail["steps"][number];

type Editing =
  | "details"
  | "dates"
  | "notes"
  | "more"
  | "new-step"
  | { step: Step }
  | undefined;

function durationText(minutes: number | null | undefined) {
  if (!minutes) return "Sem duração";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && `${hours} h`, rest && `${rest} min`]
    .filter(Boolean)
    .join(" ");
}

export default function Task() {
  const { task, lists, statuses } = usePage<Props>().props;
  const [editing, setEditing] = useState<Editing>();
  const [deleting, setDeleting] = useState(false);
  const close = () => setEditing(undefined);
  const hasMoreFields =
    task.location !== undefined ||
    task.durationMinutes !== undefined ||
    task.tags !== undefined;

  return (
    <Page
      title={task.title}
      backLink={{ label: "Tarefas", ...visit("/tarefas") }}
      primaryAction={{
        label: task.done ? "Reabrir" : "Concluir",
        icon: task.done ? "refresh" : "selected",
        onClick: () =>
          void post(
            `/tarefas/${task.id}/${task.done ? "reabrir" : "concluir"}`,
          ).catch(() => {}),
      }}
      secondaryActions={[
        {
          label: "Excluir tarefa",
          icon: "delete",
          variant: "danger",
          onClick: () => setDeleting(true),
        },
      ]}
    >
      <div className="stack">
        <Card title="Detalhes">
          <DataList
            items={[
              {
                label: "Lista",
                value: <ListName name={task.listName} color={task.listColor} />,
              },
              { label: "Situação", value: task.statusName },
              { label: "Prioridade", value: priorityNames[task.priority] },
            ]}
          />
          <EditButton
            label="Editar detalhes"
            onClick={() => setEditing("details")}
          />
        </Card>
        <Card title="Datas">
          <DataList
            items={[
              {
                label: "Início",
                value: task.startDate
                  ? shownDate(task.startDate)
                  : "Sem início",
              },
              {
                label: "Vencimento",
                value: task.dueDate
                  ? shownDate(task.dueDate)
                  : "Sem vencimento",
              },
              { label: "Horário", value: task.dueTime ?? "Sem horário" },
            ]}
          />
          <EditButton
            label="Editar datas"
            onClick={() => setEditing("dates")}
          />
        </Card>
        <Card title="Anotações">
          <p className="notes">{task.notes || "Sem anotações"}</p>
          <EditButton
            label="Editar anotações"
            onClick={() => setEditing("notes")}
          />
        </Card>
        {hasMoreFields && (
          <Card title="Mais campos">
            <DataList
              items={[
                ...(task.location !== undefined
                  ? [{ label: "Local", value: task.location || "Sem local" }]
                  : []),
                ...(task.durationMinutes !== undefined
                  ? [
                      {
                        label: "Duração",
                        value: durationText(task.durationMinutes),
                      },
                    ]
                  : []),
                ...(task.tags !== undefined
                  ? [
                      {
                        label: "Etiquetas",
                        value: task.tags.join(", ") || "Sem etiquetas",
                      },
                    ]
                  : []),
              ]}
            />
            <EditButton
              label="Editar mais campos"
              onClick={() => setEditing("more")}
            />
          </Card>
        )}
        <Steps
          task={task}
          onAdd={() => setEditing("new-step")}
          onEdit={(step) => setEditing({ step })}
        />
      </div>
      {editing === "details" && (
        <DetailsModal
          task={task}
          lists={lists}
          statuses={statuses}
          onClose={close}
        />
      )}
      {editing === "dates" && <DatesModal task={task} onClose={close} />}
      {editing === "notes" && <NotesModal task={task} onClose={close} />}
      {editing === "more" && <MoreFieldsModal task={task} onClose={close} />}
      {editing === "new-step" && <StepModal task={task} onClose={close} />}
      {typeof editing === "object" && (
        <StepModal task={task} step={editing.step} onClose={close} />
      )}
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Excluir tarefa?"
        confirmAction={{
          label: "Excluir tarefa",
          icon: "delete",
          onClick: () => router.post(`/tarefas/${task.id}/excluir`),
        }}
      >
        <p>“{task.title}” e as etapas dela serão excluídas.</p>
      </ConfirmDialog>
    </Page>
  );
}

function Steps({
  task,
  onAdd,
  onEdit,
}: {
  task: TaskDetail;
  onAdd: () => void;
  onEdit: (step: Step) => void;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <Card title="Etapas">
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
        <ul className="step-list">
          {task.steps.map((step) => (
            <li key={`${step.id}-${step.done}`}>
              <CheckboxField
                id={`step-${step.id}`}
                label={step.title}
                defaultChecked={step.done}
                onChange={(event) => {
                  const box = event.currentTarget;
                  setFailed(false);
                  post(`/etapas/${step.id}/concluir`).catch(() => {
                    box.checked = step.done;
                    setFailed(true);
                  });
                }}
              />
              <Button
                label="Editar"
                aria-label={`Editar etapa ${step.title}`}
                variant="tertiary"
                onClick={() => onEdit(step)}
              />
            </li>
          ))}
        </ul>
      )}
      <div className="card-action">
        <Button
          label="Adicionar etapa"
          icon="add"
          variant="secondary"
          onClick={onAdd}
        />
      </div>
    </Card>
  );
}

function DetailsModal({
  task,
  lists,
  statuses,
  onClose,
}: {
  task: TaskDetail;
  lists: Option[];
  statuses: Option[];
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text } = useFormValues({
    title: task.title,
    task_list: String(task.listId),
    status: String(task.statusId),
    priority: task.priority,
  });
  return (
    <FormModal
      id="details-form"
      title="Editar detalhes"
      submitLabel="Salvar detalhes"
      url={`/tarefas/${task.id}/salvar`}
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <TextField
        id="task-title"
        label="Título"
        maxLength={200}
        value={values.title}
        onChange={text("title")}
        error={errors.title}
      />
      <SelectField
        id="task-list"
        label="Lista"
        value={values.task_list}
        onChange={text("task_list")}
        options={lists}
        error={errors.task_list}
      />
      <SelectField
        id="task-status"
        label="Situação"
        value={values.status}
        onChange={text("status")}
        options={statuses}
        error={errors.status}
      />
      <SelectField
        id="task-priority"
        label="Prioridade"
        value={values.priority}
        onChange={text("priority")}
        options={priorityOptions}
        error={errors.priority}
      />
    </FormModal>
  );
}

function DatesModal({
  task,
  onClose,
}: {
  task: TaskDetail;
  onClose: () => void;
}) {
  const { today } = usePage<SharedProps>().props;
  const errors = useErrors();
  const { values, changed, text, set } = useFormValues({
    start_date: task.startDate ?? "",
    due_date: task.dueDate ?? "",
    due_time: task.dueTime ?? "",
  });
  return (
    <FormModal
      id="dates-form"
      title="Editar datas"
      submitLabel="Salvar datas"
      url={`/tarefas/${task.id}/salvar`}
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <DateField
        id="task-start_date"
        label="Início"
        optional
        today={today}
        value={values.start_date}
        onValueChange={set("start_date")}
        error={errors.start_date}
      />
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
        onChange={text("due_time")}
        error={errors.due_time}
      />
    </FormModal>
  );
}

function NotesModal({
  task,
  onClose,
}: {
  task: TaskDetail;
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text } = useFormValues({ notes: task.notes });
  return (
    <FormModal
      id="notes-form"
      title="Editar anotações"
      submitLabel="Salvar anotações"
      url={`/tarefas/${task.id}/salvar`}
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <TextAreaField
        id="task-notes"
        label="Anotações"
        optional
        value={values.notes}
        onChange={text("notes")}
        error={errors.notes}
      />
    </FormModal>
  );
}

function MoreFieldsModal({
  task,
  onClose,
}: {
  task: TaskDetail;
  onClose: () => void;
}) {
  const errors = useErrors();
  const minutes = task.durationMinutes ?? 0;
  const { values, changed, text } = useFormValues({
    location: task.location ?? "",
    hours: minutes ? String(Math.floor(minutes / 60)) : "",
    minutes: minutes ? String(minutes % 60) : "",
    tags: task.tags?.join(", ") ?? "",
  });
  const { hours, minutes: rest, ...others } = values;
  return (
    <FormModal
      id="more-form"
      title="Editar mais campos"
      submitLabel="Salvar campos"
      url={`/tarefas/${task.id}/salvar`}
      data={{
        ...(task.location !== undefined ? { location: others.location } : {}),
        ...(task.tags !== undefined ? { tags: others.tags } : {}),
        ...(task.durationMinutes !== undefined
          ? { duration_minutes: { hours, minutes: rest } }
          : {}),
      }}
      changed={changed}
      onClose={onClose}
    >
      {task.location !== undefined && (
        <TextField
          id="task-location"
          label="Local"
          optional
          value={values.location}
          onChange={text("location")}
          error={errors.location}
        />
      )}
      {task.durationMinutes !== undefined && (
        <FieldGroup>
          <NumberField
            id="task-hours"
            label="Horas"
            optional
            width="half"
            value={values.hours}
            onChange={text("hours")}
            error={errors.duration_minutes}
          />
          <NumberField
            id="task-minutes"
            label="Minutos"
            optional
            width="half"
            value={values.minutes}
            onChange={text("minutes")}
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
          onChange={text("tags")}
          error={errors.tags}
        />
      )}
    </FormModal>
  );
}

function StepModal({
  task,
  step,
  onClose,
}: {
  task: TaskDetail;
  step?: Step;
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text } = useFormValues({ title: step?.title ?? "" });
  return (
    <FormModal
      id="step-form"
      title={step ? "Editar etapa" : "Adicionar etapa"}
      submitLabel={step ? "Salvar etapa" : "Adicionar etapa"}
      url={step ? `/etapas/${step.id}/salvar` : `/tarefas/${task.id}/etapas`}
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <TextField
        id="step-title"
        label="Etapa"
        maxLength={200}
        value={values.title}
        onChange={text("title")}
        error={errors.step_title}
      />
      {step && (
        <div className="card-action">
          <Button
            type="button"
            label="Excluir etapa"
            icon="delete"
            variant="danger"
            onClick={() =>
              void post(`/etapas/${step.id}/excluir`).then(onClose, () => {})
            }
          />
        </div>
      )}
    </FormModal>
  );
}

Task.layout = withAppLayout;
