import {
  Banner,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  DataList,
  DateField,
  FieldGroup,
  History,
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
import type { HistoryItem, Option, SharedProps, TaskDetail } from "../types";

type TaskComment = {
  id: number;
  author: string;
  text: string;
  when: string;
  canDelete: boolean;
};

type Props = SharedProps & {
  task: TaskDetail;
  lists: Option[];
  statuses: Option[];
  canEdit: boolean;
  people: Option[] | null;
  comments: TaskComment[] | null;
  history: HistoryItem[];
};

type Step = TaskDetail["steps"][number];

type Editing =
  | "details"
  | "dates"
  | "notes"
  | "more"
  | "new-step"
  | "comment"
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
  const { task, lists, statuses, canEdit, people, comments, history } =
    usePage<Props>().props;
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
      primaryAction={
        canEdit
          ? {
              label: task.done ? "Reabrir" : "Concluir",
              icon: task.done ? "refresh" : "selected",
              onClick: () =>
                void post(
                  `/tarefas/${task.id}/${task.done ? "reabrir" : "concluir"}`,
                ).catch(() => {}),
            }
          : undefined
      }
      secondaryActions={
        canEdit
          ? [
              {
                label: "Excluir tarefa",
                icon: "delete",
                variant: "danger",
                onClick: () => setDeleting(true),
              },
            ]
          : []
      }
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
              ...(people
                ? [
                    {
                      label: "Responsáveis",
                      value: task.assignees || "Sem responsáveis",
                    },
                  ]
                : []),
            ]}
          />
          {canEdit && (
            <EditButton
              label="Editar detalhes"
              onClick={() => setEditing("details")}
            />
          )}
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
          {canEdit && (
            <EditButton
              label="Editar datas"
              onClick={() => setEditing("dates")}
            />
          )}
        </Card>
        <Card title="Anotações">
          <p className="notes">{task.notes || "Sem anotações"}</p>
          {canEdit && (
            <EditButton
              label="Editar anotações"
              onClick={() => setEditing("notes")}
            />
          )}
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
            {canEdit && (
              <EditButton
                label="Editar mais campos"
                onClick={() => setEditing("more")}
              />
            )}
          </Card>
        )}
        <Steps
          task={task}
          canEdit={canEdit}
          onAdd={() => setEditing("new-step")}
          onEdit={(step) => setEditing({ step })}
        />
        {comments && (
          <Comments
            comments={comments}
            canEdit={canEdit}
            onAdd={() => setEditing("comment")}
          />
        )}
        {history && (
          <Card title="Histórico">
            {history.length ? (
              <History entries={history} />
            ) : (
              <p>Nenhuma mudança</p>
            )}
          </Card>
        )}
      </div>
      {editing === "details" && (
        <DetailsModal
          task={task}
          lists={lists}
          statuses={statuses}
          people={people}
          onClose={close}
        />
      )}
      {editing === "comment" && <CommentModal task={task} onClose={close} />}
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

function Comments({
  comments,
  canEdit,
  onAdd,
}: {
  comments: TaskComment[];
  canEdit: boolean;
  onAdd: () => void;
}) {
  const [deleting, setDeleting] = useState<TaskComment>();
  return (
    <Card title="Comentários">
      {comments.length ? (
        <ul className="comment-list">
          {comments.map((comment) => (
            <li key={comment.id}>
              <p className="comment-meta">
                <strong>{comment.author}</strong>
                <span>{comment.when}</span>
              </p>
              <p className="notes">{comment.text}</p>
              {comment.canDelete && (
                <div className="comment-action">
                  <Button
                    label="Excluir"
                    aria-label={`Excluir comentário de ${comment.author}`}
                    variant="tertiary"
                    onClick={() => setDeleting(comment)}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>Nenhum comentário</p>
      )}
      {canEdit && (
        <div className="card-action">
          <Button
            label="Comentar"
            icon="add"
            variant="secondary"
            onClick={onAdd}
          />
        </div>
      )}
      <ConfirmDialog
        open={deleting !== undefined}
        onClose={() => setDeleting(undefined)}
        title="Excluir comentário?"
        confirmAction={{
          label: "Excluir comentário",
          icon: "delete",
          onClick: () => {
            setDeleting(undefined);
            void post(`/comentarios/${deleting?.id}/excluir`).catch(() => {});
          },
        }}
      >
        <p>O comentário de {deleting?.author} será excluído.</p>
      </ConfirmDialog>
    </Card>
  );
}

function CommentModal({
  task,
  onClose,
}: {
  task: TaskDetail;
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text } = useFormValues({ text: "" });
  return (
    <FormModal
      id="comment-form"
      title="Comentar"
      submitLabel="Enviar comentário"
      url={`/tarefas/${task.id}/comentarios`}
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <TextAreaField
        id="comment-text"
        label="Comentário"
        maxLength={2000}
        value={values.text}
        onChange={text("text")}
        error={errors.comment}
      />
    </FormModal>
  );
}

function Steps({
  task,
  canEdit,
  onAdd,
  onEdit,
}: {
  task: TaskDetail;
  canEdit: boolean;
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
                disabled={!canEdit}
                onChange={(event) => {
                  const box = event.currentTarget;
                  setFailed(false);
                  post(`/etapas/${step.id}/concluir`).catch(() => {
                    box.checked = step.done;
                    setFailed(true);
                  });
                }}
              />
              {canEdit && (
                <Button
                  label="Editar"
                  aria-label={`Editar etapa ${step.title}`}
                  variant="tertiary"
                  onClick={() => onEdit(step)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {!canEdit && task.steps.length === 0 && <p>Nenhuma etapa</p>}
      {canEdit && (
        <div className="card-action">
          <Button
            label="Adicionar etapa"
            icon="add"
            variant="secondary"
            onClick={onAdd}
          />
        </div>
      )}
    </Card>
  );
}

function DetailsModal({
  task,
  lists,
  statuses,
  people,
  onClose,
}: {
  task: TaskDetail;
  lists: Option[];
  statuses: Option[];
  people: Option[] | null;
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text } = useFormValues({
    title: task.title,
    task_list: String(task.listId),
    status: String(task.statusId),
    priority: task.priority,
  });
  const [assignees, setAssignees] = useState(task.assigneeIds);
  const assigneesChanged =
    [...assignees].sort().join() !== [...task.assigneeIds].sort().join();
  return (
    <FormModal
      id="details-form"
      title="Editar detalhes"
      submitLabel="Salvar detalhes"
      url={`/tarefas/${task.id}/salvar`}
      data={people ? { ...values, assignees } : values}
      changed={changed || assigneesChanged}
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
      {people && (
        <fieldset
          className="choice-group"
          aria-describedby={errors.assignees ? "assignees-error" : undefined}
        >
          <legend>Responsáveis</legend>
          {people.map(({ value, label }) => (
            <CheckboxField
              key={value}
              id={`assignee-${value}`}
              label={label}
              checked={assignees.includes(value)}
              onChange={(event) =>
                setAssignees(
                  event.target.checked
                    ? [...assignees, value]
                    : assignees.filter((id) => id !== value),
                )
              }
            />
          ))}
          {errors.assignees && (
            <p id="assignees-error" className="choice-error">
              {errors.assignees}
            </p>
          )}
        </fieldset>
      )}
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
